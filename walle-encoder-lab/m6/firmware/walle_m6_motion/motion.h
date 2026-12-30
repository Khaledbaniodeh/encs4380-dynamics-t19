#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

// Hardware-independent, encoder-target controller. No motor I/O here.
namespace m6motion {
constexpr double SCALE_L=19.6422, SCALE_R=19.5134, M6_PI=3.141592653589793;
constexpr int MIN_PWM=35, MAX_PWM=60;
constexpr uint32_t HEART_MS=600, CONTROL_MS=120, TIMEOUT_MS=8000,
                   STALL_MS=650, ARM_MS=5000, SETTLE_MS=300, SPIN_MS=120000, ALIGN_MS=45000;
enum class Move { Forward, Cell, Left, Right, Around, Spin, Align, Trim };
enum class End { Running, Target, Stop, Heartbeat, LoopStall, Timeout,
                 NoProgress, Direction, Encoder, Obstacle, Sensor, PWM, Overrun, Frame, Aligned, AlignFit, AlignRange, AlignLateral };
inline const char* name(End r) {
  switch (r) {
    case End::Running:return "running"; case End::Target:return "encoder-target";
    case End::Stop:return "stop"; case End::Heartbeat:return "heartbeat";
    case End::LoopStall:return "loop-stall"; case End::Timeout:return "timeout";
    case End::NoProgress:return "no-progress"; case End::Direction:return "encoder-direction";
    case End::Encoder:return "encoder-read"; case End::Obstacle:return "obstacle";
    case End::Sensor:return "front-sensor"; case End::PWM:return "pwm-fault";
    case End::Overrun:return "encoder-overshoot"; case End::Frame:return "bad-frame";
    case End::Aligned:return "alignment-complete"; case End::AlignFit:return "alignment-fit";
    case End::AlignRange:return "alignment-range"; case End::AlignLateral:return "alignment-lateral";
  }
  return "unknown";
}
struct Plan {
  Move move=Move::Forward;
  int32_t raw[2]{};
  int direction[2]{};
  int pwm=0;
  double track=82;
  uint32_t timeout=TIMEOUT_MS;
};
// Signed forward travel: left raw +, right raw -. Heading positive left.
// track100 is hundredths of a mm. Restricted commissioning range.
inline bool makePlan(Move move, uint32_t track100, uint32_t pwm, Plan& p) {
  if (track100<6000 || track100>11000 || pwm<MIN_PWM || pwm>MAX_PWM) return false;
  const double b=track100/100.0;
  double l=180,r=180;
  p.timeout=TIMEOUT_MS;p.track=b;
  switch(move){
    case Move::Forward: break;
    case Move::Cell: l=r=182;break;
    case Move::Left:l=-M6_PI*b/4; r=-l;break;
    case Move::Right:l=M6_PI*b/4; r=-l;break;
    case Move::Around:l=M6_PI*b/2; r=-l;break;
    case Move::Spin:l=10*M6_PI*b; r=-l;p.timeout=SPIN_MS;break;
    case Move::Align:p.move=move;p.pwm=int(pwm);p.timeout=ALIGN_MS;p.raw[0]=p.raw[1]=0;
      p.direction[0]=p.direction[1]=0;return true;
    default:return false;
  }
  p.move=move; p.pwm=int(pwm);
  p.raw[0]=int32_t(std::lround(l*SCALE_L));
  p.raw[1]=int32_t(std::lround(-r*SCALE_R));
  p.direction[0]=l>0?1:-1;
  p.direction[1]=r>0?1:-1;
  return p.raw[0]&&p.raw[1];
}
inline bool trimPlan(double track,int pwm,double distance,double angleDeg,Plan& p){
  if(!std::isfinite(track)||track<60||track>110||pwm<MIN_PWM||pwm>MAX_PWM||
      !std::isfinite(distance)||!std::isfinite(angleDeg)||std::abs(distance)>22.0||
      std::abs(angleDeg)>45.0||(distance!=0&&angleDeg!=0))return false;
  double turn=angleDeg*M6_PI/180*track/2;
  const double l=distance-turn,r=distance+turn;
  p=Plan{};p.move=Move::Trim;p.track=track;p.pwm=pwm;
  p.raw[0]=int32_t(std::lround(l*SCALE_L));p.raw[1]=int32_t(std::lround(-r*SCALE_R));
  p.direction[0]=l>0?1:-1;p.direction[1]=r>0?1:-1;
  return p.raw[0]!=0&&p.raw[1]!=0;
}
inline int32_t delta(int32_t current,int32_t zero){
  const uint32_t d=uint32_t(current)-uint32_t(zero);
  return d<=uint32_t(INT32_MAX)?int32_t(d):int32_t(int64_t(d)-4294967296LL);
}
// The wheels roll on a little after the motors are cut, so every move ends slightly past its heading.
// Over eight turns that adds up. HeadingCarry keeps the heading error left by one move and takes it
// off the next one. It uses encoder counts only, so it cannot see slip or a wrong track width.
struct HeadingCarry {
  static constexpr int STILL=10; // raw counts, about 0.5 mm: more than this means somebody rolled the wheels
  bool held=false;
  int32_t want[2]{}, rest[2]{};
  void clear(){held=false;}
  void finish(const Plan& p,End end,const int32_t (&zero)[2],const int32_t (&raw)[2]){
    held=end==End::Target&&p.move!=Move::Spin&&p.move!=Move::Align&&p.move!=Move::Trim;
    for(int i=0;i<2;i++){want[i]=int32_t(uint32_t(zero[i])+uint32_t(p.raw[i]));rest[i]=raw[i];}
  }
  // Call once a move is certain to start. True when the targets were corrected.
  bool apply(Plan& p,int32_t l,int32_t r){
    const bool use=held&&p.move!=Move::Spin&&p.move!=Move::Align&&p.move!=Move::Trim&&
        std::abs(int64_t(delta(l,rest[0])))<=STILL&&std::abs(int64_t(delta(r,rest[1])))<=STILL;
    held=false;
    if(!use)return false;
    // Half the difference between the wheels, in mm. Plus: the robot stands too far to the left.
    const double error=(-delta(r,want[1])/SCALE_R-delta(l,want[0])/SCALE_L)/2;
    p.raw[0]+=int32_t(std::lround(error*SCALE_L));
    p.raw[1]+=int32_t(std::lround(error*SCALE_R));
    return true;
  }
};
struct Decision {End end=End::Running; int pwm[2]{};};
struct Controller {
  Plan plan{};
  int32_t zero[2]{};
  int64_t progress[2]{};
  uint32_t lastProgress[2]{}, start=0;
  void begin(const Plan& p,int32_t l,int32_t r,uint32_t now){
    plan=p;zero[0]=l;zero[1]=r;start=now;
    for(int i=0;i<2;i++){progress[i]=0;lastProgress[i]=now;}
  }
  // Average distance the wheels still have to cover, in mm.
  double toGo(int32_t l,int32_t r)const{
    const double left=(int64_t(plan.raw[0])-delta(l,zero[0]))*(plan.raw[0]>0?1:-1)/SCALE_L;
    const double right=(int64_t(plan.raw[1])-delta(r,zero[1]))*(plan.raw[1]>0?1:-1)/SCALE_R;
    return (left+right)/2;
  }
  Decision update(int32_t l,int32_t r,uint32_t now){
    Decision d;
    if(now-start>=plan.timeout){d.end=End::Timeout;return d;}
    const int32_t counts[2]={l,r};
    double fraction[2]{};
    int64_t left[2]{};
    bool done[2]{};
    for(int i=0;i<2;i++){
      const int sense=plan.raw[i]>0?1:-1;
      const int64_t target=std::abs(int64_t(plan.raw[i]));
      const int64_t travelled=int64_t(delta(counts[i],zero[i]))*sense;
      // Approximately 2 mm of reversed motion or 5 mm past the target
      // is a commissioning fault, not a reason to reverse automatically.
      if(travelled < -40){d.end=End::Direction;return d;}
      if(travelled > target+100){d.end=End::Overrun;return d;}
      if(travelled>progress[i]+2){progress[i]=travelled;lastProgress[i]=now;}
      left[i]=target-travelled; done[i]=left[i]<=0;
      if(!done[i]&&now-lastProgress[i]>=STALL_MS){d.end=End::NoProgress;return d;}
      fraction[i]=std::max(0.0,std::min(1.0,double(travelled)/target));
    }
    if(done[0]&&done[1]){d.end=End::Target;return d;}
    for(int i=0;i<2;i++){
      if(done[i])continue;
      // Bounded taper near target and reduce the leading wheel's duty.
      // These conservative commissioning gains are NOT measured tuning.
      const double taper=std::max(0.0,std::min(1.0,left[i]/400.0));
      const double lead=std::max(0.0,fraction[i]-fraction[1-i]);
      const double base=MIN_PWM+(plan.pwm-MIN_PWM)*taper;
      const int duty=std::max(MIN_PWM,std::min(plan.pwm,int(std::lround(base-32*lead))));
      d.pwm[i]=plan.direction[i]*duty;
    }
    return d;
  }
};
// Limits on the ToF readings, in mm. A centred WALL.E reads about 39 mm to each side wall (M5 measurement).
// In the drawing it can stand about 7 mm off centre before a front corner touches in a turn. Check these on
// the robot before the first turn between walls.
constexpr int FRONT_STOP_MM=45; // driving forward, as in M5
constexpr int TURN_START_MM=30; // side reading before a turn: 9 mm off centre
constexpr int TURN_STOP_MM=20;  // side reading during a turn: it drops to about 32 mm by itself
// Forward: the wheels stop on the cell centre, where a wall ahead is nearer than FRONT_STOP_MM and may be too
// near to measure. So the wall only counts while it is nearer than the distance still to drive.
inline End forwardClearance(int front,double toGo){
  constexpr double SLACK_MM=5;
  if(front<=0)return toGo>FRONT_STOP_MM?End::Sensor:End::Running;
  return front<=FRONT_STOP_MM&&front+SLACK_MM<toGo?End::Obstacle:End::Running;
}
// Turning on the spot: the front sensor passes close to the walls by itself, so only the sides count.
inline End turningClearance(const int (&ranges)[3],int limit=TURN_STOP_MM){
  for(int i:{0,2})if(ranges[i]>0&&ranges[i]<=limit)return End::Obstacle;
  return End::Running;
}
inline bool goesForward(Move move){return move==Move::Forward||move==Move::Cell;}
// Before a move starts, with its whole distance still to go.
inline End startClearance(Move move,const int (&ranges)[3]){
  return goesForward(move)?forwardClearance(ranges[1],180):turningClearance(ranges,TURN_START_MM);
}
inline bool mayStart(bool ready,bool session,bool armed,bool idle,uint32_t id,uint32_t previous,
                     uint32_t armAge,uint32_t heartAge){
  return ready&&session&&armed&&idle&&id>previous&&armAge<ARM_MS&&heartAge<HEART_MS;
}
inline End watchdog(uint32_t now,uint32_t heart,uint32_t control,uint32_t started,uint32_t limit=TIMEOUT_MS){
  if(now-heart>=HEART_MS)return End::Heartbeat;
  if(now-control>=CONTROL_MS)return End::LoopStall;
  if(now-started>=limit)return End::Timeout;
  return End::Running;
}
}
