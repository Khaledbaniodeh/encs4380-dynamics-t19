import test from 'node:test';import assert from 'node:assert/strict';
import {LogSerial} from '../live.mjs';import {readLog} from '../log.mjs';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function port({fail}={}){let ctl;const p={wrote:0,opened:0,closed:0,open:async()=>{if(fail)throw Error(fail);p.opened++;p.readable=new ReadableStream({start:c=>{ctl=c;}});},close:async()=>{p.closed++;},get writable(){p.wrote++;return null;},send:t=>ctl.enqueue(new TextEncoder().encode(t)),end:()=>ctl.close(),drop:()=>ctl.error(Error('The device has been lost.'))};return p;}
const setup=(o)=>{const p=port(o),got=[],states=[],s=new LogSerial({serial:{requestPort:async()=>p},onLines:x=>got.push(...x),onState:(a,b)=>states.push([a,b])});return {p,got,states,s};};
test('lines are put together from pieces and stamped; nothing is ever sent',async()=>{
 const {p,got,s}=setup();await s.connect();p.send('mm: HAL X, team T19, es');p.send('p32, maze 4x4, goal (2,2)-(2,2)\r\nMoved forward to (0,1)');await wait(20);assert.equal(got.length,1);p.send(', heading=0\n');await wait(20);
 assert.equal(got.length,2);assert.match(got[1],/^\[ +\d+\.\d{3}\] Moved forward to \(0,1\), heading=0$/);assert.equal(readLog(got.join('\n')).run.moves.length,1);assert.equal(p.wrote,0);await s.close();assert.equal(p.closed,1);assert.equal(s.connected,false);
});
test('a cable pulled out keeps what arrived and says so',async()=>{const {p,got,states,s}=setup();await s.connect();p.send('a\n');await wait(10);p.drop();await wait(20);assert.equal(got.length,1);assert.equal(states.at(-1)[0],'off');assert.match(states.at(-1)[1],/USB/);assert.equal(s.connected,false);assert.equal(p.closed,1);});
test('noise without line ends cannot fill the memory',async()=>{const {p,got,s}=setup();await s.connect();p.send('x'.repeat(5000)+'\nok\n');await wait(20);assert.equal(got.length,1);assert.match(got[0],/ok$/);await s.close();});
test('no port chosen, a busy port and a browser without USB each say what to do',async()=>{
 const none=[],a=new LogSerial({serial:{requestPort:async()=>{throw Object.assign(Error('x'),{name:'NotFoundError'});}},onState:(k,t)=>none.push(t)});await a.connect();assert.match(none.at(-1),/No port chosen/);
 const {states,s}=setup({fail:'Failed to open serial port.'});await s.connect();assert.match(states.at(-1)[1],/Close the Arduino Serial Monitor/);
 const out=[],b=new LogSerial({serial:undefined,onState:(k,t)=>out.push(t)});await b.connect();assert.match(out.at(-1),/Chrome or Edge/);
});
