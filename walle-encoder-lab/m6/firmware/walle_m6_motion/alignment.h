#pragma once
#include "motion.h"
#include <array>

namespace m6motion {
// All references must come from the actual square/centred robot. No defaults
// authorize alignment. Only an axial, centred front sensor and a planar wall
// are supported. A rear-clearance check is an operator prerequisite.
struct AlignmentConfig {
  int frontOffset=0, frontReference=0, minimumRange=0, leftReference=0, rightReference=0;
  bool sides()const{return leftReference>0&&rightReference>0;}
  bool valid()const{
    return frontOffset>=0&&frontOffset<=80&&minimumRange>=15&&minimumRange<=60&&
      frontReference>=minimumRange+8&&frontReference<=160&&
      frontOffset+frontReference>=65&&frontOffset+frontReference<=105&&
      ((leftReference==0&&rightReference==0)||(sides()&&leftReference>=minimumRange+5&&
        rightReference>=minimumRange+5&&leftReference<=150&&rightReference<=150));
  }
};
struct WallFit {double heading=0,range=0;};
inline bool fitFrontWall(double range0,double positiveRange,double negativeRange,double posDeg,
                         double negDeg,double offset,WallFit& fit){
  if(!std::isfinite(range0)||!std::isfinite(positiveRange)||!std::isfinite(negativeRange)||
     !std::isfinite(posDeg)||!std::isfinite(negDeg)||!std::isfinite(offset)||
      offset<0||range0<=0||positiveRange<=0||negativeRange<=0||
      posDeg<15||posDeg>25||negDeg>-15||negDeg< -25)return false;
  // Reciprocal distance from rotation centre is A*cos(theta)+B*sin(theta).
  const double p=posDeg*M6_PI/180,n=negDeg*M6_PI/180;
  const double up=1/(positiveRange+offset),un=1/(negativeRange+offset);
  const double determinant=std::sin(n-p);
  if(std::abs(determinant)<0.3)return false;
  const double a=(up*std::sin(n)-un*std::sin(p))/determinant;
  const double b=(un*std::cos(p)-up*std::cos(n))/determinant;
  if(a<=0||std::abs(1/a-offset-range0)>4)return false;
  fit.heading=std::atan2(b,a)*180/M6_PI;
  fit.range=1/std::hypot(a,b)-offset;
  return std::abs(fit.heading)<=12&&fit.range>0&&std::isfinite(fit.range);
}
inline double sideError(double left,double right,const AlignmentConfig& c){
  return ((right-c.rightReference)-(left-c.leftReference))/2;
}
inline End alignmentClearance(const int (&ranges)[3],const AlignmentConfig& c){
  if(!c.valid()||ranges[1]<=0)return End::Sensor;
  for(int v:ranges)if(v>0&&v<=c.minimumRange)return End::Obstacle;
  return End::Running;
}

struct Alignment {
  enum Stage { Initial, Positive, Negative, Square, SideAngle, SideBack, SideRestore,
               Final, Done };
  Plan outer{};
  AlignmentConfig config{};
  Controller sub{};
  Stage stage=Initial;
  bool moving=false,collecting=false;
  int32_t zero[2]{};
  uint32_t start=0,waitStart=0,lastSample[3]{};
  int count=0;
  int samples[3][3]{};
  double initialRange=0,positiveRange=0,positiveHeading=0,squareHeading=0,wallRange=0,sideDistance=0;

  void begin(const Plan& p,const AlignmentConfig& c,int32_t l,int32_t r,uint32_t now){
    *this=Alignment{};outer=p;config=c;zero[0]=l;zero[1]=r;start=waitStart=now;
  }
  double heading(int32_t l,int32_t r)const{
    return (-double(delta(r,zero[1]))/SCALE_R-double(delta(l,zero[0]))/SCALE_L)/outer.track*180/M6_PI;
  }
  void wait(Stage next,uint32_t now){
    stage=next;moving=false;collecting=false;waitStart=now;count=0;
  }
  End launch(Stage next,double distance,double angle,int32_t l,int32_t r,uint32_t now){
    wait(next,now);
    if(std::abs(distance)<1&&std::abs(angle)<1)return End::Running;
    Plan p;
    if(!trimPlan(outer.track,outer.pwm,distance,angle,p))return End::AlignRange;
    sub.begin(p,l,r,now);moving=true;return End::Running;
  }
  End turnTo(Stage next,double target,int32_t l,int32_t r,uint32_t now){
    return launch(next,0,target-heading(l,r),l,r,now);
  }
  static int median3(const int (&values)[3]){
    std::array<int,3> copy{values[0],values[1],values[2]};std::sort(copy.begin(),copy.end());return copy[1];
  }
  Decision update(int32_t l,int32_t r,const int (&ranges)[3],const uint32_t (&stamps)[3],uint32_t now){
    Decision out;
    if(!config.valid()){out.end=End::AlignRange;return out;}
    if(now-start>=ALIGN_MS){out.end=End::Timeout;return out;}
    out.end=alignmentClearance(ranges,config);
    if(out.end!=End::Running)return out;
    if(moving){
      Decision d=sub.update(l,r,now);
      if(d.end==End::Target){
        // Stop and coast before taking any wall measurements.
        moving=false;waitStart=now;collecting=false;count=0;return out;
      }
      return d;
    }
    if(now-waitStart<SETTLE_MS)return out;
    if(!collecting){
      collecting=true;for(int i=0;i<3;i++)lastSample[i]=stamps[i];count=0;
      if(stage!=Initial && sub.plan.move==Move::Trim &&
          (std::abs(int64_t(delta(l,sub.zero[0]))-sub.plan.raw[0])>35||
           std::abs(int64_t(delta(r,sub.zero[1]))-sub.plan.raw[1])>35)){
        // No-op stages have no new submove; previous counts are still checked
        // against the last completed trim. A substantial coast is a fault.
        out.end=End::Overrun;return out;
      }
    }
    if(now-waitStart>1900){out.end=End::Sensor;return out;}
    const bool needSides=config.sides()&&(stage==Square||stage==Final);
    if(!stamps[1]||stamps[1]==lastSample[1])return out;
    if(needSides&&(!stamps[0]||!stamps[2]||stamps[0]==lastSample[0]||stamps[2]==lastSample[2]))return out;
    for(int i=0;i<3;i++)lastSample[i]=stamps[i];
    for(int i=0;i<3;i++)samples[i][count]=ranges[i];
    if(++count<3)return out;
    const int front=median3(samples[1]),left=median3(samples[0]),right=median3(samples[2]);
    auto spread=[](const int (&v)[3]){return *std::max_element(v,v+3)-*std::min_element(v,v+3);};
    if(spread(samples[1])>5){out.end=End::AlignFit;return out;}
    const double h=heading(l,r);
    const auto sideOK=[&]{return left>0&&right>0&&spread(samples[0])<=5&&spread(samples[2])<=5;};
    switch(stage){
      case Initial:
        if(std::abs(front-config.frontReference)>18){out.end=End::AlignRange;break;}
        initialRange=front;out.end=turnTo(Positive,20,l,r,now);break;
      case Positive:
        positiveRange=front;positiveHeading=h;out.end=turnTo(Negative,-20,l,r,now);break;
      case Negative:{
        WallFit fit;
        if(!fitFrontWall(initialRange,positiveRange,front,positiveHeading,h,config.frontOffset,fit)){
          out.end=End::AlignFit;break;
        }
        squareHeading=fit.heading;wallRange=fit.range;
        out.end=turnTo(Square,squareHeading,l,r,now);break;
      }
      case Square:{
        if(std::abs(h-squareHeading)>3||std::abs(front-wallRange)>5){out.end=End::AlignFit;break;}
        if(config.sides()){
          if(!sideOK()){out.end=End::Sensor;break;}
          const double err=sideError(left,right,config);
          if(std::abs(err)>6){out.end=End::AlignLateral;break;}
          if(std::abs(err)>3){
            // Small lateral shift: rotate toward the smaller gap, back away
            // from the wall at 20°, restore heading, then recenter front gap.
            sideDistance=std::abs(err)/std::sin(20*M6_PI/180);
            out.end=turnTo(SideAngle,squareHeading+(err>0?20:-20),l,r,now);break;
          }
        }
        out.end=launch(Final,front-config.frontReference,0,l,r,now);break;
      }
      case SideAngle:
        out.end=launch(SideBack,-sideDistance,0,l,r,now);break;
      case SideBack:
        out.end=turnTo(SideRestore,squareHeading,l,r,now);break;
      case SideRestore:
        if(std::abs(h-squareHeading)>3){out.end=End::AlignFit;break;}
        if(std::abs(front-config.frontReference)>22){out.end=End::AlignRange;break;}
        out.end=launch(Final,front-config.frontReference,0,l,r,now);break;
      case Final:
        if(std::abs(front-config.frontReference)>5||std::abs(h-squareHeading)>3){
          out.end=End::AlignRange;break;
        }
        if(config.sides()&&(!sideOK()||std::abs(sideError(left,right,config))>5)){
          out.end=sideOK()?End::AlignLateral:End::Sensor;break;
        }
        stage=Done;out.end=End::Aligned;break;
      case Done:out.end=End::Aligned;break;
      default:out.end=End::AlignRange;break;
    }
    return out;
  }
};
}
