#define PI 3.1415926535897932384626433832795 // Arduino.h defines PI before the controller is included.
#include "../firmware/walle_m6_motion/alignment.h"
#include <array>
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
// A dead end, 168 mm free, seen from the robot. The middle of the wheel axle is at (aside, ahead) from the
// cell centre: that is the point WALL.E turns about, so it has to stand there to leave the turn centred.
// Sensor places and the plate outline come from the team drawing. "less" is what a sensor reads below the
// drawing: 13.4 mm gives the 39 mm measured for a centred side sensor in M5 (39.05 left, 38.45 right).
// The front sensor has not been measured, so it is tried with and without that difference.
struct DeadEnd {
  static constexpr double HALF=84;
  static double toWall(double x,double y,double dx,double dy){
    double best=4000;
    if(dx>1e-9)best=std::min(best,(HALF-x)/dx);
    if(dx<-1e-9)best=std::min(best,(-HALF-x)/dx);
    if(dy>1e-9)best=std::min(best,(HALF-y)/dy);
    return best; // open behind
  }
  static int one(double right,double front,double look,double deg,double aside,double ahead,double less){
    const double a=deg*M6_PI/180,k=a+look*M6_PI/180;
    const int mm=int(std::lround(toWall(aside+right*std::cos(a)+front*std::sin(a),
        ahead-right*std::sin(a)+front*std::cos(a),std::sin(k),std::cos(k))-less));
    return mm>0?mm:-1;
  }
  static void read(double deg,double aside,double ahead,int (&out)[3],double frontLess=13.4){
    out[0]=one(-31.6,32.5,-90,deg,aside,ahead,13.4);
    out[1]=one(0,64.3,0,deg,aside,ahead,frontLess);
    out[2]=one(31.6,32.5,90,deg,aside,ahead,13.4);
  }
  static bool touches(double deg,double aside){
    const double a=deg*M6_PI/180;
    for(const auto& p:{std::array<double,2>{20,74.5},{-20,74.5},{55,39.5},{-55,39.5},{55,-35.5},{-55,-35.5}}){
      const double x=aside+p[0]*std::cos(a)+p[1]*std::sin(a),y=-p[0]*std::sin(a)+p[1]*std::cos(a);
      if(std::abs(x)>=HALF||y>=HALF)return true;
    }
    return false;
  }
};
void turnClearance(){
  int r[3];DeadEnd::read(0,0,0,r);
  assert(r[0]==39&&r[2]==39);
  // Centred, or 5 mm to one side: the turn-around starts, runs to the end and touches nothing.
  for(double less:{0.0,13.4})for(double aside:{0.0,-5.0,5.0}){
    DeadEnd::read(0,aside,0,r,less);
    assert(startClearance(Move::Around,r)==End::Running);
    for(int deg=0;deg<=180;deg++){
      DeadEnd::read(deg,aside,0,r,less);
      assert(turningClearance(r)==End::Running&&!DeadEnd::touches(deg,aside));
    }
  }
  // 9 mm to one side a front corner touches in a full turn: refused before anything moves.
  for(double aside:{-9.0,9.0}){
    bool touch=false;for(int deg=0;deg<360;deg++)touch|=DeadEnd::touches(deg,aside);
    DeadEnd::read(0,aside,0,r);
    assert(touch);
    for(Move turn:{Move::Left,Move::Right,Move::Around,Move::Spin})assert(startClearance(turn,r)==End::Obstacle);
  }
  // Pushed against a side wall during the turn: stop. The front reading says nothing here.
  const int pushed[3]={TURN_STOP_MM,200,60},front[3]={60,1,60},unknown[3]={-1,-1,-1};
  assert(turningClearance(pushed)==End::Obstacle);
  assert(turningClearance(front)==End::Running&&startClearance(Move::Left,front)==End::Running);
  assert(turningClearance(unknown)==End::Running);
}
void forwardStops(){
  // Into a cell with a wall ahead, up to the point where the wheels stand on its centre.
  for(double less:{0.0,13.4})for(Move move:{Move::Forward,Move::Cell}){
    Plan p;assert(makePlan(move,8200,45,p));
    const double length=move==Move::Cell?182:180;
    int r[3];DeadEnd::read(0,0,-length,r,less);
    assert(startClearance(move,r)==End::Running);
    Controller c;c.begin(p,0,0,0);
    for(double done=0;done<=length;done++){
      const int32_t l=int32_t(std::lround(done*SCALE_L)),right=-int32_t(std::lround(done*SCALE_R));
      assert(std::abs(c.toGo(l,right)-(length-done))<.2);
      DeadEnd::read(0,0,done-length,r,less);
      assert(forwardClearance(r[1],c.toGo(l,right))==End::Running);
    }
  }
  // The distance to go is the average of the two wheels.
  Plan p;makePlan(Move::Forward,8200,45,p);Controller c;c.begin(p,0,0,0);
  assert(std::abs(c.toGo(int32_t(100*SCALE_L),-int32_t(80*SCALE_R))-90)<.2);
  // The same wall one cell early, or something in the way: stop at the M5 distance.
  assert(forwardClearance(FRONT_STOP_MM,120)==End::Obstacle);
  assert(forwardClearance(FRONT_STOP_MM+1,120)==End::Running);
  // Near the end: standing 20 mm too far forward would reach the wall.
  int r[3];DeadEnd::read(0,0,20-30,r);assert(forwardClearance(r[1],30)==End::Obstacle);
  // No reading: not allowed on the way, normal at the very end (the wall is nearer than the sensor can measure).
  assert(forwardClearance(-1,120)==End::Sensor);
  assert(forwardClearance(-1,FRONT_STOP_MM)==End::Running);
  const int close[3]={60,FRONT_STOP_MM,60},blind[3]={60,-1,60};
  for(Move move:{Move::Forward,Move::Cell}){
    assert(startClearance(move,close)==End::Obstacle);
    assert(startClearance(move,blind)==End::Sensor);
  }
}
// One move with a simple motor: both wheels follow the duty, then roll on by coastMm after the cut-off.
// The real roll-on has not been measured; these values only exercise the correction.
struct Bench {
  int32_t raw[2]{5000,-7000};
  uint32_t now=1000;
  HeadingCarry carry;
  double heading()const{return (-(raw[1]+7000)/SCALE_R-(raw[0]-5000)/SCALE_L)/82*180/M6_PI;}
  End move(Move kind,double coastL,double coastR,bool correct){
    Plan p;assert(makePlan(kind,8200,45,p));
    if(correct)carry.apply(p,raw[0],raw[1]);
    Controller c;c.begin(p,raw[0],raw[1],now);
    const int32_t zero[2]={raw[0],raw[1]};
    double at[2]={double(raw[0]),double(raw[1])};
    Decision d;
    for(;;){
      now+=10;d=c.update(raw[0],raw[1],now);
      if(d.end!=End::Running)break;
      for(int i=0;i<2;i++){at[i]+=(i?-1:1)*d.pwm[i]*.3;raw[i]=int32_t(std::lround(at[i]));}
    }
    raw[0]+=int32_t(std::lround(p.direction[0]*coastL*SCALE_L));
    raw[1]-=int32_t(std::lround(p.direction[1]*coastR*SCALE_R));
    now+=SETTLE_MS;
    if(correct)carry.finish(p,d.end,zero,raw);
    return d.end;
  }
};
void headingCarry(){
  // Half a millimetre of roll-on per wheel adds up over eight right turns and fails the 5 degree test.
  Bench loose;for(int i=0;i<8;i++)assert(loose.move(Move::Right,.5,.5,false)==End::Target);
  assert(std::abs(loose.heading()+720)>5);
  // With the correction only the last turn's own roll-on is left, plus the distance the wheels
  // cover between two 10 ms readings (0.8 degrees in this model).
  for(double coast:{0.0,.25,.5,1.0,2.0}){
    Bench b;for(int i=0;i<8;i++)assert(b.move(Move::Right,coast,coast,true)==End::Target);
    assert(std::abs(b.heading()+720)<=coast*2/82*180/M6_PI+.8);
  }
  // The 2x2 loop: forward moves pass the error on to the next turn as well.
  Bench loop;for(int i=0;i<4;i++){loop.move(Move::Cell,.9,.2,true);loop.move(Move::Right,.5,.5,true);}
  assert(std::abs(loop.heading()+360)<1.3);
  // Wheels rolled by hand after the move: that is a new starting position, nothing is corrected.
  Bench hand;hand.move(Move::Right,1,1,true);hand.raw[0]+=60;
  Plan p,plain;makePlan(Move::Right,8200,45,p);plain=p;
  assert(!hand.carry.apply(p,hand.raw[0],hand.raw[1])&&p.raw[0]==plain.raw[0]&&p.raw[1]==plain.raw[1]);
  // A stopped or faulty move leaves nothing to correct.
  for(End why:{End::Stop,End::Obstacle,End::Heartbeat,End::Overrun,End::NoProgress}){
    Bench b;b.move(Move::Right,1,1,true);
    const int32_t zero[2]={b.raw[0],b.raw[1]};b.carry.finish(plain,why,zero,b.raw);
    assert(!b.carry.apply(p,b.raw[0],b.raw[1])&&p.raw[0]==plain.raw[0]);
  }
  // The ten-spin calibration must be exactly ten turns, and wall alignment finds its own heading.
  for(Move own:{Move::Spin,Move::Align}){
    Bench b;b.move(Move::Right,1,1,true);Plan q;makePlan(own,8200,45,q);const Plan before=q;
    assert(!b.carry.apply(q,b.raw[0],b.raw[1])&&q.raw[0]==before.raw[0]&&q.raw[1]==before.raw[1]);
  }
  // A correction is used once.
  Bench once;once.move(Move::Right,1,1,true);p=plain;
  assert(once.carry.apply(p,once.raw[0],once.raw[1])&&p.raw[0]<plain.raw[0]&&p.raw[1]<plain.raw[1]);
  p=plain;assert(!once.carry.apply(p,once.raw[0],once.raw[1])&&p.raw[0]==plain.raw[0]);
}
int main(){
  turnClearance();
  forwardStops();
  headingCarry();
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
  const int open[]={-1,200,-1},near[]={TURN_START_MM,200,-1},frontUnknown[]={-1,-1,-1},frontNear[]={-1,FRONT_STOP_MM,-1};
  assert(startClearance(Move::Forward,open)==End::Running);
  assert(startClearance(Move::Forward,frontUnknown)==End::Sensor);
  assert(startClearance(Move::Forward,frontNear)==End::Obstacle);
  assert(startClearance(Move::Cell,open)==End::Running);
  assert(startClearance(Move::Cell,frontUnknown)==End::Sensor);
  assert(startClearance(Move::Cell,frontNear)==End::Obstacle);
  assert(startClearance(Move::Left,near)==End::Obstacle);
  assert(startClearance(Move::Left,frontUnknown)==End::Running); // not independent wall verification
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
