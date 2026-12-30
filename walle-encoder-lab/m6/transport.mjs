// Dedicated M6 read-only protocol. Never send motor-drive commands.
const limits = (value, min, max) => /^-?\d+$/.test(value) &&
    Number.isSafeInteger(Number(value)) && Number(value)>=min && Number(value)<=max;

export function parseM6Frame(line) {
    const p = line.trim().split(',');
    if (p.length===4 && p[0]==='M6H' && p[1]==='1' &&
        /^[01]$/.test(p[2]) && p[3]==='READONLY') {
        return {kind:'hello', encoderReady:p[2]==='1'};
    }
    if (p.length===2 && p[0]==='M6BOOT' && p[1]==='1') return {kind:'boot'};
    if (p.length===2 && p[0]==='M6A' && p[1]==='STOP') return {kind:'stop'};
    if (p.length!==10 || p[0]!=='M6T' ||
        !limits(p[1],0,4294967295) ||
        !p.slice(2,4).every(v=>limits(v,-2147483648,2147483647)) ||
        !/^[01]$/.test(p[4]) ||
        !p.slice(5,8).every(v=>v==='-1'||limits(v,1,4000)) ||
        !limits(p[8],0,4095) || p[9]!=='0') return null;
    const [ms,left,right,ok,l,f,r,adc] = p.slice(1,9).map(Number);
    return {kind:'telemetry',ms,left,right,encoderOK:ok===1,ranges:[l,f,r],adc};
}

const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
const deadline = (promise,ms) => {
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(new Error('Serial operation timed out.')),ms);
    })]).finally(()=>clearTimeout(timer));
};

export class M6Serial {
    constructor({serial, onState=()=>{}, onFrame=()=>{}, onWarning=()=>{},
        handshakeMs=5000, staleMs=1000, pollMs=200}={}) {
        Object.assign(this,{serial,onState,onFrame,onWarning,handshakeMs,staleMs,pollMs});
        this.session=null;
    }
    get connected(){return Boolean(this.session?.verified && !this.session.closing);}
    async connect(){
        if(this.session) return;
        if(!this.serial?.requestPort) {
            this.onState('disconnected','Web Serial is unavailable. Use Chrome or Edge on HTTPS or localhost.');
            return;
        }
        const s={port:null,opened:false,reader:null,writer:null,verified:false,closing:false,
            last:0,timer:null,stopCount:0,pending:false};
        this.session=s;
        this.onState('connecting','Choose the ESP32 USB serial port.');
        try{
            // Executed directly from the button's user gesture.
            s.port=await this.serial.requestPort();
            await s.port.open({baudRate:115200});
            s.opened=true;
            s.reader=s.port.readable.getReader();
            s.writer=s.port.writable.getWriter();
            this.onState('connecting','Checking for dedicated M6 read-only firmware…');
            s.loop=this.read(s);
            const start=Date.now();
            while(!s.verified && !s.closing && Date.now()-start<this.handshakeMs){
                await deadline(s.writer.write(new TextEncoder().encode('M6HELLO\n')),800);
                await delay(Math.min(400,this.pollMs));
            }
            if(s.closing) return;
            if(!s.verified) throw new Error('No M6 v1 read-only handshake. Check the board and sketch; M4/M5 firmware is not compatible.');
            s.timer=setInterval(()=>this.poll(s),this.pollMs);
        }catch(error){
            if(!s.closing) await this.close(s,error?.name==='NotFoundError'?
                'No USB port chosen. Connect again and select the ESP32 port.':error.message);
        }
    }
    async read(s){
        const decoder=new TextDecoder();
        let line='',discard=false;
        try{
            for(;;){
                const {value,done}=await s.reader.read();
                if(done) break;
                for(const char of decoder.decode(value,{stream:true})){
                    if(char==='\n'){
                        if(!discard) this.frame(s,parseM6Frame(line));
                        line='';discard=false;
                    } else if(!discard){
                        if(line.length>=256){line='';discard=true;}
                        else line+=char;
                    }
                }
            }
            if(!s.closing) void this.close(s,'USB serial connection ended.');
        }catch(error){
            if(!s.closing) void this.close(s,'Serial read failed: '+error.message);
        }finally{
            try{s.reader.releaseLock();}catch{}
        }
    }
    frame(s,frame){
        if(!frame||s.closing||this.session!==s) return;
        if(frame.kind==='boot' && s.verified){
            void this.close(s,'ESP32 restarted. Reconnect and establish a new encoder reference.');
            return;
        }
        if(frame.kind==='hello' && !s.verified){
            s.verified=true;s.last=Date.now();
            this.onState('verified',frame.encoderReady?
                'M6 read-only firmware verified; waiting for live readings.':
                'M6 read-only firmware verified, encoder initialization reported a fault.');
        }
        if(!s.verified) return;
        if(frame.kind==='telemetry'){s.last=Date.now();this.onFrame(frame);}
        if(frame.kind==='stop'){s.stopCount++;this.onWarning('M6 acknowledged STOP; this sketch has no motor-drive commands.');}
    }
    async poll(s){
        if(s.closing||s.pending||!s.verified) return;
        if(Date.now()-s.last>this.staleMs){
            await this.close(s,'Live telemetry timed out. Reconnect and check the cable and firmware.');
            return;
        }
        s.pending=true;
        try{await deadline(s.writer.write(new TextEncoder().encode('M6PING\n')),500);}
        catch(error){if(!s.closing) await this.close(s,error.message);}
        finally{s.pending=false;}
    }
    async stop(){
        const s=this.session;
        if(!this.connected)return;
        try{
            const before=s.stopCount;
            await deadline(s.writer.write(new TextEncoder().encode('M6STOP\n')),500);
            const start=Date.now();
            while(!s.closing&&s.stopCount===before&&Date.now()-start<800)await delay(50);
            if(!s.closing&&s.stopCount===before)throw new Error('No STOP acknowledgement. Use the physical motor-power cutoff.');
        }catch(error){ if(!s.closing) await this.close(s,error.message); }
    }
    async disconnect(){
        if(this.session?.verified) await this.close(this.session,'Disconnected.');
    }
    async close(s,message){
        if(s.closing)return;
        s.closing=true;clearInterval(s.timer);
        this.onState('closing',message);
        try{if(s.reader) await deadline(s.reader.cancel(),500);}catch{}
        // Cancel the reader before waiting for its finally/releaseLock.
        try{if(s.loop) await deadline(s.loop,500);}catch{}
        try{if(s.writer) s.writer.releaseLock();}catch{}
        try{if(s.port && s.opened) await deadline(s.port.close(),800);}catch{message+=' USB close could not be confirmed; unplug the USB cable before retrying.';}
        if(this.session===s){this.session=null;this.onState('disconnected',message);}
    }
}
