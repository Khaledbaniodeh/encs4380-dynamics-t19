#pragma once
#include <cstdint>
#include <string>
#include <deque>
#include <sstream>
#include <iomanip>
#include <array>
using byte = uint8_t;
struct __FlashStringHelper {};
#define F(s) reinterpret_cast<const __FlashStringHelper *>(s)
const int OUTPUT=1, INPUT_PULLUP=2, HIGH=1, LOW=0, CHANGE=3;
inline unsigned long testClock = 0;
inline std::array<int,32> analogValues{}, digitalValues{};
inline void (*encoderCallback)() = nullptr;
inline unsigned long millis() { return testClock; }
inline void pinMode(int,int) {}
inline void analogWrite(int pin,int value) { analogValues[pin]=value; }
inline void digitalWrite(int pin,int value) { digitalValues[pin]=value; }
inline void noInterrupts() {}
inline void interrupts() {}
inline int digitalPinToInterrupt(int pin) { return pin; }
inline void attachInterrupt(int,void (*callback)(),int) { encoderCallback=callback; }
struct FakeSerial {
  std::deque<char> input;
  std::string output;
  void begin(int) {}
  int available() { return input.size(); }
  char read() { char value=input.front(); input.pop_front(); return value; }
  void print(const __FlashStringHelper* s) { output += reinterpret_cast<const char*>(s); }
  void print(const char* s) { output += s; }
  void print(char c) { output += c; }
  void print(byte value) { print(static_cast<unsigned int>(value)); }
  template<class T> void print(T value) { std::ostringstream stream; stream<<value; output+=stream.str(); }
  void print(double value,int digits) { std::ostringstream stream; stream<<std::fixed<<std::setprecision(digits)<<value; output+=stream.str(); }
  template<class T> void println(T value) { print(value); output+='\n'; }
};
inline FakeSerial Serial;
