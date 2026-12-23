#pragma once
#include <cmath>
#include <cstdint>
#include <algorithm>
namespace m5 {
inline float clamp(float x,float lo,float hi){return std::max(lo,std::min(x,hi));}
struct Config {
  float mode=0, target=910, pwm=55, kp=.6f, ki=.1f, maxCorrection=25, integralLimit=60,
    ticksL=19.6422f,ticksR=19.5134f,signL=1,signR=-1,track=82,diameter=43,
    minL=35,minR=35,refL=35,refR=35,wallGain=.5f,wallMax=12,wallThreshold=100,
    hysteresis=8,filter=.35f,age=250,frontStop=45,startPWM=40,cruise=65,maxPWM=90,
    accel=150,decel=200,comp=0,timeout=25000,corridor=168;
};
inline bool valid(const Config& c){
  return c.mode>=0 && c.mode<=5 && c.mode==int(c.mode) && c.target>=20 && c.target<=1500
    && c.pwm>=35 && c.pwm<=180 && c.kp>=0 && c.kp<=10 && c.ki>=0 && c.ki<=5
    && c.maxCorrection>=0 && c.maxCorrection<=90 && c.integralLimit>=0 && c.integralLimit<=500
    && c.ticksL>=1 && c.ticksL<=100 && c.ticksR>=1 && c.ticksR<=100
    && std::abs(c.signL)==1 && std::abs(c.signR)==1 && c.track>=30 && c.track<=200
    && c.diameter>=10 && c.diameter<=100 && c.minL>=0 && c.minL<=100 && c.minR>=0 && c.minR<=100
    && c.refL>=10 && c.refL<=150 && c.refR>=10 && c.refR<=150
    && c.wallGain>=0 && c.wallGain<=5 && c.wallMax>=0 && c.wallMax<=40
    && c.wallThreshold>=20 && c.wallThreshold<=300 && c.hysteresis>=0 && c.hysteresis<=30
    && c.filter>0 && c.filter<=1 && c.age>=100 && c.age<=1000 && c.frontStop>=0 && c.frontStop<=150
    && c.startPWM>=35 && c.startPWM<=180 && c.cruise>=35 && c.cruise<=180 && c.maxPWM>=35 && c.maxPWM<=180
    && c.pwm<=c.maxPWM && c.startPWM<=c.cruise && c.cruise<=c.maxPWM
    && c.minL<=c.pwm && c.minR<=c.pwm && c.minL<=c.startPWM && c.minR<=c.startPWM
    && c.accel>=0 && c.accel<=1500 && c.decel>=0 && c.decel<=1500 && c.comp>=0 && c.comp<c.target/2
    && c.timeout>=1000 && c.timeout<=60000 && c.corridor>=80 && c.corridor<=300
    && c.refL<c.wallThreshold && c.refR<c.wallThreshold;
}
struct Pose {
  float l=0,r=0,x=0,y=0,heading=0,vl=0,vr=0;
  void update(float left,float right,float dt,float track){
    float dl=left-l,dr=right-r,ds=(dl+dr)/2,dh=(dr-dl)/track;
    float mid=heading+dh/2; x+=ds*std::cos(mid); y+=ds*std::sin(mid);heading+=dh;
    vl=dl/dt;vr=dr/dt;l=left;r=right;
  }
  float distance()const{return (l+r)/2;}
};
// Limit each ramp by distance independently: short runs naturally have no cruise plateau.
inline float profile(const Config& c,float travelled){
  float end=c.target-c.comp, remaining=end-travelled;
  if(remaining<=0)return 0;
  float a=c.accel>0?clamp(travelled/c.accel,0,1):1;
  float d=c.decel>0?clamp(remaining/c.decel,0,1):1;
  return c.startPWM+(c.cruise-c.startPWM)*std::min(a,d);
}
struct Controller {
  float integral=0,wallTarget=0,filteredL=0,filteredR=0;
  bool leftWall=false,rightWall=false,filterReady=false;
  float p=0,i=0,w=0,correction=0,error=0,wallError=0,base=0;
  int left=0,right=0,wallState=0,phase=0; bool saturated=false;
  void step(const Config& c,const Pose& pose,float l,float r,float dt){
    bool wallMode=c.mode==3||c.mode==5, ramp=c.mode==4||c.mode==5;
    error=pose.r-pose.l;
    leftWall=l>0&&l<=c.wallThreshold+(leftWall?c.hysteresis:0);
    rightWall=r>0&&r<=c.wallThreshold+(rightWall?c.hysteresis:0);
    wallState=l<=0||r<=0?4:(leftWall?(rightWall?0:2):(rightWall?1:3));
    float desired=0; wallError=0;
    if(wallMode&&wallState==0){
      if(!filterReady){filteredL=l;filteredR=r;filterReady=true;}
      else {filteredL+=c.filter*(l-filteredL);filteredR+=c.filter*(r-filteredR);}
      wallError=((filteredR-c.refR)-(filteredL-c.refL))/2;
      desired=clamp(-c.wallGain*wallError,-c.wallMax,c.wallMax);
    } else filterReady=false;
    // With an opening, immediately remove wall influence from the desired mismatch;
    // returning walls ramp in. Reset I to avoid retaining wall-directed bias.
    if(!wallMode||wallState!=0){if(wallTarget!=0)integral=0;wallTarget=0;}
    else wallTarget+=clamp(desired-wallTarget,-30*dt,30*dt);
    base=ramp?profile(c,pose.distance()):c.pwm;
    phase=ramp?(base>=c.cruise-.01f?2:((pose.distance()/std::max(1.f,c.accel)) < ((c.target-c.comp-pose.distance())/std::max(1.f,c.decel))?1:3)):2;
    float limit=std::max(0.f,std::min({c.maxCorrection,c.maxPWM-base,base-c.minL,base-c.minR}));
    float e=error-wallTarget;
    p=c.mode==0?0:c.kp*error;w=c.mode==0?0:-c.kp*wallTarget;
    float next=clamp(integral+e*dt,-c.integralLimit,c.integralLimit);
    if(c.mode>=2){
      float candidate=p+w+c.ki*next;
      if(std::abs(candidate)<=limit || (candidate>limit&&e<0) || (candidate<-limit&&e>0))integral=next;
    }else integral=0;
    i=c.mode>=2?c.ki*integral:0;
    float cmd=p+i+w; correction=clamp(cmd,-limit,limit);saturated=std::abs(cmd-correction)>.01f;
    left=int(std::lround(clamp(base+correction,0,c.maxPWM)));
    right=int(std::lround(clamp(base-correction,0,c.maxPWM)));
  }
};
inline const char* fault(uint32_t now,uint32_t heart,uint32_t started,uint32_t timeout,uint32_t progressL,uint32_t progressR){
  if(now-heart>=750)return "heartbeat";
  if(now-started>=timeout)return "timeout";
  if(now-progressL>=1200||now-progressR>=1200)return "no-motion";
  return nullptr;
}
}
