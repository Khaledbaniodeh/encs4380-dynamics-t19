import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { M6MotionSerial, parseMotionFrame, motionPlan, encoderResult, refusal, LIMITS } from '../motion-transport.mjs';

const hello='M6V4H,4,1,1234,MOTION';
const base='M6V4T,100,42,-31,1,200,240,-1,2048,0,0,0,0,0,0';
test('strict motion handshake, signed telemetry, and terminal frame parsing',()=>{
    assert.deepEqual(parseMotionFrame(hello),{kind:'hello',ready:true,token:1234});
    let f=parseMotionFrame(base);assert.equal(f.encoderOK,true);assert.equal(f.right,-31);
    assert.deepEqual(f.ranges,[200,240,-1]);assert.equal(f.phase,0);
    assert.deepEqual(parseMotionFrame('M6V4R,1,encoder-target,1265,1257,1'),
        {kind:'result',id:1,reason:'encoder-target',left:1265,right:1257,valid:true});
    for(const line of ['M6H,1,1,READONLY','M6V2H,2,1,1234,MOTION','M6V4H,4,1,0,MOTION','M6V4H,2,1,1234,MOTION',
        base.replace(',2048,',',4096,'),base.replace(',42,',',2147483648,'),
        'M6V4T,100,42,-31,1,200,240,-1,2048,1,1,0,61,0,1',
        'M6V4T,100,42,-31,1,200,240,-1,2048,1,0,1,61,0,1',
        'M6V4T,100,42,-31,1,200,240,-1,2048,0,0,1,50,0,2',
        'M6V4R,1,pass,1265,1257,1','M6V4R,1,encoder-read,1,0,0',
        'M6V4A,ARM,1','M6V4A,START,0','M6V4A,STOP,1'])assert.equal(parseMotionFrame(line),null,line);
});
test('command geometry matches the firmware targets; arbitrary movement rejected',()=>{
    const targets={F:[3536,-3512],C:[3575,-3551],L:[-1265,-1257],R:[1265,1257],U:[2530,2513]};
    for(const [move,target] of Object.entries(targets)){
        const p=motionPlan(move,82,45);assert.deepEqual([p.targetLeft,p.targetRight],target);
        assert.ok(Math.abs(encoderResult(...target,82).heading-p.angle)<.05);
    }
    assert.equal(motionPlan('F',82,45).distanceMm,180);
    assert.equal(motionPlan('C',82,45).distanceMm,182);
    for(const args of [['X',82,45],['F',59,45],['R',111,45],['L',82,61],['U',82,35.5],['R',NaN,40]])
        assert.throws(()=>motionPlan(...args));
});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=1000){const start=Date.now();while(!fn()&&Date.now()-start<ms)await sleep(5);assert.ok(fn(),'Expected state not reached');}
function fake({identity=hello,startAck=true,armAck=true,stopAck=true,stream=true,duplicate=false,rejectChooser=false,refuse=null,refuseArm=null,
    staleMs=120,armMs=120,ackMs=70,runMs=500,handshakeMs=70}={}){
    let controller, closed=false, ms=100, chosen=0, baud=0, run=0, active=false, armed=false, phase=0;
    let rawL=0,rawR=0;
    const writes=[],states=[],frames=[],motions=[],warnings=[],results=[];
    function emit(str){try{controller.enqueue(new TextEncoder().encode(str+'\n'));}catch{}}
    function telemetry(){
        if(!stream)return;
        if(!duplicate)ms+=100;
        emit(['M6V4T',ms,rawL,rawR,1,200,250,260,2048,+active,+armed,run,active?45:0,active?-45:0,phase].join(','));
    }
    function finish(reason='encoder-target'){
        active=false;armed=false;phase=0;rawL=1265;rawR=1257;
        emit('M6V4R,'+run+','+reason+','+rawL+','+rawR+',1');telemetry();
    }
    const port={
        readable:new ReadableStream({start(c){controller=c;}}),
        writable:new WritableStream({write(value){
            const command=new TextDecoder().decode(value).trim();writes.push(command);
            if(command==='M6V4HELLO'){emit(identity);telemetry();}
            if(command==='M6V4PING 1234')telemetry();
            if(command==='M6V4ARM 1234'&&refuseArm)emit('M6V4X,'+refuseArm);
            else if(command==='M6V4ARM 1234'&&armAck){armed=true;emit('M6V4A,ARM,0');telemetry();}
            if(command.startsWith('M6V4MOVE ')&&refuse){armed=false;emit('M6V4X,'+refuse);telemetry();}
            else if(command.startsWith('M6V4MOVE ')&&startAck){
                run=+command.split(' ')[2];armed=false;active=true;phase=1;
                emit('M6V4A,START,'+run);telemetry();
            }
            if(command==='M6V4STOP'){
                const wasRunning=active;active=false;armed=false;phase=0;
                if(stopAck){emit('M6V4A,STOP,0');if(wasRunning)finish('stop');else telemetry();}
            }
        }}),
        async open(opts){baud=opts.baudRate;},async close(){closed=true;}
    };
    const client=new M6MotionSerial({serial:{async requestPort(){
        chosen++;if(rejectChooser){const e=new Error('cancel');e.name='NotFoundError';throw e;}return port;
    }},handshakeMs,pollMs:10,staleMs,armMs,ackMs,runMs,
        onState:(...s)=>states.push(s),onFrame:f=>frames.push(f),onMotion:s=>motions.push(s),
        onWarning:m=>warnings.push(m),onResult:r=>results.push(r)});
    return {client,writes,states,frames,motions,warnings,results,emit,telemetry,finish,
        set refuse(why){refuse=why;},get closed(){return closed;},get chosen(){return chosen;},get baud(){return baud;}};
}
test('connect only selects serial and verifies identity; explicit one-shot arm and execute required',async()=>{
    const f=fake({armMs:600,ackMs:200,staleMs:300});
    try{
        assert.equal(f.chosen,0);assert.equal(await f.client.arm('R',82,45,true),false);
        assert.equal(await f.client.start(true),false);
        await f.client.connect();await until(()=>f.client.status.canArm);
        assert.equal(f.baud,115200);
        assert.ok(f.writes.every(w=>w==='M6V4HELLO'||w==='M6V4PING 1234'));
        assert.equal(await f.client.arm('R',82,45,false),false);
        assert.equal(await f.client.arm('R',82,90,true),false);
        assert.equal(await f.client.start(true),false);
        assert.equal(await f.client.arm('R',82,45,true),true);await until(()=>f.client.status.canStart);
        assert.equal(await f.client.start(false),false);
        assert.equal(await f.client.start(true),true);await until(()=>f.client.status.action==='running');
        assert.equal(await f.client.start(true),false);
        assert.equal(f.writes.filter(w=>w.startsWith('M6V4MOVE')).length,1);
        assert.ok(f.writes.includes('M6V4MOVE 1234 1 R 8200 45'));
        f.finish();await until(()=>f.results.length===1&&f.client.status.canArm);
        assert.equal(f.results[0].reason,'encoder-target');
        assert.equal(f.results[0].plan.move,'R');
        assert.equal(await f.client.start(true),false,'arm consumed');
    }finally{await f.client.disconnect();}
    assert.equal(f.closed,true);
    assert.ok(f.writes.includes('M6V4STOP'));
});
test('a move the board refuses keeps the connection, says why, and can be tried again',async()=>{
    const f=fake({refuse:'obstacle',armMs:600,ackMs:200,staleMs:300});
    try{
        await f.client.connect();await until(()=>f.client.status.canArm);
        await f.client.arm('U',82,45,true);await until(()=>f.client.status.canStart);
        await f.client.start(true);
        await until(()=>f.client.status.action==='idle'&&f.client.status.canArm);
        assert.equal(f.client.connected,true);assert.equal(f.closed,false);
        assert.equal(f.results.length,0,'no run, so no result');
        assert.equal(f.client.status.refused,'obstacle');assert.equal(f.client.status.runId,0);
        assert.ok(f.writes.includes('M6V4STOP'),'drive is still requested off');
        assert.match(f.warnings.at(-1),/did not start.*wall/i,'the reason is the last message, not the STOP note');
        f.refuse=null;
        await f.client.arm('U',82,45,true);assert.equal(f.client.status.refused,null);
        await until(()=>f.client.status.canStart);await f.client.start(true);
        await until(()=>f.client.status.action==='running');
        f.finish();await until(()=>f.results.length===1&&f.client.status.canArm);
    }finally{await f.client.disconnect();}
});
test('a refused arm says why and never sends a move',async()=>{
    const f=fake({refuseArm:'not-ready',armMs:600,ackMs:200,staleMs:300});
    try{
        await f.client.connect();await until(()=>f.client.status.canArm);
        await f.client.arm('R',82,45,true);
        await until(()=>f.client.status.action==='idle'&&f.client.status.canArm);
        assert.equal(f.client.connected,true);assert.match(f.warnings.at(-1),/did not start.*not ready/i);
        assert.equal(f.writes.some(w=>w.startsWith('M6V4MOVE ')),false);
    }finally{await f.client.disconnect();}
});
test('a refusal while a run is reported still ends in STOP',async()=>{
    const f=fake({armMs:600,ackMs:200,staleMs:300});
    try{
        await f.client.connect();await until(()=>f.client.status.canArm);
        await f.client.arm('R',82,45,true);await until(()=>f.client.status.canStart);
        await f.client.start(true);await until(()=>f.client.status.action==='running');
        f.emit('M6V4X,busy');
        await until(()=>f.results.length===1);
        assert.equal(f.results[0].reason,'stop');assert.equal(f.client.status.refused,null);
    }finally{await f.client.disconnect();}
});
test('refusal messages name the sensor that is too close, with the limit used by the firmware',()=>{
    const sketch=readFileSync(new URL('../firmware/walle_m6_motion/motion.h',import.meta.url),'utf8');
    const limit=name=>+sketch.match(new RegExp('constexpr int '+name+'=(\\d+);'))[1];
    assert.deepEqual(LIMITS,{front:limit('FRONT_STOP_MM'),turn:limit('TURN_START_MM')});
    // A turn looks at the sides only: the front sensor is close to the wall anyway.
    const turn=refusal('obstacle',[18,12,40],'U');
    assert.match(turn,/left 18 mm/);assert.doesNotMatch(turn,/front|right/);assert.match(turn,/limit 30 mm/);
    const ahead=refusal('obstacle',[18,40,40],'C');
    assert.match(ahead,/front 40 mm/);assert.doesNotMatch(ahead,/left|right/);assert.match(ahead,/limit 45 mm/);
    assert.match(refusal('obstacle',[80,22,80],'A',25),/front 22 mm.*limit 25 mm/);
    assert.match(refusal('obstacle',[90,90,90],'R'),/wall/);
    assert.match(refusal('front-sensor',[40,-1,40]),/front sensor/i);
    assert.match(refusal('alignment-range',[40,40,40]),/reference/i);
    for(const why of ['not-armed-or-ready','not-ready','busy','session','bad-command','something-new'])assert.match(refusal(why,null),/did not start/i,why);
});
test('v1 and prior motion v2/v3 cannot verify in v4; cancel performs no writes',async()=>{
    const wrong=fake({identity:'M6H,1,1,READONLY'});
    await wrong.client.connect();assert.equal(wrong.client.connected,false);assert.equal(wrong.frames.length,0);
    assert.ok(wrong.writes.every(w=>w==='M6V4HELLO'));
    const prior=fake({identity:'M6V2H,2,1,1234,MOTION'});
    await prior.client.connect();assert.equal(prior.client.connected,false);
    assert.ok(prior.writes.every(w=>w==='M6V4HELLO'));
    assert.equal(await prior.client.arm('C',82,45,true),false);
    assert.equal(await prior.client.start(true),false);
    const prior3=fake({identity:'M6V3H,3,1,1234,MOTION'});
    await prior3.client.connect();assert.equal(prior3.client.connected,false);
    const cancel=fake({rejectChooser:true});await cancel.client.connect();
    assert.equal(cancel.writes.length,0);assert.match(cancel.states.at(-1)[1],/No USB port chosen/);
});
test('arm expires and is disarmed without sending a movement',async()=>{
    const f=fake({armMs:65,ackMs:40,staleMs:250});
    try{
        await f.client.connect();await until(()=>f.client.status.canArm);
        await f.client.arm('F',82,45,true);await until(()=>f.client.status.canStart);
        await until(()=>f.writes.includes('M6V4STOP')&&f.client.status.action==='idle');
        assert.equal(await f.client.start(true),false);assert.equal(f.writes.some(w=>w.startsWith('M6V4MOVE ')),false);
    }finally{await f.client.disconnect();}
});
test('missing arm acknowledgement triggers STOP, never a move',async()=>{
    const f=fake({armAck:false,armMs:250,ackMs:45,staleMs:250});
    try{
        await f.client.connect();await until(()=>f.client.status.canArm);
        await f.client.arm('F',82,45,true);
        await until(()=>f.writes.includes('M6V4STOP'));
        assert.equal(await f.client.start(true),false);assert.equal(f.writes.some(w=>w.startsWith('M6V4MOVE ')),false);
    }finally{await f.client.disconnect();}
});
test('STOP acknowledges and reports the stopped run without a second motion command',async()=>{
    const f=fake({armMs:500,ackMs:180,staleMs:300});
    try{
        await f.client.connect();await until(()=>f.client.status.canArm);
        await f.client.arm('U',82,45,true);await until(()=>f.client.status.canStart);
        await f.client.start(true);await until(()=>f.client.status.action==='running');
        await f.client.stop();await until(()=>f.results.length===1);
        assert.equal(f.results[0].reason,'stop');
        assert.equal(f.client.status.canStart,false);
        assert.equal(f.writes.filter(w=>w.startsWith('M6V4MOVE ')).length,1);
    }finally{await f.client.disconnect();}
});
test('repeated telemetry samples do not refresh liveness; STOP and close on stale data',async()=>{
    const f=fake({duplicate:true,staleMs:50});
    await f.client.connect();await until(()=>f.closed);
    assert.equal(f.client.connected,false);assert.match(f.states.at(-1)[1],/timed out/);
    assert.ok(f.writes.includes('M6V4STOP'));
});
test('unexpected active run or reboot causes STOP and disconnect',async()=>{
    const f=fake({staleMs:300});await f.client.connect();
    f.emit('M6V4T,999,0,0,1,200,200,200,2048,1,0,99,45,45,1');
    await until(()=>f.closed);assert.match(f.states.at(-1)[1],/Unexpected active run/);
    const g=fake({staleMs:300});await g.client.connect();g.emit('M6V4BOOT,4');
    await until(()=>g.closed);assert.match(g.states.at(-1)[1],/restarted/);
});
test('hardware movement controls start disabled and do not write to physical evidence',()=>{
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    const hw=readFileSync(new URL('../hardware.mjs',import.meta.url),'utf8');
    assert.match(html,/<button[^>]+id="live-arm"[^>]+disabled/);
    assert.match(html,/<button[^>]+id="live-run"[^>]+disabled/);
    assert.match(html,/<input[^>]+id="live-confirm"[^>]+disabled/);
    assert.match(hw,/visibilitychange/);
    assert.doesNotMatch(hw,/localStorage|writePhysical|savePhysical/);
});

test('missing START acknowledgement requests STOP rather than issuing another MOVE',async()=>{
    const f=fake({startAck:false,armMs:350,ackMs:65,staleMs:300});
    try{
        await f.client.connect();await until(()=>f.client.status.canArm);
        await f.client.arm('F',82,45,true);await until(()=>f.client.status.canStart);
        await f.client.start(true);await until(()=>f.writes.includes('M6V4STOP'));
        assert.equal(f.writes.filter(w=>w.startsWith('M6V4MOVE ')).length,1);
        assert.equal(await f.client.start(true),false);
    }finally{await f.client.disconnect();}
});
test('invalid PWM frame during motion and missing STOP confirmation are fail-closed',async()=>{
    const f=fake({stopAck:false,armMs:350,ackMs:70,staleMs:300});
    await f.client.connect();await until(()=>f.client.status.canArm);
    await f.client.arm('R',82,45,true);await until(()=>f.client.status.canStart);
    await f.client.start(true);await until(()=>f.client.status.action==='running');
    f.emit('M6V4T,19000,0,0,1,200,200,200,2048,1,0,1,59,-59,1');
    await until(()=>f.closed);
    assert.match(f.states.at(-1)[1],/PWM exceeds commanded limit/);
    assert.match(f.states.at(-1)[1],/STOP not confirmed/);
    assert.ok(f.writes.includes('M6V4STOP'));
});

test('182 mm cell and 180 mm straight commands remain distinct on the wire; firmware uses only enumerated movements',async()=>{
    const sketch=readFileSync(new URL('../firmware/walle_m6_motion/walle_m6_motion.ino',import.meta.url),'utf8');
    assert.match(sketch,/!strcmp\(s,"C"\)\)move=Move::Cell/);
    assert.match(sketch,/!strcmp\(s,"F"\)\)move=Move::Forward/);
    assert.match(sketch,/M6V4H,4,/);
    const f=fake({armMs:600,ackMs:200,staleMs:300});
    try{
        await f.client.connect();await until(()=>f.client.status.canArm);
        for(const move of ['F','C']){
            await f.client.arm(move,82,45,true);await until(()=>f.client.status.canStart);
            await f.client.start(true);await until(()=>f.client.status.action==='running');
            f.finish();await until(()=>f.client.status.canArm);
        }
        assert.deepEqual(f.writes.filter(w=>w.startsWith('M6V4MOVE ')),
            ['M6V4MOVE 1234 1 F 8200 45','M6V4MOVE 1234 2 C 8200 45']);
        assert.deepEqual(f.results.map(r=>r.plan.distanceMm),[180,182]);
    }finally{await f.client.disconnect();}
});

test('powered calibration and wall alignment use bounded, distinct plans',()=>{
    const spin=motionPlan('S',82,45);
    assert.equal(spin.timeoutMs,120000);assert.equal(spin.angle,-3600);
    assert.deepEqual([spin.targetLeft,spin.targetRight],[Math.round(10*Math.PI*82*19.6422),Math.round(10*Math.PI*82*19.5134)]);
    const a=motionPlan('A',82,45,[50,34,20,30,30]);
    assert.equal(a.timeoutMs,45000);assert.equal(a.targetLeft,null);
    assert.deepEqual(a.alignment,[50,34,20,30,30]);assert.ok(Object.isFrozen(a.alignment));
    assert.doesNotThrow(()=>motionPlan('A',82,45,[50,34,20,0,0]));
    for(const bad of [null,[50,34,20,30,0],[50,34,35,30,30],[50,NaN,20,0,0],[10,34,20,0,0],[50,34,20,25.1,30]])
        assert.throws(()=>motionPlan('A',82,45,bad));
    assert.equal(parseMotionFrame('M6V4R,1,alignment-complete,4,6,1').reason,'alignment-complete');
    assert.equal(parseMotionFrame('M6V4R,1,alignment-fit,4,6,1').reason,'alignment-fit');
});
test('special plans cannot start without explicit arm and use only validated serial fields',async()=>{
    const f=fake({armMs:600,ackMs:200,staleMs:300});
    try{
        await f.client.connect();await until(()=>f.client.status.canArm);
        assert.equal(await f.client.arm('A',82,45,true,[50,34,20,0,30]),false);
        assert.equal(await f.client.arm('S',82,45,false),false);
        assert.equal(f.writes.filter(w=>w.includes('ARM')).length,0);
        await f.client.arm('A',82,45,true,[50,34,20,0,0]);
        await until(()=>f.client.status.canStart);
        assert.equal(await f.client.start(false),false);
        await f.client.start(true);await until(()=>f.client.status.action==='running');
        assert.ok(f.writes.includes('M6V4MOVE 1234 1 A 8200 45 50 34 20 0 0'));
        f.finish('alignment-complete');await until(()=>f.client.status.canArm);
        assert.equal(f.results.at(-1).reason,'alignment-complete');
        await f.client.arm('S',82,45,true);await until(()=>f.client.status.canStart);
        await f.client.start(true);await until(()=>f.client.status.action==='running');
        assert.ok(f.writes.includes('M6V4MOVE 1234 2 S 8200 45'));
        await f.client.stop();await until(()=>f.client.status.canArm);
        assert.equal(f.results.at(-1).reason,'stop');
    }finally{await f.client.disconnect();}
});
