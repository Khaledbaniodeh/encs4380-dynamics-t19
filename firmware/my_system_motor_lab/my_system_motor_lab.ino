// Dynamics Lab Motor Lab V3. UNO: PWM D9, IN1 D7, IN2 D8, encoder A D2 CHANGE.
// One direction only. CPR refers to the gearbox output/wheel, not motor rotor.
// No output on boot/connect. PWM is not current limiting.
#include <stdlib.h>
#include <math.h>
const byte PWM_PIN = 9, IN1_PIN = 7, IN2_PIN = 8, ENCODER_A = 2;
const unsigned long SAMPLE_MS = 20, CONTROL_MS = 100;
const unsigned long HEARTBEAT_TIMEOUT_MS = 3000, BASELINE_MS = 1000, TAIL_MS = 1000;
enum Mode { IDLE, CALIBRATION, EXPERIMENT, MANUAL, SPEED };
Mode mode = IDLE;
volatile unsigned long countA = 0;
byte pwmSetting = 65, appliedPwm = 0, pwmLimit = 127;
unsigned long durationMs = 30000, startedAt = 0, lastSample = 0;
unsigned long lastHeartbeat = 0, lastEmittedAt = 0, lastControl = 0;
unsigned long previousControlCount = 0, motionCount = 0, lastMotion = 0;
bool hasEmitted = false;
float countsPerRev = 0, targetRpm = 100, measuredRpm = 0;
// Gains use raw 0..255 duty per RPM, not percentage points.
float kp = 0.5f, ki = 1.0f, integral = 0;
char commandBuffer[32];
byte commandLength = 0;
bool discardCommand = false;
void encoderEdge() { countA++; }
unsigned long snapshotCount() {
  noInterrupts(); unsigned long value = countA; interrupts(); return value;
}
void setMotor(byte pwm) {
  analogWrite(PWM_PIN, 0);
  digitalWrite(IN1_PIN, pwm > 0 ? HIGH : LOW);
  digitalWrite(IN2_PIN, LOW);
  appliedPwm = pwm; analogWrite(PWM_PIN, pwm);
}
void emitReading(unsigned long now) {
  if (hasEmitted && now == lastEmittedAt) return;
  lastEmittedAt = now; hasEmitted = true;
  Serial.print(now - startedAt); Serial.print(',');
  Serial.print(appliedPwm * 100.0 / 255.0, 2); Serial.print(',');
  Serial.println(snapshotCount());
}
void finish(const __FlashStringHelper *message) {
  setMotor(0); integral = 0;
  if (mode != IDLE) emitReading(millis());
  mode = IDLE; Serial.println(message);
}
void startCapture(Mode requested) {
  if (mode != IDLE) { Serial.println(F("# ERROR busy; send x first")); return; }
  if (requested == SPEED && countsPerRev <= 0) {
    Serial.println(F("# ERROR configure counts per revolution first")); return;
  }
  setMotor(0); noInterrupts(); countA = 0; interrupts();
  startedAt = lastSample = lastHeartbeat = lastControl = lastMotion = millis();
  previousControlCount = motionCount = 0; integral = measuredRpm = 0;
  hasEmitted = false; mode = requested;
  if (mode == CALIBRATION) Serial.println(F("# MODE CALIBRATION"));
  else if (mode == EXPERIMENT) Serial.println(F("# MODE EXPERIMENT"));
  else if (mode == MANUAL) Serial.println(F("# MODE MANUAL"));
  else Serial.println(F("# MODE SPEED"));
  Serial.println(F("time_ms,pwm_percent,count_A"));
  emitReading(startedAt);
  if (mode == MANUAL) setMotor(pwmSetting < pwmLimit ? pwmSetting : pwmLimit);
}
void handleCommand() {
  commandBuffer[commandLength] = '\0';
  if (!commandLength) return;
  const char command = commandBuffer[0];
  if (commandLength == 1) {
    if (command == 'h') lastHeartbeat = millis();
    else if (command == 'x') finish(F("# STOPPED"));
    else if (command == 's') startCapture(EXPERIMENT);
    else if (command == 'c') startCapture(CALIBRATION);
    else if (command == 'm') startCapture(MANUAL);
    else if (command == 'a') startCapture(SPEED);
    else if (command == '?') Serial.println(F("# READY MOTOR_LAB_V3"));
    else Serial.println(F("# ERROR unknown command"));
    return;
  }
  const bool liveAllowed = (mode == MANUAL && command == 'p') || (mode == SPEED && command == 'r');
  if (mode != IDLE && !liveAllowed) {
    Serial.println(F("# ERROR configure only while idle")); return;
  }
  // Unsigned plain decimal numbers only; reject signs, exponents and junk.
  bool dot = false;
  for (byte j = 1; j < commandLength; j++) {
    if (commandBuffer[j] == '.' && !dot && j > 1 && j + 1 < commandLength) dot = true;
    else if (commandBuffer[j] < '0' || commandBuffer[j] > '9') {
      Serial.println(F("# ERROR invalid number")); return;
    }
  }
  const double value = atof(commandBuffer + 1);
  if (!isfinite(value)) { Serial.println(F("# ERROR invalid number")); return; }
  if (command == 'p' && !dot && value <= 255 && !(mode == MANUAL && value > pwmLimit)) {
    pwmSetting = byte(value);
    if (mode == MANUAL) setMotor(pwmSetting);
    Serial.print(F("# PWM ")); Serial.println(pwmSetting);
  } else if (command == 'd' && !dot && value >= 1000 && value <= 60000) {
    durationMs = (unsigned long)value; Serial.print(F("# DURATION ")); Serial.println(durationMs);
  } else if (command == 'l' && !dot && value >= 1 && value <= 255) {
    pwmLimit = byte(value); Serial.println(F("# OK l"));
  } else if (command == 'n' && value >= 0.001 && value <= 10000000) {
    countsPerRev = value; Serial.println(F("# OK n"));
  } else if (command == 'r' && value >= 0 && value <= 5000) {
    targetRpm = value;
    if (mode == SPEED && value == 0) { integral = 0; setMotor(0); }
    Serial.println(F("# OK r"));
  } else if (command == 'k' && value >= 0 && value <= 50) {
    kp = value; Serial.println(F("# OK k"));
  } else if (command == 'i' && value >= 0 && value <= 100) {
    ki = value; Serial.println(F("# OK i"));
  } else Serial.println(F("# ERROR value out of range"));
}
void setup() {
  pinMode(PWM_PIN, OUTPUT); pinMode(IN1_PIN, OUTPUT); pinMode(IN2_PIN, OUTPUT); setMotor(0);
  pinMode(ENCODER_A, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(ENCODER_A), encoderEdge, CHANGE);
  Serial.begin(115200); Serial.println(F("# READY MOTOR_LAB_V3"));
}
void loop() {
  while (Serial.available() > 0) {
    const char ch = Serial.read();
    if (ch == '\n' || ch == '\r') {
      if (!discardCommand) handleCommand();
      discardCommand = false; commandLength = 0;
    } else if (discardCommand) { /* Discard entire overlong line. */ }
    else if (commandLength < sizeof(commandBuffer) - 1) commandBuffer[commandLength++] = ch;
    else { commandLength = 0; discardCommand = true; finish(F("# ERROR command too long")); }
  }
  if (mode == IDLE) return;
  const unsigned long now = millis(), elapsed = now - startedAt;
  if (now - lastHeartbeat > HEARTBEAT_TIMEOUT_MS) {
    finish(F("# WATCHDOG heartbeat lost; motor disabled")); return;
  }
  if (mode == EXPERIMENT) {
    const byte desired = elapsed >= BASELINE_MS && elapsed < BASELINE_MS + durationMs ? pwmSetting : 0;
    if (desired != appliedPwm) setMotor(desired);
  }
  if (mode == MANUAL || mode == SPEED) {
    const unsigned long count = snapshotCount();
    if (count != motionCount || appliedPwm == 0) { lastMotion = now; motionCount = count; }
    if (appliedPwm > 0 && now - lastMotion > 2000) {
      finish(F("# STOPPED no encoder motion for 2 seconds")); return;
    }
    if (now - lastControl >= CONTROL_MS) {
      const float dt = (now - lastControl) / 1000.0f;
      measuredRpm = countsPerRev > 0 ? (count - previousControlCount) * 60.0f / (countsPerRev * dt) : 0;
      previousControlCount = count; lastControl = now;
      if (mode == SPEED) {
        if (targetRpm == 0) { integral = 0; setMotor(0); }
        else {
          const float error = targetRpm - measuredRpm;
          const float trial = integral + ki * error * dt;
          const float unsaturated = kp * error + integral;
          // Conditional integration prevents windup at either output limit.
          if ((unsaturated >= 0 && unsaturated <= pwmLimit) ||
              (unsaturated > pwmLimit && error < 0) || (unsaturated < 0 && error > 0)) {
            integral = trial;
            if (integral > pwmLimit) integral = pwmLimit;
            if (integral < -pwmLimit) integral = -pwmLimit;
          }
          float output = kp * error + integral;
          if (output < 0) output = 0;
          if (output > pwmLimit) output = pwmLimit;
          setMotor(byte(output + 0.5f));
        }
      }
      Serial.print(F("# CONTROL ")); Serial.print(now - startedAt); Serial.print(',');
      Serial.print(mode == SPEED ? targetRpm : 0, 3); Serial.print(',');
      Serial.print(measuredRpm, 3); Serial.print(','); Serial.println(appliedPwm);
    }
    if (elapsed >= durationMs) { finish(F("# FINISHED")); return; }
  }
  if (now - lastSample >= SAMPLE_MS) { emitReading(now); lastSample = now; }
  if (mode == EXPERIMENT && elapsed >= BASELINE_MS + durationMs + TAIL_MS) finish(F("# FINISHED"));
  else if (mode == CALIBRATION && elapsed >= 300000UL) finish(F("# STOPPED calibration timeout"));
}
