import test from 'node:test';
import assert from 'node:assert/strict';
import { M6Serial, parseM6Frame } from '../transport.mjs';
import { encoderDelta } from '../hardware.mjs';
import { readFileSync } from 'node:fs';

const packet='M6T,123,300,-301,1,42,-1,90,2048,0';
test('M6 identity and strict read-only telemetry validation',()=>{
    assert.deepEqual(parseM6Frame('M6H,1,1,READONLY'),{kind:'hello',encoderReady:true});
    assert.deepEqual(parseM6Frame(packet),{kind:'telemetry',ms:123,left:300,right:-301,encoderOK:true,ranges:[42,-1,90],adc:2048});
    for(const line of ['M5H,1,1,READONLY','M6H,2,1,READONLY','M6H,1,1,DRIVE',
        packet.replace(',0',',1'),packet.replace('123','-1'),packet.replace('300','2147483648'),
        packet.replace('300','NaN'),packet.replace(',42,',',0,'),packet.replace('2048','4096'),packet+',9',
        'M6T,123,0,0,2,42,-1,90,2048,0'])
        assert.equal(parseM6Frame(line),null,line);
    assert.deepEqual(parseM6Frame('M6T,4294967295,-2147483648,2147483647,0,-1,-1,-1,0,0')?.encoderOK,false);
    assert.equal(encoderDelta(-2147483648,2147483647),1);
    assert.equal(encoderDelta(2147483647,-2147483648),-1);
});
function fixture({hello='M6H,1,1,READONLY',reject=false,stream=true}={}){
    let controller, closed=false, chosen=0, baud=null;
    const commands=[], frames=[], states=[], warnings=[];
    const encode=s=>new TextEncoder().encode(s);
    const emit=(s)=>{try{controller.enqueue(encode(s));}catch{}};
    const port={
        readable:new ReadableStream({start(c){controller=c;}}),
        writable:new WritableStream({write(bytes){
            const command=new TextDecoder().decode(bytes).trim();
            commands.push(command);
            if(command==='M6HELLO'){
                // Also verify buffered lines and CRLF handling.
                emit(hello.slice(0,7));emit(hello.slice(7)+'\r\n');
                if(stream)emit(packet+'\n');
            }
            if(command==='M6PING'&&stream)emit(packet+'\n');
            if(command==='M6STOP')emit('M6A,STOP\n');
        }}),
        async open(options){baud=options.baudRate;},
        async close(){closed=true;}
    };
    const serial={async requestPort(){chosen++;if(reject){const e=new Error('cancelled');e.name='NotFoundError';throw e;}return port;}};
    const client=new M6Serial({serial,handshakeMs:90,staleMs:80,pollMs:15,
        onState:(...args)=>states.push(args),onFrame:f=>frames.push(f),onWarning:m=>warnings.push(m)});
    return {client,emit,commands,frames,states,warnings,get closed(){return closed;},get chosen(){return chosen;},get baud(){return baud;}};
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=600){
    const start=Date.now();while(!fn()&&Date.now()-start<ms)await wait(10);
    assert.ok(fn(),'Timed out waiting for expected state');
}
test('serial chooser, handshake, live frame, STOP acknowledgement and cleanup',async()=>{
    const f=fixture();
    assert.equal(f.chosen,0);
    await f.client.stop();
    assert.deepEqual(f.commands,[]);
    await f.client.connect();
    assert.equal(f.chosen,1);assert.equal(f.baud,115200);
    assert.equal(f.client.connected,true);
    assert.equal(f.frames[0].right,-301);
    await f.client.stop();
    assert.ok(f.warnings.some(m=>m.includes('acknowledged')));
    await f.client.disconnect();
    assert.equal(f.closed,true);assert.equal(f.client.connected,false);
    assert.ok(f.commands.every(c=>['M6HELLO','M6PING','M6STOP'].includes(c)));
});
test('wrong firmware and pre-handshake telemetry never become live',async()=>{
    const f=fixture({hello:'M5H,1,1,READONLY'});
    await f.client.connect();
    assert.equal(f.client.connected,false);assert.equal(f.frames.length,0);
    assert.ok(f.commands.every(c=>c==='M6HELLO'));
    assert.ok(f.states.at(-1)[1].includes('No M6'));
});
test('cancelled port chooser reports cancellation without commands',async()=>{
    const f=fixture({reject:true});
    await f.client.connect();
    assert.deepEqual(f.commands,[]);
    assert.match(f.states.at(-1)[1],/No USB port chosen/);
});
test('stale telemetry disconnects rather than retaining verification',async()=>{
    const f=fixture({stream:false});await f.client.connect();
    await until(()=>f.closed);
    assert.equal(f.client.connected,false);
    assert.match(f.states.at(-1)[1],/timed out/);
});
test('board restart clears session and requires reconnection',async()=>{
    const f=fixture();await f.client.connect();f.emit('M6BOOT,1\n');
    await until(()=>f.closed);
    assert.equal(f.client.connected,false);assert.match(f.states.at(-1)[1],/restarted/);
});
test('read-only sketch exposes no motor-drive or PWM commands',()=>{
    const fw=readFileSync(new URL('../firmware/walle_m6/walle_m6.ino',import.meta.url),'utf8');
    assert.doesNotMatch(fw,/digitalWrite\([^;]*HIGH\)|ledcWrite|analogWrite|M6START|M6MOVE/);
    assert.match(fw,/digitalWrite\(STBY, LOW\)/);
    assert.match(fw,/M6H,1,%d,READONLY/);
});
