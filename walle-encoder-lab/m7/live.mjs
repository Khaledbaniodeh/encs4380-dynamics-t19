// Listens to the robot over USB and writes the second each line arrived in front of it. It only listens: nothing is ever sent to the robot.
import {stamp} from './log.mjs?v=5';
const LONG=400;
export class LogSerial{
 constructor({serial=globalThis.navigator?.serial,onLines=()=>{},onState=()=>{}}={}){Object.assign(this,{serial,onLines,onState,port:null});}
 get connected(){return !!this.port;}
 async connect(){
  if(this.port||this.opening)return;if(!this.serial){this.onState('off','This browser cannot read USB. Open the page in Chrome or Edge on a computer.');return;}
  this.opening=true;let port=null;this.onState('opening','Choose the ESP32 in the browser window.');
  try{port=await this.serial.requestPort();await port.open({baudRate:115200,bufferSize:16384});}
  catch(e){this.opening=false;this.onState('off',e.name==='NotFoundError'?'No port chosen. Press Connect ESP32 again and pick the robot.':'The port did not open. Close the Arduino Serial Monitor or any other lab page that uses the robot, then try again.');return;}
  this.opening=false;this.port=port;this.t0=performance.now();this.onState('on','Listening. Now press the start switch on the robot.');this.loop=this.read(port);
 }
 async read(port){
  const dec=new TextDecoder();let line='',skip=false,why='USB connection ended. The lines received so far are kept.';
  try{this.reader=port.readable.getReader();for(;;){const {value,done}=await this.reader.read();if(done)break;const got=[],t=(performance.now()-this.t0)/1000;
   for(const c of dec.decode(value,{stream:true})){if(c==='\n'){const l=line.replace(/\r$/,'');if(!skip&&l.trim())got.push(stamp(t)+l);line='';skip=false;}else if(!skip&&(line+=c).length>LONG){line='';skip=true;}}
   if(got.length)this.onLines(got);}}
  catch{why='The USB cable came out or the robot lost power. The lines received so far are kept.';}
  try{this.reader.releaseLock();}catch{}try{await port.close();}catch{}
  if(this.port===port){this.port=null;this.onState('off',this.asked?'Disconnected.':why);}this.asked=false;
 }
 async close(){if(!this.port)return;this.asked=true;try{await this.reader.cancel();}catch{}await this.loop;}
}
