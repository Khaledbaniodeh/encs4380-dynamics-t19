#include "../firmware/walle_m5/control.h"
#include <cassert>
#include <iostream>
using namespace m5;
int main(){
 Config c;assert(valid(c));c.pwm=180;c.maxPWM=180;assert(valid(c));c.pwm=181;assert(!valid(c));c=Config{};
 Pose p;p.update(100,105,.1f,c.track);assert(p.heading>0&&p.y>0&&p.distance()==102.5f);
 Controller x;x.step(c,p,35,35,.02);assert(x.left==x.right&&x.left==55);
 c.mode=1;x.step(c,p,35,35,.02);assert(x.left>x.right&&x.i==0);
 c.mode=2;c.ki=1;for(int j=0;j<10;j++)x.step(c,p,35,35,.02);assert(x.integral>0&&x.i>0);
 c.kp=10;float before=x.integral;x.step(c,p,35,35,.02);assert(x.saturated&&x.integral==before&&x.left<=c.maxPWM&&x.right>=c.minR);
 c=Config{};c.mode=3;Pose q;Controller wall;wall.step(c,q,30,50,.02);assert(wall.wallTarget<0&&wall.w>0&&wall.left>=wall.right);
 Controller reverse;reverse.step(c,q,50,30,.02);assert(reverse.wallTarget>0&&reverse.w<0&&reverse.right>=reverse.left);
 wall.step(c,q,30,200,.02);assert(wall.wallState==2&&wall.wallTarget==0&&wall.w==0);
 wall.step(c,q,-1,35,.02);assert(wall.wallState==4&&wall.w==0);
 c.target=180;assert(profile(c,0)==c.startPWM);assert(profile(c,90)>c.startPWM&&profile(c,90)<c.cruise);assert(profile(c,180)==0);
 assert(fault(750,0,0,2000,0,0));assert(fault(1200,1100,0,2000,0,0));assert(!fault(100,0,0,2000,0,0));
 std::cout<<"Controller: PWM limits, pose, P/PI, anti-windup, wall sign/fallback, short profile, safety passed\n";
}
