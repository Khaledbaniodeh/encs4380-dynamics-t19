// M6 phase 1: read-only telemetry. No motor drive path exists in this sketch.
// Pin map and quadrature adapter derived from the team's M5 firmware.
#include <Arduino.h>
#include <cstring>
#include <Wire.h>
#include <VL53L1X.h>
#include <WiFi.h>
#include <esp32-hal-bt.h>
#include "pcnt_adapter.h"

constexpr uint8_t STBY=19, IN1[]={5,15}, IN2[]={25,27}, PWM[]={26,18};
constexpr uint8_t XSHUT[]={23,14,13}, ADDRESS[]={0x30,0x32,0x34};
constexpr uint8_t BATTERY=36;
constexpr uint32_t SEND_MS=100, FRESH_MS=350;
VL53L1X sensors[3];
struct Reading { int mm=-1; uint32_t time=0; bool ready=false; };
Reading tof[3];
portMUX_TYPE sensorLock=portMUX_INITIALIZER_UNLOCKED;
bool encoderReady=false, session=false;
uint32_t lastPacket=0, lastContact=0;
char input[48];
size_t len=0;
bool discard=false;

void motorOff() {
  digitalWrite(STBY, LOW);
  for(unsigned i=0;i<2;i++){
    digitalWrite(IN1[i], LOW);
    digitalWrite(IN2[i], LOW);
    digitalWrite(PWM[i], LOW);
  }
}
void setupMotorOff() {
  digitalWrite(STBY, LOW);
  pinMode(STBY, OUTPUT);
  for(unsigned i=0;i<2;i++){
    digitalWrite(IN1[i], LOW); pinMode(IN1[i], OUTPUT);
    digitalWrite(IN2[i], LOW); pinMode(IN2[i], OUTPUT);
    digitalWrite(PWM[i], LOW); pinMode(PWM[i], OUTPUT);
  }
  motorOff();
}

// Same sensor addresses, wiring and short-range setup as M5.
// Sensor I/O runs in a separate task so it cannot stall serial polling.
void sensorWorker(void*) {
  Wire.begin(21,22); Wire.setClock(100000); Wire.setTimeOut(20);
  for(auto pin:XSHUT){ digitalWrite(pin, LOW); pinMode(pin, OUTPUT); }
  delay(20);
  bool enabled[3]{};
  for(unsigned i=0;i<3;i++){
    pinMode(XSHUT[i],INPUT); delay(20); sensors[i].setTimeout(120);
    bool ok=sensors[i].init();
    if(ok){ sensors[i].setAddress(ADDRESS[i]); Wire.beginTransmission(ADDRESS[i]); ok=Wire.endTransmission()==0; }
    if(ok) ok=sensors[i].setDistanceMode(VL53L1X::Short)&&sensors[i].setMeasurementTimingBudget(50000);
    if(ok) sensors[i].startContinuous(80);
    else { digitalWrite(XSHUT[i],LOW); pinMode(XSHUT[i],OUTPUT); }
    enabled[i]=ok;
    portENTER_CRITICAL(&sensorLock); tof[i].ready=ok; portEXIT_CRITICAL(&sensorLock);
  }
  for(;;){
    for(unsigned i=0;i<3;i++) if(enabled[i]&&sensors[i].dataReady()){
      int mm=sensors[i].read(false);
      bool ok=!sensors[i].timeoutOccurred()&&sensors[i].ranging_data.range_status==VL53L1X::RangeValid&&mm>0&&mm<=4000;
      portENTER_CRITICAL(&sensorLock);
      tof[i].mm=ok?mm:-1; tof[i].time=millis();
      portEXIT_CRITICAL(&sensorLock);
    }
    delay(5);
  }
}
void command(const char* line) {
  if(strcmp(line,"M6HELLO")==0){
    motorOff(); session=true; lastContact=millis();
    Serial.printf("M6H,1,%d,READONLY\n", encoderReady?1:0);
  } else if(session && strcmp(line,"M6PING")==0){
    lastContact=millis();
  } else if(session && strcmp(line,"M6STOP")==0){
    motorOff(); lastContact=millis(); Serial.println("M6A,STOP");
  }
}
void pollCommands(){
  // Bound each loop even if a sender floods the serial connection.
  for(unsigned n=0;n<128 && Serial.available();n++){
    int c=Serial.read();
    if(c=='\n'){
      if(!discard){ if(len&&input[len-1]=='\r')len--; input[len]='\0'; command(input); }
      len=0; discard=false;
    } else if(!discard){
      if(c==0||len>=sizeof(input)-1)discard=true;
      else input[len++]=char(c);
    }
  }
}
void sendTelemetry(uint32_t now){
  int raw[2]{};
  bool valid=encoderReady;
  for(unsigned i=0;i<2;i++){
    if(!units[i]||pcnt_unit_get_count(units[i],&raw[i])!=ESP_OK)valid=false;
  }
  int ranges[]={-1,-1,-1};
  portENTER_CRITICAL(&sensorLock);
  for(unsigned i=0;i<3;i++) if(tof[i].ready&&tof[i].time&&now-tof[i].time<=FRESH_MS) ranges[i]=tof[i].mm;
  portEXIT_CRITICAL(&sensorLock);
  int battery=analogRead(BATTERY);
  Serial.printf("M6T,%lu,%d,%d,%d,%d,%d,%d,%d,0\n",
    (unsigned long)now,raw[0],raw[1],valid?1:0,ranges[0],ranges[1],ranges[2],battery);
}
void setup(){
  setupMotorOff();
  Serial.begin(115200);
  WiFi.mode(WIFI_OFF); btStop();
  bool left=initCounter(0),right=initCounter(1); encoderReady=left&&right;
  analogReadResolution(12); analogSetPinAttenuation(BATTERY,ADC_11db);
  xTaskCreatePinnedToCore(sensorWorker,"m6-tof",4096,nullptr,1,nullptr,0);
  Serial.println("M6BOOT,1");
}
void loop(){
  motorOff();
  pollCommands();
  uint32_t now=millis();
  if(session&&now-lastContact>1500)session=false;
  if(session&&now-lastPacket>=SEND_MS){ lastPacket=now; sendTelemetry(now); }
  delay(1);
}
