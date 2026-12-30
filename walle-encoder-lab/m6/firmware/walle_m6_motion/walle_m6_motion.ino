// M6 commissioning firmware v4. Separate from the compile-checked read-only sketch.
// Hardware map and PCNT adapter inherited from M5; physical verification pending.
#include <Arduino.h>
#include <cstring>
#include <Wire.h>
#include <VL53L1X.h>
#include <WiFi.h>
#include <esp32-hal-bt.h>
#include <esp_timer.h>
#include <esp_random.h>
#include <soc/gpio_struct.h>
#include "pcnt_adapter.h"
#include "motion.h"
#include "alignment.h"
using namespace m6motion;

constexpr uint8_t STBY=19, IN1[]={5,15}, IN2[]={25,27}, PWM[]={26,18};
constexpr uint8_t XSHUT[]={23,14,13}, ADDRESS[]={0x30,0x32,0x34};
constexpr uint8_t BATTERY=36;
constexpr uint32_t SEND_MS=100, FRESH_MS=350, STEP_MS=10;
VL53L1X sensors[3];
struct Reading { int mm=-1; uint32_t time=0; bool ready=false; };
Reading tof[3];
portMUX_TYPE sensorLock=portMUX_INITIALIZER_UNLOCKED, motorLock=portMUX_INITIALIZER_UNLOCKED;

bool ready=false, encoderReady=false, pwmReady[2]{}, armed=false, session=false;
uint8_t phase=0; // main-loop state: idle, running, passive settling
uint32_t token=0, armTime=0, runId=0, lastId=0, lastPacket=0, lastStep=0, settleStart=0;
int32_t raw[2]{};
int actualPWM[2]{};
Controller controller;
Alignment alignment;
HeadingCarry carry;
Plan runPlan;
AlignmentConfig runAlignment;
int32_t runZero[2]{};

char input[128];
size_t len=0;
bool discard=false;
// Accessed by both main loop and independent timer; protect under motorLock.
volatile bool active=false;
volatile uint32_t heart=0, controlTime=0, started=0, motionLimit=TIMEOUT_MS;
volatile End terminal=End::Stop;

void stopLocked(End why) {
  // Direct register clear of GPIO19 removes bridge enable immediately.
  GPIO.out_w1tc=1UL<<STBY;
  if(active)terminal=why;
  active=false;
}
void zeroPWM() {
  for(unsigned i=0;i<2;i++){
    if(pwmReady[i])ledcWrite(PWM[i],0);
    digitalWrite(IN1[i],LOW); digitalWrite(IN2[i],LOW); actualPWM[i]=0;
  }
}
void disableDrive(End why) {
  portENTER_CRITICAL(&motorLock);stopLocked(why);portEXIT_CRITICAL(&motorLock);
  armed=false;zeroPWM();
}
bool isActive() {
  portENTER_CRITICAL(&motorLock); bool value=active; portEXIT_CRITICAL(&motorLock);
  return value;
}
uint32_t heartAge(uint32_t now) {
  portENTER_CRITICAL(&motorLock); uint32_t age=now-heart; portEXIT_CRITICAL(&motorLock);
  return age;
}
void refreshHeart(uint32_t now){
  portENTER_CRITICAL(&motorLock);heart=now;portEXIT_CRITICAL(&motorLock);
}
void safetyTimer(void*) {
  const uint32_t now=millis();
  portENTER_CRITICAL(&motorLock);
  if(active){const End why=watchdog(now,heart,controlTime,started,motionLimit);if(why!=End::Running)stopLocked(why);}
  portEXIT_CRITICAL(&motorLock);
}
bool drive(const Decision& d) {
  if(!d.pwm[0]&&!d.pwm[1]){
    // A measurement pause keeps the run watchdog active but removes drive.
    portENTER_CRITICAL(&motorLock);GPIO.out_w1tc=1UL<<STBY;portEXIT_CRITICAL(&motorLock);
    zeroPWM();return isActive();
  }
  // This is the only enable path, reachable only after a validated one-shot move.
  for(unsigned i=0;i<2;i++){
    int duty=d.pwm[i]; if(abs(duty)>MAX_PWM){disableDrive(End::PWM);return false;}
    digitalWrite(IN1[i],duty>0);digitalWrite(IN2[i],duty<0);
    if(!ledcWrite(PWM[i],abs(duty))){disableDrive(End::PWM);return false;}
    actualPWM[i]=duty;
  }
  portENTER_CRITICAL(&motorLock);
  // A concurrent safety stop is never overridden.
  if(active)GPIO.out_w1ts=1UL<<STBY;
  bool enabled=active;
  portEXIT_CRITICAL(&motorLock);
  if(!enabled)zeroPWM();
  return enabled;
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

bool readCounts(){
  if(!encoderReady)return false;
  for(unsigned i=0;i<2;i++){
    int v=0;
    if(!units[i]||pcnt_unit_get_count(units[i],&v)!=ESP_OK)return false;
    raw[i]=v;
  }
  return true;
}
void rangesAt(uint32_t now,int (&ranges)[3],uint32_t* stamps=nullptr){
  portENTER_CRITICAL(&sensorLock);
  for(unsigned i=0;i<3;i++)ranges[i]=tof[i].ready&&tof[i].time&&now-tof[i].time<=FRESH_MS?tof[i].mm:-1;
  if(stamps)for(unsigned i=0;i<3;i++)stamps[i]=ranges[i]>0?tof[i].time:0;
  portEXIT_CRITICAL(&sensorLock);
}
End sensedClearance(Move move,uint32_t now){
  int r[3];rangesAt(now,r);
  // Unknown ranges during rotation are not proof of clearance.
  return goesForward(move)?forwardClearance(r[1],controller.toGo(raw[0],raw[1])):turningClearance(r);
}
void reject(const char* why){Serial.printf("M6V4X,%s\n",why);}
bool number(const char* s,uint32_t& value){
  if(!s||!*s)return false;
  uint64_t n=0;
  for(;*s;s++){if(*s<'0'||*s>'9')return false;n=n*10+unsigned(*s-'0');if(n>UINT32_MAX)return false;}
  value=uint32_t(n);return true;
}
bool moveName(const char* s,Move& move){
  if(!s)return false;
  if(!strcmp(s,"F"))move=Move::Forward;
  else if(!strcmp(s,"C"))move=Move::Cell;
  else if(!strcmp(s,"L"))move=Move::Left;
  else if(!strcmp(s,"R"))move=Move::Right;
  else if(!strcmp(s,"U"))move=Move::Around;
  else if(!strcmp(s,"S"))move=Move::Spin;
  else if(!strcmp(s,"A"))move=Move::Align;
  else return false;
  return true;
}
void startMove(uint32_t id,const Plan& plan,const AlignmentConfig& config,uint32_t now){
  if(!mayStart(ready,session,armed,phase==0,id,lastId,now-armTime,heartAge(now))||!readCounts()){
    armed=false;reject("not-armed-or-ready");return;
  }
  if(plan.move==Move::Align&&!config.valid()){armed=false;reject("alignment-range");return;}
  int ranges[3];rangesAt(now,ranges);
  const End obstacle=plan.move==Move::Align?alignmentClearance(ranges,config):startClearance(plan.move,ranges);
  if(obstacle!=End::Running){armed=false;reject(name(obstacle));return;}
  // Consume arm before any enable. Capture real counts at the start.
  armed=false;runId=id;lastId=id;runPlan=plan;runAlignment=config;
  runZero[0]=raw[0];runZero[1]=raw[1];
  carry.apply(runPlan,raw[0],raw[1]);
  if(plan.move==Move::Align)alignment.begin(plan,config,raw[0],raw[1],now);
  else controller.begin(runPlan,raw[0],raw[1],now);
  lastStep=now;phase=1;
  portENTER_CRITICAL(&motorLock);
  terminal=End::Running;controlTime=started=now;motionLimit=plan.timeout;active=true;
  portEXIT_CRITICAL(&motorLock);
  Serial.printf("M6V4A,START,%lu\n",(unsigned long)id);
}
void command(){
  char* save=nullptr;
  const char* op=strtok_r(input," ",&save);
  if(!op)return;
  // STOP is always safe, even without a valid token.
  if(!strcmp(op,"M6V4STOP")||!strcmp(op,"M6V3STOP")||!strcmp(op,"M6V2STOP")||!strcmp(op,"M6STOP")){
    disableDrive(End::Stop);Serial.println("M6V4A,STOP,0");return;
  }
  if(!strcmp(op,"M6V4HELLO")&&!strtok_r(nullptr," ",&save)){
    disableDrive(End::Stop);phase=0;lastId=runId=0;carry.clear();
    token=esp_random();if(!token)token=1;
    session=true;refreshHeart(millis());
    Serial.printf("M6V4H,4,%d,%lu,MOTION\n",ready?1:0,(unsigned long)token);
    return;
  }
  if(!session)return;
  uint32_t received=0;
  if(!number(strtok_r(nullptr," ",&save),received)||received!=token){
    // Wrong session never arms or starts a move. Loss of valid heartbeats stops motion.
    disableDrive(End::Frame);reject("session");return;
  }
  const uint32_t now=millis();
  if(!strcmp(op,"M6V4PING")&&!strtok_r(nullptr," ",&save)){
    // A heartbeat arriving after the watchdog limit cannot rescue an expired run.
    if(heartAge(now)>=HEART_MS){disableDrive(End::Heartbeat);session=false;return;}
    refreshHeart(now);return;
  }
  if(phase!=0){disableDrive(End::Stop);reject("busy");return;}
  if(!strcmp(op,"M6V4ARM")&&!strtok_r(nullptr," ",&save)){
    if(ready&&phase==0&&!armed&&heartAge(now)<HEART_MS&&readCounts()){
      armed=true;armTime=now;Serial.println("M6V4A,ARM,0");
    }else{armed=false;reject("not-ready");}
    return;
  }
  if(!strcmp(op,"M6V4MOVE")){
    uint32_t id=0,track100=0,pwm=0;Move move=Move::Forward;Plan plan;AlignmentConfig cfg;
    bool ok=number(strtok_r(nullptr," ",&save),id)&&id>0&&
        moveName(strtok_r(nullptr," ",&save),move)&&
        number(strtok_r(nullptr," ",&save),track100)&&number(strtok_r(nullptr," ",&save),pwm);
    if(ok&&move==Move::Align){
      uint32_t a[5]{};
      for(unsigned i=0;i<5;i++)if(!number(strtok_r(nullptr," ",&save),a[i])||a[i]>160)ok=false;
      if(ok){cfg.frontOffset=int(a[0]);cfg.frontReference=int(a[1]);cfg.minimumRange=int(a[2]);
        cfg.leftReference=int(a[3]);cfg.rightReference=int(a[4]);ok=cfg.valid();}
    }
    if(ok&&!strtok_r(nullptr," ",&save)&&makePlan(move,track100,pwm,plan)){
      startMove(id,plan,cfg,now);return;
    }
  }
  disableDrive(End::Frame);reject("bad-command");
}
void pollCommands(){
  for(unsigned n=0;n<128&&Serial.available();n++){
    int ch=Serial.read();
    if(ch=='\n'){
      if(!discard&&len){if(input[len-1]=='\r')len--;input[len]=0;command();}
      len=0;discard=false;
    }else if(!discard){
      if(ch<32&&ch!='\r'){discard=true;disableDrive(End::Frame);}
      else if(ch>126||len>=sizeof(input)-1){discard=true;disableDrive(End::Frame);}
      else input[len++]=char(ch);
    }
  }
}
void update(uint32_t now){
  if(armed&&(now-armTime>=ARM_MS||heartAge(now)>=HEART_MS))armed=false;
  if(phase==1){
    // PWM and direction pins are cleared after any timer or command stop.
    if(!isActive()){
      zeroPWM();settleStart=now;phase=2;return;
    }
    if(now-lastStep<STEP_MS)return;
    lastStep=now;
    // Do not renew the loop watchdog if the loop is already late.
    portENTER_CRITICAL(&motorLock);
    if(active){
      const End fault=watchdog(now,heart,controlTime,started,motionLimit);
      if(fault!=End::Running)stopLocked(fault);
      else controlTime=now;
    }
    const bool stillActive=active;
    portEXIT_CRITICAL(&motorLock);
    if(!stillActive){zeroPWM();return;}
    if(!readCounts()){disableDrive(End::Encoder);return;}
    Decision d;
    if(runPlan.move==Move::Align){
      int ranges[3];uint32_t stamps[3]{};rangesAt(now,ranges,stamps);
      d=alignment.update(raw[0],raw[1],ranges,stamps,now);
    }else{
      const End obstacle=sensedClearance(runPlan.move,now);
      if(obstacle!=End::Running){disableDrive(obstacle);return;}
      d=controller.update(raw[0],raw[1],now);
    }
    if(d.end!=End::Running){disableDrive(d.end);return;}
    drive(d);
  }else if(phase==2&&now-settleStart>=SETTLE_MS){
    // Final readings include a passive coast-down interval. They are not an
    // independent heading, distance or wall-contact measurement.
    End reason;portENTER_CRITICAL(&motorLock);reason=terminal;portEXIT_CRITICAL(&motorLock);
    bool ok=readCounts();if(!ok)reason=End::Encoder;
    if(ok){
      int32_t dl=delta(raw[0],runZero[0]),dr=delta(raw[1],runZero[1]);
      // A sample after coast can show additional overshoot.
      if(reason==End::Target&&(std::abs(int64_t(dl)-runPlan.raw[0])>100||
                              std::abs(int64_t(dr)-runPlan.raw[1])>100))reason=End::Overrun;
      if(reason==End::Aligned){
        int ranges[3];rangesAt(now,ranges);
        const End clearance=alignmentClearance(ranges,runAlignment);
        if(clearance!=End::Running)reason=clearance;
        else if(std::abs(ranges[1]-runAlignment.frontReference)>5 ||
                std::abs(alignment.heading(raw[0],raw[1])-alignment.squareHeading)>3)reason=End::AlignRange;
        else if(runAlignment.sides()&&(ranges[0]<=0||ranges[2]<=0||
             std::abs(sideError(ranges[0],ranges[2],runAlignment))>5))reason=End::AlignLateral;
      }
      Serial.printf("M6V4R,%lu,%s,%ld,%ld,1\n",(unsigned long)runId,name(reason),(long)dl,(long)dr);
    }else Serial.printf("M6V4R,%lu,%s,0,0,0\n",(unsigned long)runId,name(reason));
    carry.finish(runPlan,reason,runZero,raw);
    phase=0;
  }
}
void telemetry(uint32_t now){
  if(!session||now-lastPacket<SEND_MS)return;
  lastPacket=now;bool ok=readCounts();
  if(!ok&&isActive())disableDrive(End::Encoder);
  int ranges[3];rangesAt(now,ranges);
  const bool running=isActive();
  char packet[200];
  int size=snprintf(packet,sizeof(packet),"M6V4T,%lu,%ld,%ld,%d,%d,%d,%d,%d,%d,%d,%lu,%d,%d,%d\n",
    (unsigned long)now,(long)raw[0],(long)raw[1],ok?1:0,ranges[0],ranges[1],ranges[2],
    analogRead(BATTERY),running?1:0,armed?1:0,(unsigned long)runId, running?actualPWM[0]:0,
    running?actualPWM[1]:0,int(phase));
  if(size>0&&size<int(sizeof(packet))&&Serial.availableForWrite()>=size)
    Serial.write((const uint8_t*)packet,size);
}
void setup(){
  digitalWrite(STBY,LOW);pinMode(STBY,OUTPUT);
  for(unsigned i=0;i<2;i++){
    digitalWrite(IN1[i],LOW);pinMode(IN1[i],OUTPUT);
    digitalWrite(IN2[i],LOW);pinMode(IN2[i],OUTPUT);
    digitalWrite(PWM[i],LOW);pinMode(PWM[i],OUTPUT);
    pwmReady[i]=ledcAttach(PWM[i],20000,8);
  }
  disableDrive(End::Stop);
  Serial.setTxBufferSize(1024);Serial.begin(115200);
  WiFi.mode(WIFI_OFF);if(btStarted())btStop();
  for(auto &wheel:ENCODER)for(auto pin:wheel)pinMode(pin,INPUT);
  bool l=initCounter(0),r=initCounter(1);encoderReady=l&&r;
  analogReadResolution(12);analogSetPinAttenuation(BATTERY,ADC_11db);
  esp_timer_handle_t timer;
  esp_timer_create_args_t args{};args.callback=safetyTimer;args.name="m6-cutoff";
  bool timerReady=esp_timer_create(&args,&timer)==ESP_OK&&esp_timer_start_periodic(timer,10000)==ESP_OK;
  bool sensorsReady=xTaskCreatePinnedToCore(sensorWorker,"m6-tof",4096,nullptr,1,nullptr,0)==pdPASS;
  ready=pwmReady[0]&&pwmReady[1]&&encoderReady&&timerReady&&sensorsReady;
  Serial.println("M6V4BOOT,4");
}
void loop(){
  pollCommands();
  uint32_t now=millis();
  if(session&&heartAge(now)>=HEART_MS){disableDrive(End::Heartbeat);session=false;}
  update(now);
  telemetry(now);
  delay(1);
}
