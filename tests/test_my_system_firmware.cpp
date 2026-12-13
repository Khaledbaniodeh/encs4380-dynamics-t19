// Host simulation of the actual sketch. This is NOT an AVR compilation or a
// physical Arduino test. Check command/timing/output behavior independently.
#include "arduino_stub/Arduino.h"
#include <cassert>
#include <iostream>
#include "../firmware/my_system_motor_lab/my_system_motor_lab.ino"

void feed(const std::string& text) {
  for (char ch:text) Serial.input.push_back(ch);
  loop();
}
void at(unsigned long time) { testClock=time; loop(); }

int main() {
  setup();
  assert(mode==IDLE && analogValues[9]==0);
  assert(Serial.output.find("# READY MOTOR_LAB_V3")!=std::string::npos);
  feed("p100\nd1000\ns\n");
  assert(mode==EXPERIMENT && analogValues[9]==0);
  at(999); assert(analogValues[9]==0);
  at(1000); assert(analogValues[9]==100);
  at(1500); feed("h\n");
  at(1999); assert(analogValues[9]==100);
  at(2000); assert(analogValues[9]==0);
  at(3000); assert(mode==IDLE);
  assert(Serial.output.find("# FINISHED")!=std::string::npos);

  feed("c\n"); assert(mode==CALIBRATION && analogValues[9]==0);
  for (int i=0;i<140;i++) encoderCallback();
  at(3020); feed("x\n");
  assert(countA==140 && mode==IDLE && analogValues[9]==0);
  assert(Serial.output.find("20,0.00,140")!=std::string::npos);

  // The watchdog does not need the browser or a working USB write operation.
  testClock=4000; feed("d60000\ns\n"); at(5000);
  assert(analogValues[9]==100);
  at(7001); assert(mode==IDLE && analogValues[9]==0);
  assert(Serial.output.find("# WATCHDOG")!=std::string::npos);

  // A manual x stops a running test without waiting for its deadline.
  testClock=8000; feed("s\n"); at(9000); assert(analogValues[9]==100);
  feed("x\n"); assert(mode==IDLE && analogValues[9]==0);

  byte oldPwm=pwmSetting;
  feed("p300\nd999\n"); assert(pwmSetting==oldPwm && durationMs==60000);
  feed(std::string(50,'z')+"s\n"); assert(mode==IDLE && analogValues[9]==0);
  feed("c\np120\n"); assert(mode==CALIBRATION && pwmSetting==oldPwm);
  feed("x\n");
  // Live manual updates are device-acknowledged and capped.
  testClock=10000; feed("l127\nd10000\nn138.5\np65\nm\n");
  assert(mode==MANUAL && analogValues[9]==65);
  feed("p127\n"); assert(analogValues[9]==127);
  feed("p128\n"); assert(analogValues[9]==127);
  feed("p0\n"); assert(analogValues[9]==0);
  feed("x\n"); assert(mode==IDLE && analogValues[9]==0);

  // Missing encoder motion cannot silently drive indefinitely.
  testClock=11000; feed("p65\nm\n"); at(13001);
  assert(mode==IDLE && analogValues[9]==0);
  assert(Serial.output.find("no encoder motion")!=std::string::npos);

  // PI uses actual counts, accepts a new target, respects cap, and zero cuts output.
  testClock=14000; feed("l127\nn138.5\nk0.5\ni1\nr100\na\n");
  assert(mode==SPEED && analogValues[9]==0);
  at(14100); assert(analogValues[9]>0 && analogValues[9]<=127);
  for(int j=0;j<23;j++) encoderCallback(); // ~100 RPM over 100 ms
  at(14200); assert(measuredRpm>90 && measuredRpm<110);
  feed("r150\n"); at(14300); assert(targetRpm==150 && analogValues[9]<=127);
  feed("r0\n"); assert(analogValues[9]==0 && integral==0);
  feed("x\n");

  // Pure integral control must start even with an initially saturated increment.
  testClock=15000; feed("k0\ni100\nr5000\na\n"); at(15100);
  assert(analogValues[9]==127 && integral<=127);
  feed("x\n");

  // Deadline is independent of incoming browser updates, including a live change.
  testClock=16000; feed("d1000\np65\nm\n"); at(16500); feed("p127\nh\n");
  at(17000); assert(mode==IDLE && analogValues[9]==0);
  testClock=18000; feed("d60000\na\n"); at(18100); at(21001);
  assert(mode==IDLE && analogValues[9]==0);

  // Malformed/config changes cannot modify CPR or gains while active.
  testClock=22000; feed("r100\nk0.5\ni1\na\n");
  float oldCpr=countsPerRev; feed("n10\nk2\nr-1\nr1e2\n");
  assert(countsPerRev==oldCpr && kp==0.5f && targetRpm==100);
  feed("x\n");
  // Quantized encoder feedback against a simulated first-order motor.
  // This exercises the real sketch's loop, not a second PI implementation.
  testClock=23000; feed("l180\nn138.5\nk1.0436\ni2.003\nr100\nd30000\na\n");
  double plantSpeed=0, remainder=0;
  for(int tick=1;tick<=250;tick++) {
    double input=analogValues[9] * (2.44361197856 * 100 / 255);
    plantSpeed += (input-plantSpeed) * (1-exp(-.1/.5209470854));
    remainder += plantSpeed * 138.5 / 600;
    while(remainder>=1) { encoderCallback(); remainder-=1; }
    testClock=23000+tick*100;
    if(tick%5==0) feed("h\n"); else loop();
    assert(mode==SPEED && analogValues[9]<=180);
    if(tick==90) { assert(fabs(plantSpeed-100)<5); feed("r150\n"); }
    if(tick==160) { assert(fabs(plantSpeed-150)<5); feed("r80\n"); }
  }
  assert(fabs(plantSpeed-80)<5);
  feed("x\n"); assert(analogValues[9]==0 && integral==0);
  std::cout<<"Firmware host checks passed: idle, baseline, timed step, completion, calibration, stop, watchdog, invalid commands.\n";
}

