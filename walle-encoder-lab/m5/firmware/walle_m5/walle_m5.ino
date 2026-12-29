#include <Arduino.h>
#include <Wire.h>
#include <VL53L1X.h>
#include <WiFi.h>
#include <esp32-hal-bt.h>
#include <esp_timer.h>
#include <soc/gpio_struct.h>
#include "control.h"
#include "coast.h"
#include "pcnt_adapter.h"
using namespace m5;
constexpr uint8_t STBY=19, IN1[]={5,15}, IN2[]={25,27}, PWM[]={26,18};
constexpr uint8_t XSHUT[]={23,14,13}, ADDRESS[]={0x30,0x32,0x34};
constexpr uint32_t PERIOD=20;
VL53L1X sensors[3];
struct Reading {int mm=-1; uint32_t time=0,count=0; bool ready=false;};
Reading tof[3];
portMUX_TYPE sensorLock=portMUX_INITIALIZER_UNLOCKED, motorLock=portMUX_INITIALIZER_UNLOCKED;
bool imu=false,ready=false,session=false;
Config cfg;
Pose pose;
CoastCapture coast;
Controller control;
int32_t raw[2]{},zero[2]{},lastProgress[2]{};
uint32_t lastTick=0,lastPacket=0,runStart=0,heart=0,progress[2]{},runId=0,manualDeadline=0;
uint32_t lastControl=0,periodActual=0,adcRaw=0;float battery=0;
int pwmL=0,pwmR=0;bool manual=false;
volatile bool running=false;
const char* reason="boot";
char input[512];size_t len=0;bool discard=false;
void stopLocked(const char* why){
  GPIO.out_w1tc=1UL<<STBY;
  if(running)reason=why;
  running=false;
}
void stop(const char* why){
  portENTER_CRITICAL(&motorLock);stopLocked(why);portEXIT_CRITICAL(&motorLock);
  ledcWrite(PWM[0],0);ledcWrite(PWM[1],0);pwmL=pwmR=0;
  coast.cancel();
}
void safety(void*){
  uint32_t now=millis();
  portENTER_CRITICAL(&motorLock);
  if(running){
    if(now-heart>=750)stopLocked("heartbeat");
    else if(now-lastControl>=150)stopLocked("loop-stall");
    else if(now-runStart>=uint32_t(cfg.timeout))stopLocked("timeout");
  }
  portEXIT_CRITICAL(&motorLock);
}
bool drive(int l,int r){
  const int duties[]={l,r};
  for(int i=0;i<2;i++){
    digitalWrite(IN1[i],duties[i]>0);digitalWrite(IN2[i],duties[i]<0);
    if(!ledcWrite(PWM[i],std::min(180,abs(duties[i])))){stop("pwm-fault");return false;}
  }
  portENTER_CRITICAL(&motorLock);
  if(running)GPIO.out_w1ts=1UL<<STBY;
  portEXIT_CRITICAL(&motorLock);
  pwmL=l;pwmR=r;return true;
}
void sensorWorker(void*){
  Wire.begin(21,22);Wire.setClock(100000);Wire.setTimeOut(20);
  for(auto pin:XSHUT){digitalWrite(pin,LOW);pinMode(pin,OUTPUT);}
  delay(20);
  for(int i=0;i<3;i++){
    pinMode(XSHUT[i],INPUT);delay(20);sensors[i].setTimeout(120);
    bool ok=sensors[i].init();
    if(ok){sensors[i].setAddress(ADDRESS[i]);Wire.beginTransmission(ADDRESS[i]);ok=Wire.endTransmission()==0;}
    if(ok)ok=sensors[i].setDistanceMode(VL53L1X::Short)&&sensors[i].setMeasurementTimingBudget(50000);
    if(ok)sensors[i].startContinuous(80);
    else {digitalWrite(XSHUT[i],LOW);pinMode(XSHUT[i],OUTPUT);}
    portENTER_CRITICAL(&sensorLock);tof[i].ready=ok;portEXIT_CRITICAL(&sensorLock);
  }
  Wire.beginTransmission(0x68);bool detected=Wire.endTransmission()==0;
  portENTER_CRITICAL(&sensorLock);imu=detected;portEXIT_CRITICAL(&sensorLock);
  for(;;){
    for(int i=0;i<3;i++)if(tof[i].ready&&sensors[i].dataReady()){
      int mm=sensors[i].read(false);
      bool ok=!sensors[i].timeoutOccurred()&&sensors[i].ranging_data.range_status==VL53L1X::RangeValid&&mm>0;
      portENTER_CRITICAL(&sensorLock);
      tof[i].mm=ok?mm:-1;tof[i].time=millis();if(ok)tof[i].count++;
      portEXIT_CRITICAL(&sensorLock);
    }
    delay(5);
  }
}
int fresh(const Reading& r,uint32_t now){return r.ready&&r.time&&now-r.time<=uint32_t(cfg.age)?r.mm:-1;}
void snapshot(Reading (&r)[3],bool& detected){
  portENTER_CRITICAL(&sensorLock);for(int i=0;i<3;i++)r[i]=tof[i];detected=imu;portEXIT_CRITICAL(&sensorLock);
}
bool readCounts(){
  for(int i=0;i<2;i++){int value=0;if(!units[i]||pcnt_unit_get_count(units[i],&value)!=ESP_OK)return false;raw[i]=value;}return true;
}
void update(uint32_t now){
  if(now-lastTick<PERIOD)return;
  periodActual=now-lastTick;lastTick=now;
  portENTER_CRITICAL(&motorLock);lastControl=now;portEXIT_CRITICAL(&motorLock);
  if(!readCounts()){stop("encoder-read");return;}
  if(!running){
    if(pwmL||pwmR)stop(reason);
    // A normal profiled stop leaves STBY low; these encoder readings cannot drive the motors.
    if(coast.active){
      int32_t nl=int32_t(uint32_t(raw[0])-uint32_t(zero[0]))*int(cfg.signL);
      int32_t nr=int32_t(uint32_t(raw[1])-uint32_t(zero[1]))*int(cfg.signR);
      coast.observe(now,nl/cfg.ticksL,nr/cfg.ticksR,raw[0],raw[1],cfg.track);
    }
    // Continue observing encoder counts while idle; do not command motion.
    if(runId==0){zero[0]=zero[1]=0;pose.update(raw[0]*cfg.signL/cfg.ticksL,raw[1]*cfg.signR/cfg.ticksR,periodActual/1000.f,cfg.track);}
    return;
  }
  float dt=periodActual/1000.f;
  int32_t nl=int32_t(uint32_t(raw[0])-uint32_t(zero[0]))*int(cfg.signL);
  int32_t nr=int32_t(uint32_t(raw[1])-uint32_t(zero[1]))*int(cfg.signR);
  pose.update(nl/cfg.ticksL,nr/cfg.ticksR,dt,cfg.track);
  if(manual){if(now-runStart>=manualDeadline)stop("manual-complete");return;}
  if(nl< -int(3*cfg.ticksL)||nr< -int(3*cfg.ticksR)){stop("encoder-direction");return;}
  int32_t n[]={nl,nr};
  for(int k=0;k<2;k++)if(n[k]>lastProgress[k]+2){lastProgress[k]=n[k];progress[k]=now;}
  if(const char* f=fault(now,heart,runStart,uint32_t(cfg.timeout),progress[0],progress[1])){stop(f);return;}
  Reading readings[3];bool detected;snapshot(readings,detected);
  int front=fresh(readings[1],now);
  if(cfg.frontStop>0&&front>0&&front<=cfg.frontStop){stop("front-obstacle");return;}
  if(pose.distance()>=cfg.target-cfg.comp){stop("target");if(!strcmp(reason,"target")&&(cfg.mode==4||cfg.mode==5))coast.begin(now,pose,raw[0],raw[1]);return;}
  if(periodActual>100){stop("loop-overrun");return;}
  control.step(cfg,pose,fresh(readings[0],now),fresh(readings[2],now),dt);
  drive(control.left,control.right);
}
void emit(const char* str){Serial.println(str);}
void reject(const char* why){Serial.printf("M5X,%s\n",why);}
bool parseConfig(char* save,Config& c){
  float* fields[]={&c.mode,&c.target,&c.pwm,&c.kp,&c.ki,&c.maxCorrection,&c.integralLimit,&c.ticksL,&c.ticksR,&c.signL,&c.signR,&c.track,&c.diameter,&c.minL,&c.minR,&c.refL,&c.refR,&c.wallGain,&c.wallMax,&c.wallThreshold,&c.hysteresis,&c.filter,&c.age,&c.frontStop,&c.startPWM,&c.cruise,&c.maxPWM,&c.accel,&c.decel,&c.comp,&c.timeout,&c.corridor};
  for(auto f:fields){char* t=strtok_r(nullptr," ",&save);if(!t)return false;char* end;*f=strtof(t,&end);if(*end||!std::isfinite(*f))return false;}
  return !strtok_r(nullptr," ",&save)&&valid(c);
}
void startRun(uint32_t id,bool isManual,int l=0,int r=0,uint32_t time=0){
  if(!ready||!session||running||millis()-heart>=500||!readCounts()){reject("not-ready");return;}
  coast.cancel();zero[0]=raw[0];zero[1]=raw[1];pose=Pose{};control=Controller{};manual=isManual;manualDeadline=time;runId=id;
  lastProgress[0]=lastProgress[1]=0;uint32_t now=millis();progress[0]=progress[1]=now;
  portENTER_CRITICAL(&motorLock);runStart=lastControl=now;reason="running";running=true;portEXIT_CRITICAL(&motorLock);
  lastTick=now;
  if(manual)drive(l,r);
  Serial.printf("M5A,START,%lu\n",(unsigned long)id);
}
void command(){
  char* save=nullptr;char* name=strtok_r(input," ",&save);if(!name)return;
  if(!strcmp(name,"M5HELLO")){stop("reconnect");session=true;heart=millis();Serial.printf("M5H,1,%d,PCNT-TOF\n",ready);return;}
  if(!session)return;
  if(!strcmp(name,"M5PING")){portENTER_CRITICAL(&motorLock);heart=millis();portEXIT_CRITICAL(&motorLock);return;}
  if(!strcmp(name,"M5STOP")){stop("manual-stop");emit("M5A,STOP,0");return;}
  if(running){reject("busy");return;}
  if(!strcmp(name,"M5CFG")){Config candidate;if(!parseConfig(save,candidate)){reject("configuration");return;}coast.cancel();cfg=candidate;emit("M5A,CONFIG,0");return;}
  unsigned long id;int n=0;if(!save||!*save){reject("bad-command");return;}
  if(!strcmp(name,"M5START")&&sscanf(save,"%lu %n",&id,&n)==1&&id>0&&save[n]==0){startRun(id,false);return;}
  int l,r;unsigned time;
  if(!strcmp(name,"M5MANUAL")&&sscanf(save,"%lu %d %d %u %n",&id,&l,&r,&time,&n)==4&&save[n]==0&&id>0&&l>=-60&&l<=60&&r>=-60&&r<=60&&(l||r)&&time>=100&&time<=1000){startRun(id,true,l,r,time);return;}
  reject("bad-command");
}
void telemetry(uint32_t now){
  if(!session||now-lastPacket<100)return;lastPacket=now;
  Reading rs[3];bool detected;snapshot(rs,detected);
  // ADC is monitor-only; validity means only that the conversion is plausible, not verified.
  adcRaw=analogRead(36);battery=analogReadMilliVolts(36)*.0061f;
  // Keep the first stopped record at the original stop pose. Tail packets use their actual
  // encoder sample time, and never re-enable the driver or run the controller.
  const int coastPhase=coast.phase();
  const bool passive=coastPhase==4||coastPhase==5;
  const Pose& measured=passive?coast.pose:pose;
  const uint32_t sampleTime=passive?coast.sampled:coastPhase==6?coast.started:now;
  const int32_t sampleRawL=passive?coast.rawL:coastPhase==6?coast.stopRawL:raw[0],sampleRawR=passive?coast.rawR:coastPhase==6?coast.stopRawR:raw[1];
  char packet[480];
  int size=snprintf(packet,sizeof(packet),"M5T,%lu,%lu,%d,%s,%ld,%ld,%.3f,%.3f,%.3f,%.3f,%.3f,%.3f,%.5f,%d,%d,%.3f,%.3f,%.3f,%.3f,%.3f,%d,%d,%d,%d,%d,%d,%d,%lu,%lu,%lu,%lu,%d,%lu,%.3f,%d,%d,%d,%lu,%lu,%lu\n",
    (unsigned long)sampleTime,(unsigned long)runId,int(running),reason,(long)sampleRawL,(long)sampleRawR,measured.l,measured.r,measured.vl,measured.vr,measured.x,measured.y,measured.heading,pwmL,pwmR,passive?measured.r-measured.l:control.error,passive?0.f:control.p,passive?0.f:control.i,passive?0.f:control.w,passive?0.f:control.base,fresh(rs[0],now),fresh(rs[1],now),fresh(rs[2],now),control.wallState,coastPhase?coastPhase:control.phase,int(!passive&&control.saturated),int(detected),(unsigned long)periodActual,(unsigned long)rs[0].count,(unsigned long)rs[1].count,(unsigned long)rs[2].count,int(adcRaw),(unsigned long)(sampleTime-runStart),battery,int(rs[0].ready),int(rs[1].ready),int(rs[2].ready),(unsigned long)(now-rs[0].time),(unsigned long)(now-rs[1].time),(unsigned long)(now-rs[2].time));
  // Serialize only a complete packet; avoid blocking the motor-control loop.
  if(size>0&&size<int(sizeof(packet))&&Serial.availableForWrite()>=size&&Serial.write((uint8_t*)packet,size)==size_t(size)){
    coast.sent(coastPhase);
    // Subsequent idle display retains the last actual observation, not an invented zero.
    if(coastPhase==5)pose=coast.pose;
  }
}
void setup(){
  digitalWrite(STBY,LOW);pinMode(STBY,OUTPUT);
  Serial.setTxBufferSize(1024);Serial.begin(115200);
  WiFi.mode(WIFI_OFF);if(btStarted())btStop();
  bool motorOK=true;
  for(int j=0;j<2;j++){pinMode(IN1[j],OUTPUT);pinMode(IN2[j],OUTPUT);motorOK=ledcAttach(PWM[j],20000,8)&&motorOK;}
  for(auto &wheel:ENCODER)for(auto pin:wheel)pinMode(pin,INPUT);
  bool pcntL=initCounter(0),pcntR=initCounter(1);
  analogReadResolution(12);analogSetPinAttenuation(36,ADC_11db);
  esp_timer_handle_t timer;esp_timer_create_args_t args{};args.callback=safety;args.name="m5-stop";
  ready=motorOK&&pcntL&&pcntR&&esp_timer_create(&args,&timer)==ESP_OK&&esp_timer_start_periodic(timer,10000)==ESP_OK;
  xTaskCreatePinnedToCore(sensorWorker,"tof",4096,nullptr,1,nullptr,0);
  stop("boot");emit("M5BOOT,1");
}
void loop(){
  for(int n=0;n<128&&Serial.available();n++){
    int ch=Serial.read();
    if(ch=='\n'){if(!discard&&len){input[len]=0;command();}len=0;discard=false;}
    else if(ch!='\r'&&!discard){if(ch<32||ch>126||len>=sizeof(input)-1){discard=true;stop("bad-frame");}else input[len++]=char(ch);}
  }
  uint32_t now=millis();update(now);telemetry(now);delay(1);
}
