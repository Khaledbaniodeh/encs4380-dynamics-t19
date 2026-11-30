// Dynamics Lab: raw motor measurements for My System.
// UNO + encoder A on D2 (CHANGE), ENA D9, IN1 D7, IN2 D8.
// Encoder B can stay on D3; this sketch counts A only, both edges.
// Counts refer to the measured gearbox output-shaft calibration.
// No motor starts at power-up or merely by opening the website.
// PWM is not current limiting. Verify supply/driver/motor compatibility.

const byte PWM_PIN = 9;
const byte IN1_PIN = 7;
const byte IN2_PIN = 8;
const byte ENCODER_A = 2;
const unsigned long SAMPLE_MS = 20;
const unsigned long HEARTBEAT_TIMEOUT_MS = 3000;
const unsigned long BASELINE_MS = 1000;
const unsigned long TAIL_MS = 1000;

enum Mode { IDLE, CALIBRATION, EXPERIMENT };
Mode mode = IDLE;
volatile unsigned long countA = 0;
byte pwmSetting = 100;
byte appliedPwm = 0;
unsigned long durationMs = 60000;
unsigned long startedAt = 0;
unsigned long lastSample = 0;
unsigned long lastHeartbeat = 0;
unsigned long lastEmittedAt = 0;
bool hasEmitted = false;
char commandBuffer[24];
byte commandLength = 0;
bool discardCommand = false;

void encoderEdge() { countA++; }

void setMotor(byte pwm) {
  // Disable before a direction change; every experiment uses one direction.
  analogWrite(PWM_PIN, 0);
  digitalWrite(IN1_PIN, pwm > 0 ? HIGH : LOW);
  digitalWrite(IN2_PIN, LOW);
  appliedPwm = pwm;
  analogWrite(PWM_PIN, pwm);
}

void emitReading(unsigned long now) {
  if (hasEmitted && now == lastEmittedAt) return;
  lastEmittedAt = now;
  hasEmitted = true;
  noInterrupts();
  unsigned long snapshot = countA;
  interrupts();
  Serial.print(now - startedAt);
  Serial.print(',');
  Serial.print(appliedPwm * 100.0 / 255.0, 2);
  Serial.print(',');
  Serial.println(snapshot);
}

void finish(const __FlashStringHelper *message) {
  setMotor(0);
  if (mode != IDLE) emitReading(millis());
  mode = IDLE;
  Serial.println(message);
}

void startCapture(Mode requested) {
  if (mode != IDLE) {
    Serial.println(F("# ERROR busy; send x first"));
    return;
  }
  setMotor(0);
  noInterrupts();
  countA = 0;
  interrupts();
  startedAt = millis();
  lastSample = startedAt;
  lastHeartbeat = startedAt;
  hasEmitted = false;
  mode = requested;
  Serial.println(requested == CALIBRATION
                 ? F("# MODE CALIBRATION") : F("# MODE EXPERIMENT"));
  Serial.println(F("time_ms,pwm_percent,count_A"));
  emitReading(startedAt);
}

void handleCommand() {
  commandBuffer[commandLength] = '\0';
  if (commandLength == 0) return;
  char command = commandBuffer[0];
  if (commandLength == 1) {
    if (command == 'h') lastHeartbeat = millis();
    else if (command == 'x') finish(F("# STOPPED"));
    else if (command == 's') startCapture(EXPERIMENT);
    else if (command == 'c') startCapture(CALIBRATION);
    else if (command == '?') Serial.println(F("# READY MOTOR_LAB_V2"));
    else Serial.println(F("# ERROR unknown command"));
    return;
  }
  if (mode != IDLE || (command != 'p' && command != 'd')) {
    Serial.println(F("# ERROR configure only while idle"));
    return;
  }
  unsigned long value = 0;
  for (byte i = 1; i < commandLength; i++) {
    if (commandBuffer[i] < '0' || commandBuffer[i] > '9' || value > 60000UL) {
      Serial.println(F("# ERROR invalid number"));
      return;
    }
    value = value * 10 + commandBuffer[i] - '0';
  }
  if (command == 'p' && value <= 255) {
    pwmSetting = value;
    Serial.print(F("# PWM ")); Serial.println(pwmSetting);
  } else if (command == 'd' && value >= 1000 && value <= 60000) {
    durationMs = value;
    Serial.print(F("# DURATION ")); Serial.println(durationMs);
  } else Serial.println(F("# ERROR value out of range"));
}

void setup() {
  pinMode(PWM_PIN, OUTPUT);
  pinMode(IN1_PIN, OUTPUT);
  pinMode(IN2_PIN, OUTPUT);
  setMotor(0);
  pinMode(ENCODER_A, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(ENCODER_A), encoderEdge, CHANGE);
  Serial.begin(115200);
  Serial.println(F("# READY MOTOR_LAB_V2"));
}

void loop() {
  while (Serial.available() > 0) {
    char ch = Serial.read();
    if (ch == '\n' || ch == '\r') {
      if (!discardCommand) handleCommand();
      discardCommand = false;
      commandLength = 0;
    } else if (discardCommand) {
      // Ignore the rest of an overlong command, not just its first fragment.
    } else if (commandLength < sizeof(commandBuffer) - 1) {
      commandBuffer[commandLength++] = ch;
    } else {
      commandLength = 0;
      discardCommand = true;
      finish(F("# ERROR command too long"));
    }
  }
  if (mode == IDLE) return;
  unsigned long now = millis();
  if (now - lastHeartbeat > HEARTBEAT_TIMEOUT_MS) {
    finish(F("# WATCHDOG heartbeat lost; motor disabled"));
    return;
  }
  unsigned long elapsed = now - startedAt;
  byte desired = mode == EXPERIMENT && elapsed >= BASELINE_MS
                 && elapsed < BASELINE_MS + durationMs ? pwmSetting : 0;
  if (desired != appliedPwm) setMotor(desired);
  if (now - lastSample >= SAMPLE_MS) {
    emitReading(now);
    lastSample = now;
  }
  if (mode == EXPERIMENT && elapsed >= BASELINE_MS + durationMs + TAIL_MS)
    finish(F("# FINISHED"));
  else if (mode == CALIBRATION && elapsed >= 300000UL)
    finish(F("# STOPPED calibration timeout"));
}
