#include <Arduino.h>
#include <WiFi.h>
#include <esp32-hal-bt.h>
#include <esp_timer.h>
#include <driver/pulse_cnt.h>
#include <soc/gpio_struct.h>
#include <stdarg.h>
#include <string.h>
#include "lab_core.h"
#include "distance_adapter.h"

constexpr uint8_t STBY = 19, ADC_PIN = 36;
constexpr uint8_t IN1[] = {5, 15}, IN2[] = {25, 27}, PWM[] = {26, 18};
constexpr uint8_t ENCODER[][2] = {{34, 35}, {32, 33}};
// WALL.E's own motors are used up to 180. Higher levels are for other motors: check motor, driver and supply ratings first.
constexpr uint8_t MAX_PWM = 255;
constexpr uint8_t MAX_DISTANCE_PWM = 127;
constexpr uint16_t EVENT_LIMIT = 4096;
constexpr int PCNT_LIMIT = 30000;
constexpr uint32_t MAX_RUN_MS = 8000;

struct Counters {
  int32_t irq[2];
  int32_t pcnt[2];
  uint32_t invalid[2];
};
struct Edge {
  uint32_t us;
  uint8_t states;
};
portMUX_TYPE encoderLock = portMUX_INITIALIZER_UNLOCKED;
volatile uint32_t irq[2]{}, invalid[2]{};
volatile uint8_t lastAB[2]{};
Edge edges[EVENT_LIMIT];
volatile uint16_t edgeCount = 0;
volatile uint32_t dropped = 0, captureStart = 0, captureLengthUs = 0;
volatile uint8_t captureMask = 0, captureStates = 0;
uint8_t initial = 0, exportMask = 0;
uint16_t edgeOut = 0;
uint32_t captureId = 0, captureElapsed = 0;
bool exporting = false, headerSent = false, motorCapture = false;
pcnt_unit_handle_t units[2]{};
Counters zero{};
bool ready = false, session = false;
uint32_t generation = 0;

portMUX_TYPE motorLock = portMUX_INITIALIZER_UNLOCKED;
bool running = false, armed = false, distanceMode = false;
uint32_t heartbeat = 0, runStart = 0, runMax = 0, progressed[2]{};
uint8_t applied[2]{}, runDuty[2]{}, approachDuty = 0;
bool demand[2]{};
int32_t lastProgress[2]{}, target[2]{};
int8_t direction[2]{1,1};
Counters runZero{};
const char* ended = nullptr;
uint32_t motionId = 0, lastMotionCheck = 0, endAt = 0;
char line[128];
size_t lineLength = 0;
bool discard = false;

uint8_t IRAM_ATTR readSignals() {
  const uint32_t bits = GPIO.in1.val;  // GPIO32–35 share one input register.
  return ((bits >> 2) & 3) | ((bits & 3) << 2);
}

void IRAM_ATTR onEdge(void* argument) {
  const uint8_t wheel = reinterpret_cast<uintptr_t>(argument);
  portENTER_CRITICAL_ISR(&encoderLock);
  const uint8_t states = readSignals();
  const uint8_t next = (states >> (2 * wheel)) & 3;
  const uint8_t before = lastAB[wheel];
  if (before != next) {
    const int8_t step = quadratureStep(before, next);
    lastAB[wheel] = next;
    if (step == 2) ++invalid[wheel];
    else irq[wheel] += step;
    const uint8_t shift = 2 * wheel;
    const uint8_t recorded = (captureStates >> shift) & 3;
    if ((captureMask & (1 << wheel)) && next != recorded) {
      captureStates = (captureStates & ~(3 << shift)) | (next << shift);
      const uint32_t time = uint32_t(esp_timer_get_time()) - captureStart;
      if (time < captureLengthUs) {
        if (edgeCount < EVENT_LIMIT) {
          edges[edgeCount].us = time;
          edges[edgeCount++].states = captureStates;
        } else ++dropped;
      }
    }
  }
  portEXIT_CRITICAL_ISR(&encoderLock);
}

bool initCounter(unsigned wheel) {
  pcnt_unit_config_t config{};
  config.high_limit = PCNT_LIMIT;
  config.low_limit = -PCNT_LIMIT;
  config.flags.accum_count = true;
  auto& unit = units[wheel];
  if (pcnt_new_unit(&config, &unit) != ESP_OK) return false;
  for (unsigned channel = 0; channel < 2; ++channel) {
    pcnt_chan_config_t pins{};
    pins.edge_gpio_num = ENCODER[wheel][channel];
    pins.level_gpio_num = ENCODER[wheel][1 - channel];
    pcnt_channel_handle_t handle;
    if (pcnt_new_channel(unit, &pins, &handle) != ESP_OK) return false;
    const auto rise = channel ? PCNT_CHANNEL_EDGE_ACTION_DECREASE : PCNT_CHANNEL_EDGE_ACTION_INCREASE;
    const auto fall = channel ? PCNT_CHANNEL_EDGE_ACTION_INCREASE : PCNT_CHANNEL_EDGE_ACTION_DECREASE;
    if (pcnt_channel_set_edge_action(handle, rise, fall) != ESP_OK ||
        pcnt_channel_set_level_action(handle, PCNT_CHANNEL_LEVEL_ACTION_INVERSE,
                                      PCNT_CHANNEL_LEVEL_ACTION_KEEP) != ESP_OK) return false;
  }
  return pcnt_unit_add_watch_point(unit, PCNT_LIMIT) == ESP_OK &&
         pcnt_unit_add_watch_point(unit, -PCNT_LIMIT) == ESP_OK &&
         pcnt_unit_enable(unit) == ESP_OK && pcnt_unit_clear_count(unit) == ESP_OK &&
         pcnt_unit_start(unit) == ESP_OK;
}

Counters readCounters() {
  Counters result{};
  portENTER_CRITICAL(&encoderLock);
  for (unsigned i = 0; i < 2; ++i) {
    result.irq[i] = int32_t(irq[i]);
    result.invalid[i] = invalid[i];
  }
  portEXIT_CRITICAL(&encoderLock);
  for (unsigned i = 0; i < 2; ++i) {
    int hardware = 0;
    if (units[i]) pcnt_unit_get_count(units[i], &hardware);
    result.pcnt[i] = hardware;
  }
  return result;
}
int32_t delta(int32_t current, int32_t baseline) {
  return int32_t(uint32_t(current) - uint32_t(baseline));
}

// The timer callback only drops STBY. It never waits for serial or LEDC.
void disableLocked(const char* reason, uint32_t now) {
  GPIO.out_w1tc = 1UL << STBY;
  if (running) {
    ended = reason;
    endAt = now;
  }
  running = false;
  armed = false;
}
void stop(const char* reason) {
  portENTER_CRITICAL(&motorLock);
  disableLocked(reason, millis());
  portEXIT_CRITICAL(&motorLock);
  if (ready) {
    ledcWrite(PWM[0], 0);
    ledcWrite(PWM[1], 0);
  }
  applied[0] = applied[1] = 0;
}
void safetyTick(void*) {
  const uint32_t now = millis();
  portENTER_CRITICAL(&motorLock);
  if (running) {
    const char* fault = motionFault(now, heartbeat, runStart, runMax, demand[0], demand[1],
                                     progressed[0], progressed[1]);
    if (fault) disableLocked(fault, now);
  } else if (armed && expired(now, heartbeat, 750)) armed = false;
  portEXIT_CRITICAL(&motorLock);
}
bool isRunning() {
  portENTER_CRITICAL(&motorLock);
  const bool active = running;
  portEXIT_CRITICAL(&motorLock);
  return active;
}

// Check for room before the UART write. Capture drains only after drive is off.
bool emit(const char* format, ...) {
  char data[148];
  va_list args;
  va_start(args, format);
  const int size = vsnprintf(data, sizeof(data), format, args);
  va_end(args);
  if (size <= 0 || size >= int(sizeof(data)) || Serial.availableForWrite() < size) return false;
  Serial.write(reinterpret_cast<const uint8_t*>(data), size);
  return true;
}
void finishCapture() {
  portENTER_CRITICAL(&encoderLock);
  if (captureMask) {
    captureElapsed = min(uint32_t(captureLengthUs), uint32_t(esp_timer_get_time()) - captureStart);
    captureMask = 0;
    exporting = true;
  }
  portEXIT_CRITICAL(&encoderLock);
}
void startCapture(uint8_t mask, uint32_t ms, uint32_t id) {
  portENTER_CRITICAL(&encoderLock);
  initial = readSignals();
  captureStates = initial;
  captureStart = uint32_t(esp_timer_get_time());
  captureLengthUs = ms * 1000;
  edgeCount = 0;
  dropped = 0;
  captureMask = mask;
  portEXIT_CRITICAL(&encoderLock);
  captureId = id;
  exportMask = mask;
  edgeOut = 0;
  headerSent = false;
}
void sendCapture() {
  if (!exporting || isRunning()) return;
  if (!headerSent) {
    headerSent = emit("W,%lu,%u,%u,%lu\n", captureId, exportMask, initial, captureElapsed);
    return;
  }
  for (unsigned batch = 0; batch < 12 && edgeOut < edgeCount; ++batch) {
    if (!emit("E,%lu,%u\n", edges[edgeOut].us, edges[edgeOut].states)) return;
    ++edgeOut;
  }
  if (edgeOut == edgeCount && emit("Z,%lu,%u,%lu\n", captureId, edgeCount, dropped)) exporting = false;
}
bool startDrive(uint8_t left, uint8_t right, uint32_t duration, uint32_t id) {
  portENTER_CRITICAL(&motorLock);
  const bool authorized = armed && !running && !ended && !expired(millis(), heartbeat, 750);
  if (authorized) armed = false;
  portEXIT_CRITICAL(&motorLock);
  if (!ready || !authorized) return false;
  for (unsigned i = 0; i < 2; ++i) {
    digitalWrite(IN1[i], direction[i] > 0 || distanceMode);
    digitalWrite(IN2[i], direction[i] < 0 && !distanceMode);
  }
  uint8_t initialLeft = left, initialRight = right;
#if WALLE_TEAM_DISTANCE_ENABLED
  if (distanceMode) {
    const auto step = teamDistanceStep({0, 0, target[0], target[1], left, approachDuty, 0});
    if (step.complete || !step.left || !step.right || step.left > left || step.right > right) return false;
    initialLeft = step.left;
    initialRight = step.right;
  }
#endif
  if (!ledcWrite(PWM[0], initialLeft) || !ledcWrite(PWM[1], initialRight)) {
    stop("pwm-error");
    return false;
  }
  runZero = readCounters();
  lastProgress[0] = lastProgress[1] = 0;
  applied[0] = initialLeft;
  applied[1] = initialRight;
  motionId = id;
  const uint32_t now = millis();
  portENTER_CRITICAL(&motorLock);
  if (expired(now, heartbeat, 750)) {
    portEXIT_CRITICAL(&motorLock);
    stop("stale-arm");
    return false;
  }
  runDuty[0] = left;
  runDuty[1] = right;
  demand[0] = left != 0;
  demand[1] = right != 0;
  runStart = lastMotionCheck = progressed[0] = progressed[1] = now;
  runMax = duration;
  running = true;
  GPIO.out_w1ts = 1UL << STBY;
  portEXIT_CRITICAL(&motorLock);
  return true;
}
void updateMotion() {
  const uint32_t now = millis();
  if (!isRunning() || !expired(now, lastMotionCheck, 10)) return;
  lastMotionCheck = now;
  const Counters counts = readCounters();
  int32_t travel[2];
  for (unsigned i = 0; i < 2; ++i) {
    const int32_t raw = delta(counts.irq[i], runZero.irq[i]);
    travel[i] = distanceMode ? direction[i] * raw : abs(raw);
    if (travel[i] >= lastProgress[i] + 2) {
      lastProgress[i] = travel[i];
      portENTER_CRITICAL(&motorLock);
      progressed[i] = now;
      portEXIT_CRITICAL(&motorLock);
    }
  }
#if WALLE_TEAM_DISTANCE_ENABLED
  if (distanceMode) {
    const DistanceOutput step = teamDistanceStep({travel[0], travel[1], target[0], target[1],
                                                 runDuty[0], approachDuty, now - runStart});
    if (step.complete) {
      stop(step.left == 0 && step.right == 0 && travel[0] > 0 && travel[1] > 0 ? "encoder-stop" : "adapter-error");
    } else if ((!step.left && !step.right) || step.left > runDuty[0] || step.right > runDuty[1] ||
               !ledcWrite(PWM[0], step.left) || !ledcWrite(PWM[1], step.right)) {
      stop("adapter-error");
    } else {
      applied[0] = step.left;
      applied[1] = step.right;
      portENTER_CRITICAL(&motorLock);
      if (!demand[0] && step.left) progressed[0] = now;
      if (!demand[1] && step.right) progressed[1] = now;
      demand[0] = step.left != 0;
      demand[1] = step.right != 0;
      portEXIT_CRITICAL(&motorLock);
    }
  }
#endif
}
void processLine() {
  char* save = nullptr;
  char* name = strtok_r(line, " ", &save);
  if (!name) return;
  if (!strcmp(name, "STOP")) stop("user-stop");
  long id;
  if (!integerToken(strtok_r(nullptr, " ", &save), 1, 2147483647, id)) {
    stop("bad-command");
    finishCapture();
    emit("X,0,bad-id\n");
    return;
  }
  long args[7]{};
  unsigned count = 0;
  for (char* token = strtok_r(nullptr, " ", &save); token; token = strtok_r(nullptr, " ", &save)) {
    if (count == 7 || !integerToken(token, -10000000, 10000000, args[count])) {
      stop("bad-command");
      finishCapture();
      emit("X,%ld,bad-arguments\n", id);
      return;
    }
    ++count;
  }
  auto command = [&](const char* match, unsigned fields) {
    return !strcmp(name, match) && count == fields;
  };
  const bool active = isRunning();
  if (command("HELLO", 0)) {
    stop("new-session");
    finishCapture();
    // Do not replay a capture or results from a previous browser session.
    exporting = false;
    portENTER_CRITICAL(&motorLock);
    ended = nullptr;
    portEXIT_CRITICAL(&motorLock);
    session = emit("H,%ld,WALLE,1,%u,%u,%u\n", id, ready, WALLE_TEAM_DISTANCE_ENABLED, MAX_PWM);
    return;
  }
  if (!session && !command("STOP", 0)) {
    emit("X,%ld,identify-first\n", id);
    return;
  }
  if (command("PING", 0)) {
    portENTER_CRITICAL(&motorLock);
    if (running || armed) heartbeat = millis();
    portEXIT_CRITICAL(&motorLock);
    return;
  }
  if (command("STOP", 0) || command("CAPSTOP", 0)) {
    stop("user-stop");
    finishCapture();
  } else if (command("RESET", 0) && ready && !active && !captureMask && !exporting && !ended) {
    zero = readCounters();  // Shared baseline epoch; physical counters keep running.
    ++generation;
  } else if (command("ARM", 0) && ready && !active && !ended && !captureMask && !exporting) {
    portENTER_CRITICAL(&motorLock);
    heartbeat = millis();
    armed = true;
    portEXIT_CRITICAL(&motorLock);
  } else if (command("CAP", 2) && ready && !active && !captureMask && !exporting &&
             args[0] >= 1 && args[0] <= 3 && args[1] >= 5 && args[1] <= 3000) {
    stop("manual-capture");
    motorCapture = false;
    startCapture(args[0], args[1], id);
  } else if ((command("RUN", 5) || command("DRIVECAP", 7)) && ready &&
             !active && !captureMask && !exporting && args[0] >= 0 && args[0] <= MAX_PWM &&
             args[1] >= 0 && args[1] <= MAX_PWM && (args[0] || args[1]) &&
             args[2] >= 100 && args[2] <= MAX_RUN_MS &&
             abs(args[3]) == 1 && abs(args[4]) == 1 &&
             (count == 5 || (args[5] >= 1 && args[5] <= 3 && args[6] >= 5 && args[6] <= args[2] && args[6] <= 3000))) {
    distanceMode = false;
    direction[0] = args[3];
    direction[1] = args[4];
    if (!startDrive(args[0], args[1], args[2], id)) {
      emit("X,%ld,not-armed\n", id);
      return;
    }
    motorCapture = count == 7;
    if (motorCapture) startCapture(args[5], args[6], id);
    emit("A,%ld,%s,%u,%u\n", id, name, applied[0], applied[1]);
    return;
#if WALLE_TEAM_DISTANCE_ENABLED
  } else if (command("DIST", 7) && ready && !active && !captureMask && !exporting &&
             args[0] > 0 && args[1] > 0 && args[2] > 0 && args[2] <= MAX_DISTANCE_PWM &&
             args[3] > 0 && args[3] <= args[2] && abs(args[4]) == 1 && abs(args[5]) == 1 &&
             args[6] >= 100 && args[6] <= MAX_RUN_MS) {
    distanceMode = true;
    motorCapture = false;
    direction[0] = args[4];
    direction[1] = args[5];
    target[0] = args[0];
    target[1] = args[1];
    approachDuty = args[3];
    if (!startDrive(args[2], args[2], args[6], id)) {
      emit("X,%ld,not-armed\n", id);
      return;
    }
    emit("A,%ld,DIST,%u,%u\n", id, applied[0], applied[1]);
    return;
#endif
  } else {
    stop("bad-command");
    finishCapture();
    emit("X,%ld,state-or-arguments\n", id);
    return;
  }
  emit("A,%ld,%s,0,0\n", id, name);
}

void setup() {
  digitalWrite(STBY, LOW);
  pinMode(STBY, OUTPUT);
  GPIO.out_w1tc = 1UL << STBY;
  WiFi.mode(WIFI_OFF);
  if (btStarted()) btStop();
  Serial.begin(115200);
  analogSetPinAttenuation(ADC_PIN, ADC_11db);
  for (unsigned i = 0; i < 2; ++i) {
    pinMode(IN1[i], OUTPUT);
    pinMode(IN2[i], OUTPUT);
    pinMode(ENCODER[i][0], INPUT);
    pinMode(ENCODER[i][1], INPUT);
  }
  const bool pwmLeft = ledcAttach(PWM[0], 20000, 8);
  const bool pwmRight = ledcAttach(PWM[1], 20000, 8);
  const bool pcntLeft = initCounter(0);
  const bool pcntRight = initCounter(1);
  const uint8_t states = readSignals();
  for (unsigned i = 0; i < 2; ++i) {
    lastAB[i] = (states >> (2 * i)) & 3;
    for (unsigned channel = 0; channel < 2; ++channel) {
      attachInterruptArg(ENCODER[i][channel], onEdge, reinterpret_cast<void*>(i), CHANGE);
    }
  }
  esp_timer_handle_t timer;
  esp_timer_create_args_t timerArgs{};
  timerArgs.callback = safetyTick;
  timerArgs.name = "lab-stop";
  const bool timerReady = esp_timer_create(&timerArgs, &timer) == ESP_OK &&
                          esp_timer_start_periodic(timer, 10000) == ESP_OK;
  ready = pwmLeft && pwmRight && pcntLeft && pcntRight && timerReady;
  stop("boot");
  zero = readCounters();
}

void loop() {
  for (unsigned i = 0; i < 128 && Serial.available(); ++i) {
    const int ch = Serial.read();
    if (ch == '\n') {
      if (!discard && lineLength) {
        line[lineLength] = 0;
        processLine();
      }
      discard = false;
      lineLength = 0;
    } else if (ch != '\r' && !discard) {
      if (ch < 32 || ch > 126 || lineLength >= sizeof(line) - 1) {
        discard = true;
        stop("bad-frame");
        finishCapture();
        emit("X,0,bad-frame\n");
      } else line[lineLength++] = ch;
    }
  }
  updateMotion();
  const uint32_t now = millis();
  if (captureMask && expired(uint32_t(esp_timer_get_time()), captureStart, captureLengthUs)) {
    finishCapture();
    if (motorCapture) stop("capture-done");
  }
  const char* result;
  portENTER_CRITICAL(&motorLock);
  result = ended;
  portEXIT_CRITICAL(&motorLock);
  if (result) {
    stop(result);
    if (motorCapture) finishCapture();
    const auto c = readCounters();
    if (emit("R,%lu,%s,%lu,%ld,%ld,%ld,%ld\n", motionId, result, endAt - runStart,
             long(delta(c.irq[0], runZero.irq[0])), long(delta(c.irq[1], runZero.irq[1])),
             long(delta(c.pcnt[0], runZero.pcnt[0])), long(delta(c.pcnt[1], runZero.pcnt[1])))) {
      portENTER_CRITICAL(&motorLock);
      ended = nullptr;
      portEXIT_CRITICAL(&motorLock);
    }
  }
  sendCapture();
  static uint32_t lastSample = 0;
  if (session && ready && !captureMask && !exporting && expired(now, lastSample, 100)) {
    auto c = readCounters();
    const unsigned mv = analogReadMilliVolts(ADC_PIN);
    if (emit("T,%lu,%lu,%ld,%ld,%ld,%ld,%lu,%lu,%u,%u,%u\n",
             now, generation, long(delta(c.irq[0], zero.irq[0])), long(delta(c.irq[1], zero.irq[1])),
             long(delta(c.pcnt[0], zero.pcnt[0])), long(delta(c.pcnt[1], zero.pcnt[1])),
             c.invalid[0] - zero.invalid[0], c.invalid[1] - zero.invalid[1],
             applied[0], applied[1], mv)) lastSample = now;
  }
  delay(1);
}
