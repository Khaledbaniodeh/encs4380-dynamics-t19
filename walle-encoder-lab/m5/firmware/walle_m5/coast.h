#pragma once
#include "control.h"

namespace m5 {
// Passive observation only. The original stop pose and controller remain untouched.
// Phase 6 announces a target stop with capture to follow; 4/5 are actual captured
// encoder samples (5 is the last observation, not a claim of zero speed).
struct CoastCapture {
  static constexpr uint32_t duration=1500;
  bool active=false, announced=false, finished=false;
  uint32_t started=0, sampled=0;
  int32_t rawL=0,rawR=0,stopRawL=0,stopRawR=0;
  Pose pose;
  void cancel(){active=false;announced=false;finished=false;}
  void begin(uint32_t now,const Pose& p,int32_t l,int32_t r){
    active=true;announced=false;finished=false;started=sampled=now;pose=p;stopRawL=rawL=l;stopRawR=rawR=r;
  }
  void observe(uint32_t now,float l,float r,int32_t rawLeft,int32_t rawRight,float track){
    if(!active||finished||now==sampled)return;
    pose.update(l,r,(now-sampled)/1000.f,track);
    sampled=now;rawL=rawLeft;rawR=rawRight;finished=now-started>=duration;
  }
  int phase()const{return !active?0:!announced?6:sampled==started?0:finished?5:4;}
  void sent(int phase){if(phase==6)announced=true;else if(phase==5)active=false;}
};
}
