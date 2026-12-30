#define PI 3.1415926535897932384626433832795 // Arduino.h defines PI before the controller is included.
#include "../firmware/walle_m6_motion/alignment.h"
#include <cassert>
#include <iostream>
using namespace m6motion;
// Ideal flat-wall geometry, exact encoder feedback and quantized ToF readings.
// This exercises the logic, not physical traction, PWM response or clearance.
struct VirtualRobot {
  double x=0,y=0,heading=0;
  int32_t l=0,r=0;
  void reach(const Controller& sub,double track){
    int32_t nl=sub.zero[0]+sub.plan.raw[0],nr=sub.zero[1]+sub.plan.raw[1];
    const double dl=double(nl-l)/SCALE_L,dr=-double(nr-r)/SCALE_R;
    const double dh=(dr-dl)/track,ds=(dl+dr)/2;
    const double mid=heading+dh/2;
    x+=ds*std::cos(mid);y+=ds*std::sin(mid);heading+=dh;l=nl;r=nr;
  }
};
End virtualAlignment(AlignmentConfig cfg,double targetHeading,double distance,double lateral,bool stallSide=false){
  Plan p;assert(makePlan(Move::Align,8200,45,p));Alignment a;VirtualRobot robot;
  a.begin(p,cfg,0,0,1);
  const double phi=targetHeading*M6_PI/180;
  for(uint32_t now=101;now<ALIGN_MS+200;now+=100){
    if(a.moving)robot.reach(a.sub,p.track);
    const double front=(distance-robot.x*std::cos(phi)-robot.y*std::sin(phi))/
                       std::cos(robot.heading-phi)-cfg.frontOffset;
    const double lat=lateral-robot.x*std::sin(phi)+robot.y*std::cos(phi);
    const int ranges[]={int(std::lround(cfg.leftReference?cfg.leftReference-lat:80)),
      int(std::lround(front)),int(std::lround(cfg.rightReference?cfg.rightReference+lat:80))};
    const uint32_t stamps[]={stallSide?100:now,now,stallSide?100:now};
    Decision d=a.update(robot.l,robot.r,ranges,stamps,now);
    if(d.end!=End::Running){
      if(d.end==End::Aligned){
        assert(std::abs(robot.heading-phi)*180/M6_PI<=3);
        assert(std::abs(front-cfg.frontReference)<=5);
        if(cfg.sides())assert(std::abs(lat)<=5);
      }
      return d.end;
    }
  }
  return End::Timeout;
}
int main(){
  Plan p;
  assert(makePlan(Move::Forward,8200,50,p));
  assert(p.raw[0]==3536&&p.raw[1]==-3512);
  assert(p.direction[0]==1&&p.direction[1]==1);
  assert(makePlan(Move::Cell,8200,50,p));
  assert(p.raw[0]==3575&&p.raw[1]==-3551);
  assert(p.direction[0]==1&&p.direction[1]==1);
  assert(makePlan(Move::Left,8200,50,p));
  assert(p.raw[0]==-1265&&p.raw[1]==-1257&&p.direction[0]==-1&&p.direction[1]==1);
  assert(makePlan(Move::Right,8200,50,p));
  assert(p.raw[0]==1265&&p.raw[1]==1257&&p.direction[0]==1&&p.direction[1]==-1);
  assert(makePlan(Move::Around,8200,50,p));
  assert(p.raw[0]==2530&&p.raw[1]==2513);
  assert(!makePlan(Move::Forward,0,50,p));
  assert(!makePlan(Move::Forward,8200,100,p));
  assert(!makePlan(Move::Forward,8200,34,p));
  assert(!makePlan(static_cast<Move>(99),8200,40,p));
  assert(delta(INT32_MIN,INT32_MAX)==1);
  assert(delta(INT32_MAX,INT32_MIN)==-1);
  makePlan(Move::Cell,8200,50,p);
  Controller cell;cell.begin(p,0,0,0);
  assert(cell.update(3536,-3512,10).end==End::Running); // old 180mm endpoint is not the cell target
  assert(cell.update(3575,-3551,20).end==End::Target);
  makePlan(Move::Left,8200,60,p);
  Controller c;c.begin(p,100,-200,10);
  auto d=c.update(100,-200,20);
  assert(d.end==End::Running&&d.pwm[0]==-60&&d.pwm[1]==60);
  d=c.update(100-800,-200-300,40);
  assert(std::abs(d.pwm[0])<std::abs(d.pwm[1]));
  d=c.update(100+p.raw[0],-200-1000,60);
  assert(d.pwm[0]==0&&d.pwm[1]>0);
  d=c.update(100+p.raw[0],-200+p.raw[1],80);
  assert(d.end==End::Target&&d.pwm[0]==0&&d.pwm[1]==0);
  c.begin(p,0,0,0);
  d=c.update(41,0,20);assert(d.end==End::Direction&&d.pwm[0]==0);
  d=c.update(p.raw[0]-101,0,20);assert(d.end==End::Overrun);
  c.begin(p,0,0,0);
  d=c.update(-3,0,650);assert(d.end==End::NoProgress);
  c.begin(p,0,0,0);assert(c.update(0,0,8000).end==End::Timeout);
  assert(watchdog(600,0,599,0)==End::Heartbeat);
  assert(watchdog(120,119,0,0)==End::LoopStall);
  assert(watchdog(8000,7999,7999,0)==End::Timeout);
  assert(watchdog(25,20,22,0)==End::Running);
  assert(watchdog(10,UINT32_MAX-500,UINT32_MAX-20,UINT32_MAX-500)==End::Running);
  const int open[]={-1,200,-1},near[]={30,200,-1},frontUnknown[]={-1,-1,-1},frontNear[]={-1,45,-1};
  assert(clearance(Move::Forward,open)==End::Running);
  assert(clearance(Move::Forward,frontUnknown)==End::Sensor);
  assert(clearance(Move::Forward,frontNear)==End::Obstacle);
  assert(clearance(Move::Cell,open)==End::Running);
  assert(clearance(Move::Cell,frontUnknown)==End::Sensor);
  assert(clearance(Move::Cell,frontNear)==End::Obstacle);
  assert(clearance(Move::Left,near)==End::Obstacle);
  assert(clearance(Move::Left,frontUnknown)==End::Running); // not independent wall verification
  assert(mayStart(true,true,true,true,1,0,10,10));
  assert(!mayStart(true,true,false,true,1,0,10,10));
  assert(!mayStart(true,true,true,true,1,1,10,10));
  assert(!mayStart(true,true,true,true,1,0,ARM_MS,10));
  assert(!mayStart(true,true,true,true,1,0,10,HEART_MS));
  assert(!mayStart(false,true,true,true,1,0,10,10));
  assert(!mayStart(true,true,true,false,1,0,10,10));
  assert(makePlan(Move::Spin,8200,45,p));
  assert(p.raw[0]==std::lround(10*M6_PI*82*SCALE_L));
  assert(p.raw[1]==std::lround(10*M6_PI*82*SCALE_R)&&p.timeout==SPIN_MS);
  assert(watchdog(9000,8999,8999,0,SPIN_MS)==End::Running);
  assert(watchdog(SPIN_MS,SPIN_MS-1,SPIN_MS-1,0,SPIN_MS)==End::Timeout);
  assert(watchdog(9000,8300,8999,0,SPIN_MS)==End::Heartbeat);
  Plan trim;assert(trimPlan(82,45,-20,0,trim)&&trim.direction[0]==-1&&trim.direction[1]==-1);
  assert(!trimPlan(82,45,-23,0,trim));
  assert(!trimPlan(82,45,0,46,trim));
  AlignmentConfig front{50,34,20,0,0},sides{50,34,20,30,30};
  assert(front.valid()&&sides.valid());assert(!AlignmentConfig{}.valid());
  AlignmentConfig invalid{50,34,20,0,30};assert(!invalid.valid());
  WallFit fit;
  auto range=[](double deg){return 84/std::cos((deg-8)*M6_PI/180)-50;};
  assert(fitFrontWall(range(0),range(20),range(-20),20,-20,50,fit));
  assert(std::abs(fit.heading-8)<.0001&&std::abs(fit.range-34)<.0001);
  assert(!fitFrontWall(range(0)+20,range(20),range(-20),20,-20,50,fit));
  assert(alignmentClearance(frontUnknown,front)==End::Sensor);
  const int tooClose[]={30,20,31};
  assert(alignmentClearance(tooClose,front)==End::Obstacle);
  assert(virtualAlignment(front,8,89,0)==End::Aligned);
  assert(virtualAlignment(front,-8,80,0)==End::Aligned);
  assert(virtualAlignment(sides,6,84,5)==End::Aligned);
  assert(virtualAlignment(sides,-6,84,-5)==End::Aligned);
  assert(virtualAlignment(sides,0,84,8)==End::AlignLateral);
  assert(virtualAlignment(front,18,84,0)==End::AlignFit);
  assert(virtualAlignment(front,0,110,0)==End::AlignRange);
  assert(virtualAlignment(sides,0,84,0,true)==End::Sensor);
  std::cout<<"M6 powered calibration and ideal-wall alignment/fault checks: PASS\n";
  std::cout<<"M6 target geometry, direction, individual wheel stop, synchronization, faults and watchdog: PASS\n";
}
