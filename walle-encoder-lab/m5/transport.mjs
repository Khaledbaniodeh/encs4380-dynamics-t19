import {parse} from './model.mjs?v=10';
export class Transport {
 constructor(onFrame,onLoss){this.onFrame=onFrame;this.onLoss=onLoss;this.bad=0;this.verified=false;}
 async connect(){
  if(!navigator.serial)throw Error('Web Serial unavailable: use desktop Chrome/Edge over HTTPS or localhost.');
  this.port=await navigator.serial.requestPort();await this.port.open({baudRate:115200});
  this.reader=this.port.readable.getReader();this.writer=this.port.writable.getWriter();this.closed=false;this.read();
  for(let attempt=0;attempt<4;attempt++){try{const h=await this.request('M5HELLO','M5H');if(!h.ready)throw Error('M5 firmware reports PCNT/PWM initialization failure.');this.verified=true;break;}catch(e){if(attempt===3)throw e;}}
  this.timer=setInterval(()=>{if(this.verified)this.write('M5PING').catch(e=>this.fail(e.message));},200);
  await this.write('M5PING');
 }
 async read(){
  let buf='',discard=false;const dec=new TextDecoder();
  try{while(!this.closed){const {value,done}=await this.reader.read();if(done)break;for(const ch of dec.decode(value,{stream:true})){if(ch==='\n'){if(!discard)this.receive(buf);buf='';discard=false;}else if(!discard){buf+=ch;if(buf.length>1024){discard=true;this.bad++;}}}}}
  catch(e){if(!this.closed)this.fail(e.message);}
  if(!this.closed)this.fail('Serial disconnected; device heartbeat watchdog will stop motors.');
 }
 receive(line){
  if(!line.trim())return;
  const f=parse(line);if(!f){this.bad++;return;}
  if(f.tag==='M5BOOT'&&this.verified){this.fail('Unexpected ESP32 reset. Reconnect and verify hardware.');return;}
  if(this.pending&&(f.tag===this.pending.tag&&(f.tag!=='M5A'||(f.command===this.pending.command&&(this.pending.id===undefined||f.id===this.pending.id)))||f.tag==='M5X')){
   const p=this.pending;this.pending=null;clearTimeout(p.timer);f.tag==='M5X'?p.reject(Error('Device rejected: '+f.reason)):p.resolve(f);
  }
  if(this.verified)this.onFrame(f);
 }
 write(s){if(!this.writer||this.closed||this.writer.desiredSize<=0)return Promise.reject(Error('Serial writer unavailable or backed up.'));return this.writer.write(new TextEncoder().encode(s+'\n'));}
 request(s,tag='M5A',command,id){if(this.pending)return Promise.reject(Error('Waiting for previous acknowledgement.'));
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending=null;reject(Error('Missing acknowledgement. Verify dedicated M5 firmware, close Serial Monitor and reconnect.'));},tag==='M5H'?1800:900);this.pending={tag,command,id,timer,resolve,reject};this.write(s).catch(e=>{clearTimeout(timer);this.pending=null;reject(e);});});
 }
 async close(){if(this.closed)return;this.verified=false;clearInterval(this.timer);try{if(this.writer)await this.write('M5STOP');}catch{}this.closed=true;if(this.pending){clearTimeout(this.pending.timer);this.pending.reject(Error('Disconnected'));this.pending=null;}try{await this.reader?.cancel();this.reader?.releaseLock();this.writer?.releaseLock();await this.port?.close();}catch{}}
 fail(reason){if(this.closed)return;this.verified=false;clearInterval(this.timer);this.onLoss(reason);this.close();}
}
