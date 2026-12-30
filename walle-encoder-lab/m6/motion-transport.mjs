// Motion v4: independent of the read-only protocol and simulation.
const uint=(s,max=4294967295)=>/^\d+$/.test(s)&&Number.isSafeInteger(+s)&&+s<=max;
const sint=(s,min=-2147483648,max=2147483647)=>/^-?\d+$/.test(s)&&Number.isSafeInteger(+s)&&+s>=min&&+s<=max;
const bit=s=>s==='0'||s==='1';
const reasons=new Set(['encoder-target','stop','heartbeat','loop-stall','timeout','no-progress',
    'encoder-direction','encoder-read','obstacle','front-sensor','pwm-fault','encoder-overshoot','bad-frame',
    'alignment-complete','alignment-fit','alignment-range','alignment-lateral']);

export function parseMotionFrame(line){
    const p=line.trim().split(',');
    if(p[0]==='M6V4H'&&p.length===5&&p[1]==='4'&&bit(p[2])&&uint(p[3])&&+p[3]>0&&p[4]==='MOTION')
        return {kind:'hello',ready:p[2]==='1',token:+p[3]};
    if(p[0]==='M6V4BOOT'&&p.length===2&&p[1]==='4')return {kind:'boot'};
    if(p[0]==='M6V4A'&&p.length===3&&uint(p[2])&&
        ((p[1]==='ARM'||p[1]==='STOP')&&p[2]==='0'||p[1]==='START'&&+p[2]>0))
        return {kind:'ack',operation:p[1],id:+p[2]};
    if(p[0]==='M6V4R'&&p.length===6&&uint(p[1])&&+p[1]>0&&reasons.has(p[2])&&
        sint(p[3])&&sint(p[4])&&bit(p[5])&&(p[5]==='1'||(+p[3]===0&&+p[4]===0)))
        return {kind:'result',id:+p[1],reason:p[2],left:+p[3],right:+p[4],valid:p[5]==='1'};
    if(p[0]==='M6V4X'&&p.length===2&&/^[a-z-]{1,32}$/.test(p[1]))return {kind:'reject',reason:p[1]};
    if(p[0]!=='M6V4T'||p.length!==15||!uint(p[1])||!sint(p[2])||!sint(p[3])||!bit(p[4])||
        !p.slice(5,8).every(x=>x==='-1'||uint(x,4000)&&+x>0)||!uint(p[8],4095)||
        !bit(p[9])||!bit(p[10])||!uint(p[11])||!sint(p[12],-60,60)||!sint(p[13],-60,60)||
        !uint(p[14],2))return null;
    const [ms,left,right,ok,l,f,r,adc,active,armed,id,pwmL,pwmR,phase]=p.slice(1).map(Number);
    if(active&&(phase!==1||!id||armed||!ok)||armed&&(phase!==0||active)||
        !active&&(pwmL||pwmR)||phase!==0&&!id)return null;
    return {kind:'telemetry',ms,left,right,encoderOK:!!ok,ranges:[l,f,r],adc,active:!!active,
        armed:!!armed,id,pwmL,pwmR,phase};
}
const definitions={F:'Forward 180 mm',C:'Forward one maze cell (182 mm)',L:'Left 90°',R:'Right 90°',U:'Turn around 180°',S:'Powered ten-spin calibration',A:'Automatic wall alignment'};
const rounded=x=>Math.sign(x)*Math.floor(Math.abs(x)+0.5);
// Alignment settings are calibrated values, not generic recommended clearances.
export function alignmentConfig(values){
    if(!Array.isArray(values)||values.length!==5||!values.every(Number.isInteger))
        throw new Error('Enter measured integer alignment references.');
    const [offset,front,minimum,left,right]=values;
    if(offset<0||offset>80||minimum<15||minimum>60||front<minimum+8||front>160||
        offset+front<65||offset+front>105||
        !((left===0&&right===0)||(left>=minimum+5&&right>=minimum+5&&left<=150&&right<=150)))
        throw new Error('Alignment references are outside the bounded commissioning range. Check measured geometry and clearances.');
    return Object.freeze([...values]);
}
export function motionPlan(move,track,pwm,config=null){
    if(!Object.hasOwn(definitions,move)||!Number.isFinite(track)||track<60||track>110||
        !Number.isInteger(pwm)||pwm<35||pwm>60)throw new Error('Use a track of 60–110 mm and integer PWM 35–60.');
    const track100=Math.round(track*100),b=track100/100;
    if(move==='A')return {move,label:definitions[move],track:b,track100,pwm,distanceMm:0,
        targetLeft:null,targetRight:null,angle:0,alignment:alignmentConfig(config),timeoutMs:45000};
    const angle={F:0,C:0,L:Math.PI/2,R:-Math.PI/2,U:-Math.PI,S:-20*Math.PI}[move];
    const distanceMm=move==='F'?180:move==='C'?182:0;
    const l=distanceMm||-angle*b/2,r=distanceMm||angle*b/2;
    return {move,label:definitions[move],track:b,track100,pwm,distanceMm,timeoutMs:move==='S'?120000:8000,targetLeft:rounded(l*19.6422),
        targetRight:rounded(-r*19.5134),angle:angle*180/Math.PI};
}
export function encoderResult(left,right,track){
    const l=left/19.6422,r=-right/19.5134;
    return {left:l,right:r,distance:(l+r)/2,heading:(r-l)/track*180/Math.PI};
}
// Ranges (mm) at which the board refuses to start: FRONT_STOP_MM and TURN_START_MM in firmware/walle_m6_motion/motion.h
export const LIMITS={front:45,turn:30};
// Why the board did not start a move, in words the operator can act on. Forward moves look ahead, turns look at
// the two sides, wall alignment looks at all three with the minimum entered by the operator.
export function refusal(reason,ranges,move,minimum){
    const forward=move==='F'||move==='C',limit=move==='A'?minimum:forward?LIMITS.front:LIMITS.turn;
    const looks=move==='A'?[0,1,2]:forward?[1]:[0,2];
    const near=looks.filter(i=>ranges?.[i]>0&&ranges[i]<=limit).map(i=>['left','front','right'][i]+' '+ranges[i]+' mm');
    const fix=forward?'Give it more room ahead.':'Centre the robot.';
    const why={
        obstacle:'Too close to a wall: '+(near.join(', ')||'the board read less than allowed')+' (limit '+limit+' mm). '+fix,
        'front-sensor':'The front sensor has no valid reading. This move needs a wall or an object ahead, within about 1 m.',
        'alignment-range':'The robot does not fit the wall alignment references. Check the measured references and its position.',
        'not-ready':'The board was not ready. Wait for live readings.',
        'not-armed-or-ready':'The arm had expired or the board was not ready. Wait for live readings.'
    }[reason]??'The board answered “'+reason+'”.';
    return 'The move did not start. '+why+' Then confirm and arm again.';
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const deadline=(promise,ms)=>{
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(new Error('Serial write timed out.')),ms);
    })]).finally(()=>clearTimeout(timer));
};

export class M6MotionSerial {
    constructor({serial,onState=()=>{},onFrame=()=>{},onMotion=()=>{},onWarning=()=>{},onResult=()=>{},
        handshakeMs=5000,pollMs=150,staleMs=500,armMs=4500,ackMs=800,runMs=10000}={}){
        Object.assign(this,{serial,onState,onFrame,onMotion,onWarning,onResult,
            handshakeMs,pollMs,staleMs,armMs,ackMs,runMs});
        this.session=null;
    }
    get connected(){return !!(this.session?.verified&&!this.session.closing);}
    get status(){
        const s=this.session;
        if(!this.connected)return {action:'offline',canArm:false,canStart:false,plan:null};
        const f=s.latest,fresh=!!f&&Date.now()-s.last<=Math.min(this.staleMs,300),healthy=s.ready&&fresh&&f.encoderOK;
        return {action:s.action,canArm:healthy&&!s.stopPending&&s.action==='idle'&&!f.active&&!f.armed&&f.phase===0,
            canStart:healthy&&!s.stopPending&&s.action==='armed'&&f.armed&&!f.active&&f.phase===0&&Date.now()<s.armUntil,
            plan:s.plan,runId:s.runId,ready:s.ready,refused:s.refused,why:s.why};
    }
    changed(s){if(this.session===s)this.onMotion(this.status);}
    write(s,line){return deadline(s.writer.write(new TextEncoder().encode(line+'\n')),400);}
    async connect(){
        if(this.session)return;
        if(!this.serial?.requestPort){this.onState('disconnected','Web Serial unavailable. Use Chrome or Edge on HTTPS or localhost.');return;}
        const s={port:null,opened:false,reader:null,writer:null,verified:false,closing:false,last:0,
            latest:null,ready:false,token:0,action:'idle',plan:null,runId:0,nextId:0,until:0,armUntil:0,
            pingPending:false,timer:null,stopAck:0,stopPending:false,refused:null,why:''};
        this.session=s;this.onState('connecting','Choose the ESP32 USB serial port.');
        try{
            s.port=await this.serial.requestPort();await s.port.open({baudRate:115200});s.opened=true;
            s.reader=s.port.readable.getReader();s.writer=s.port.writable.getWriter();
            this.onState('connecting','Checking dedicated M6 motion firmware v4…');
            s.loop=this.read(s);
            const end=Date.now()+this.handshakeMs;
            while(!s.verified&&!s.closing&&Date.now()<end){
                await this.write(s,'M6V4HELLO');
                const retry=Math.min(end,Date.now()+500);
                while(!s.verified&&!s.closing&&Date.now()<retry)await sleep(20);
            }
            if(s.closing)return;
            if(!s.verified)throw new Error('No M6 motion v4 handshake. Use the matching v4 sketch (earlier versions are incompatible) or choose Read-only v1.');
            await this.write(s,'M6V4PING '+s.token);
            if(s.closing)return;
            s.timer=setInterval(()=>void this.poll(s),this.pollMs);
        }catch(error){if(!s.closing)await this.close(s,error?.name==='NotFoundError'?
            'No USB port chosen. Connect again and select the ESP32 port.':error.message);}
    }
    async read(s){
        const decoder=new TextDecoder();let line='',discard=false;
        try{
            for(;;){
                const {value,done}=await s.reader.read();if(done)break;
                for(const char of decoder.decode(value,{stream:true})){
                    if(char==='\n'){
                        if(!discard)this.frame(s,parseMotionFrame(line));
                        else if(s.verified&&!s.closing)void this.close(s,'Oversized serial frame. Use the physical cutoff.');
                        line='';discard=false;
                    }else if(!discard){
                        if(line.length>=256){line='';discard=true;}
                        else line+=char;
                    }
                }
            }
            if(!s.closing)void this.close(s,'USB connection ended. Use the physical cutoff if needed.');
        }catch(error){if(!s.closing)void this.close(s,'Serial read failed: '+error.message);}
        finally{try{s.reader.releaseLock();}catch{}}
    }
    frame(s,f){
        if(this.session!==s)return;
        if(f?.kind==='ack'&&f.operation==='STOP'&&s.verified){
            s.stopAck++;
            if(s.closing)return;
            if(s.action==='stopping'){
                s.until=Date.now()+1500;
                if(!s.runId){s.action='idle';s.plan=null;}
                this.onWarning(s.refused?s.why:'STOP acknowledged; drive disabled. Physical stopping distance is not verified.');
                this.changed(s);
            }
            return;
        }
        if(s.closing)return;
        if(!f){if(s.verified)void this.close(s,'Invalid motion frame. Motor drive requested off.');return;}
        if(f.kind==='boot'&&s.verified){void this.close(s,'ESP32 restarted. Reconnect before any movement.');return;}
        if(f.kind==='hello'){
            if(s.verified){void this.close(s,'Duplicate motion handshake; reconnect.');return;}
            s.verified=true;s.ready=f.ready;s.token=f.token;s.last=Date.now();
            this.onState('verified',f.ready?'M6 motion v4 verified; waiting for live readings.':
                'M6 motion v4 reported initialization failure. Move controls locked.');
            this.changed(s);return;
        }
        if(!s.verified)return;
        if(f.kind==='telemetry'){
            if(s.latest){
                const step=(f.ms-s.latest.ms)>>>0;
                if(!step)return; // repeated samples cannot refresh liveness
                if(step>2147483647){void this.close(s,'Board sample time went backwards. Reconnect.');return;}
            }
            const activeAllowed=s.runId&&f.id===s.runId&&['starting','running','stopping','settling'].includes(s.action);
            if(f.active&&!activeAllowed){void this.close(s,'Unexpected active run. STOP requested; use the physical cutoff.');return;}
            if(f.active&&s.plan&&(Math.abs(f.pwmL)>s.plan.pwm||Math.abs(f.pwmR)>s.plan.pwm)){
                void this.close(s,'Reported PWM exceeds commanded limit. STOP requested.');return;
            }
            s.latest=f;s.last=Date.now();
            if(!f.encoderOK&&s.action!=='idle'&&s.action!=='stopping'){void this.stop();return;}
            if(f.phase===2&&f.id===s.runId&&s.action==='running')s.action='settling';
            this.onFrame(f);this.changed(s);return;
        }
        if(f.kind==='ack'){
            if(f.operation==='ARM'&&s.action==='arming'&&Date.now()<s.armUntil){
                s.action='armed';s.until=s.armUntil;this.changed(s);return;
            }
            if(f.operation==='START'&&s.action==='starting'&&f.id===s.runId){
                s.action='running';s.until=Date.now()+(s.plan?.timeoutMs>8000?s.plan.timeoutMs+2000:this.runMs);this.changed(s);return;
            }
            // An in-flight ARM/START acknowledgement after STOP is not permission.
            if(s.action==='stopping'||s.stopPending)return;
            void this.close(s,'Unexpected motion acknowledgement. STOP requested.');return;
        }
        if(f.kind==='reject'){
            // The board refuses before it starts anything, so there is no run and no result to wait for.
            if(s.action==='arming'||s.action==='starting'){
                s.refused=f.reason;s.why=refusal(f.reason,s.latest?.ranges,s.plan?.move,s.plan?.alignment?.[2]);
                s.runId=0;s.plan=null;
                this.onWarning(s.why);void this.stop();return;
            }
            this.onWarning('Board rejected operation: '+f.reason);
            if(s.action!=='idle'&&s.action!=='stopping')void this.stop();
            return;
        }
        if(f.kind==='result'){
            if(f.id!==s.runId||!s.runId){void this.close(s,'Unmatched run result. Reconnect.');return;}
            const plan=s.plan;s.action='idle';s.runId=0;s.plan=null;s.until=0;
            this.onResult({...f,plan});this.changed(s);return;
        }
    }
    async poll(s){
        if(s.closing||s.pingPending||!s.verified)return;
        if(Date.now()-s.last>this.staleMs){await this.close(s,'Live telemetry timed out. STOP requested; check the physical cutoff.');return;}
        if(s.action!=='idle'&&Date.now()>=s.until){
            if(s.action==='stopping'){await this.close(s,'STOP or final result timed out. Use the physical cutoff.');return;}
            this.onWarning(s.action==='armed'?'Arm expired; disarming.':'Motion acknowledgement or completion timed out.');
            void this.stop();return;
        }
        s.pingPending=true;
        try{await this.write(s,'M6V4PING '+s.token);}
        catch(error){if(!s.closing)await this.close(s,error.message);}
        finally{s.pingPending=false;this.changed(s);}
    }
    async arm(move,track,pwm,confirmed,config=null){
        const s=this.session;
        if(confirmed!==true||!this.status.canArm)return false;
        let plan;try{plan=motionPlan(move,track,pwm,config);}catch(error){this.onWarning(error.message);return false;}
        s.refused=null;s.why='';s.plan=plan;s.action='arming';s.armUntil=Date.now()+this.armMs;
        s.until=Math.min(s.armUntil,Date.now()+this.ackMs);this.changed(s);
        try{await this.write(s,'M6V4ARM '+s.token);return true;}
        catch(error){if(!s.closing)await this.close(s,error.message);return false;}
    }
    async start(confirmed){
        const s=this.session;
        if(confirmed!==true||!this.status.canStart)return false;
        const plan=s.plan;
        if(s.nextId>=4294967295){await this.close(s,'Run IDs exhausted. Reconnect.');return false;}
        s.runId=++s.nextId;s.action='starting';s.until=Date.now()+this.ackMs;this.changed(s);
        try{await this.write(s,'M6V4MOVE '+[s.token,s.runId,plan.move,plan.track100,plan.pwm,...(plan.alignment??[])].join(' '));return true;}
        catch(error){if(!s.closing)await this.close(s,error.message);return false;}
    }
    async stop(){
        const s=this.session;
        if(!this.connected||s.stopPending)return;
        s.stopPending=true;s.action='stopping';s.until=Date.now()+this.ackMs;this.changed(s);
        const before=s.stopAck;
        try{
            await this.write(s,'M6V4STOP');
            const until=Date.now()+this.ackMs;
            while(!s.closing&&s.stopAck===before&&Date.now()<until)await sleep(20);
            if(!s.closing&&s.stopAck===before)await this.close(s,'No STOP acknowledgement. Use physical cutoff.');
        }catch(error){if(!s.closing)await this.close(s,error.message);}
        finally{s.stopPending=false;this.changed(s);}
    }
    async disconnect(){if(this.session?.verified)await this.close(this.session,'Disconnected.');}
    async close(s,message){
        if(s.closing)return;
        s.closing=true;clearInterval(s.timer);this.onState('closing',message);this.changed(s);
        if(s.verified&&s.writer){
            const before=s.stopAck;
            try{
                await this.write(s,'M6V4STOP');
                const end=Date.now()+350;
                while(s.stopAck===before&&Date.now()<end)await sleep(15);
            }catch{}
            if(s.stopAck===before)message+=' STOP not confirmed. Use the physical motor-power cutoff.';
        }
        try{if(s.reader)await deadline(s.reader.cancel(),500);}catch{}
        try{if(s.loop)await deadline(s.loop,500);}catch{}
        try{if(s.writer)s.writer.releaseLock();}catch{}
        try{if(s.port&&s.opened)await deadline(s.port.close(),800);}catch{message+=' USB close not confirmed; unplug USB before retrying.';}
        if(this.session===s){this.session=null;this.onState('disconnected',message);this.onMotion(this.status);}
    }
}
