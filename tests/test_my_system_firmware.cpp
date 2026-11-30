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
  assert(Serial.output.find("# READY MOTOR_LAB_V2")!=std::string::npos);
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
  std::cout<<"Firmware host checks passed: idle, baseline, timed step, completion, calibration, stop, watchdog, invalid commands.\n";
}
