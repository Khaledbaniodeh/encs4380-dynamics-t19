import {clamp,profile} from './model.mjs?v=10';
export function simulator(c,id,scenario,callback){
 let elapsed=0,l=0,r=0,x=0,y=0,heading=0,integral=0,wallTarget=0,vl=0,vr=0,stopped=false,touched=0;
 function step(){
  const dt=.1;elapsed+=100;let d=(l+r)/2;const error=r-l;
  let left=Math.max(10,c.refL-y),right=Math.max(10,c.refR+y),front=scenario==='obstacle'?Math.max(12,Math.round(c.target*.6-x)):Math.round(c.target+95-x);const room=(c.corridor-110)/2;
  if(elapsed>1500&&scenario==='opening')right=250;
  if(elapsed>1500&&scenario==='invalid')left=-1;
  if(elapsed>1500&&scenario==='timeout')left=-1;
  const walls=left>0&&right>0&&left<=c.wallThreshold&&right<=c.wallThreshold;
  const desired=walls&&[3,5].includes(c.mode)?clamp(-c.wallGain*((right-c.refR)-(left-c.refL))/2,-c.wallMax,c.wallMax):0;
  if(walls)wallTarget+=clamp(desired-wallTarget,-3,3);else{wallTarget=0;integral=0;}
  const base=[4,5].includes(c.mode)?profile(c,d):c.pwm,limit=Math.max(0,Math.min(c.maxCorrection,c.maxPWM-base,base-c.minL,base-c.minR));
  const p=c.mode?c.kp*error:0,w=c.mode?-c.kp*wallTarget:0,e=error-wallTarget,next=clamp(integral+e*dt,-c.integralLimit,c.integralLimit);
  if(c.mode>=2){let candidate=p+w+c.ki*next;if(Math.abs(candidate)<=limit||(candidate>limit&&e<0)||(candidate<-limit&&e>0))integral=next;}
  const i=c.mode>=2?c.ki*integral:0,corr=clamp(p+i+w,-limit,limit);
  let pwmL=Math.round(base+corr),pwmR=Math.round(base-corr);
  vl+=(Math.max(0,pwmL-22)*1.36-vl)*.45;vr+=(Math.max(0,pwmR-22)*1.48-vr)*.45;
  if(scenario==='encoder'&&elapsed>1500)vl=0;
  // Wheel slip turns the robot without the encoders noticing, until the chassis meets the wall.
  if(scenario==='crash'&&elapsed>1500&&!touched)heading+=.006;if(touched){vl=0;vr=0;}
  const dl=vl*dt,dr=vr*dt,ds=(dl+dr)/2,dh=(dr-dl)/c.track;l+=dl;r+=dr;x+=ds*Math.cos(heading+dh/2);y+=ds*Math.sin(heading+dh/2);heading+=dh;d=(l+r)/2;if(scenario==='crash'&&!touched&&Math.abs(y)>=room){touched=elapsed;y=Math.sign(y)*room;}
  let reason=stopped?'manual-stop':d>=c.target-c.comp?'target':elapsed>=c.timeout?'timeout':c.frontStop>0&&front<=c.frontStop?'front-obstacle':touched&&elapsed-touched>=1200?'no-motion':scenario==='encoder'&&elapsed>2800?'no-motion':'running';const running=reason==='running'?1:0;
  callback({tag:'M5T',id,running,reason,ms:elapsed,elapsed,rawL:Math.round(l*c.ticksL*c.signL),rawR:Math.round(r*c.ticksR*c.signR),l,r,vl,vr,x,y,heading,deg:heading*180/Math.PI,distance:d,pwmL:running?pwmL:0,pwmR:running?pwmR:0,base,p,i,w,error,correction:corr,left,front,right,wall:left<0||right<0?4: walls?0:2,phase:2,saturated:Number(Math.abs(corr-p-i-w)>.01),period:20,adc:0,battery:0,imu:0,countL:elapsed/100,countF:elapsed/100,countR:elapsed/100,readyL:1,readyF:1,readyR:1,ageL:left<0?999:0,ageF:0,ageR:0});
  if(!running)clearInterval(timer);
 }
 let timer=setInterval(step,25);return ()=>{stopped=true;clearInterval(timer);step();};
}
