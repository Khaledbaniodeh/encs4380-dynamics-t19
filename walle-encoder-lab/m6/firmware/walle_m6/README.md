# WALL.E M6 read-only firmware — phase 1

This dedicated sketch uses the team's M5 pin map and copies the M5
`pcnt_adapter.h` implementation (unchanged) for quadrature decoding.
It does not change the M4/M5 code and has no motor-drive commands or PWM
attachment. STBY and motor inputs are driven LOW after setup. USB connection,
reset or bootloader activity is not a physical motor-power isolation guarantee.

**Before flashing or connecting:** coordinate with the team's hardware owner,
retain the existing working M5 build, verify the board and wiring against the
table below, physically isolate motor power and leave the independent cutoff
accessible. The ESP32 sketch has not been compiled or exercised with actual
hardware in the current review environment.

| Function | ESP32 pin(s) |
| --- | --- |
| Motor driver STBY | 19 |
| Left IN1 / IN2 / PWM | 5 / 25 / 26 |
| Right IN1 / IN2 / PWM | 15 / 27 / 18 |
| Left encoder A/B | 34 / 35 |
| Right encoder A/B | 32 / 33 |
| I2C SDA/SCL | 21 / 22 |
| ToF XSHUT L/F/R | 23 / 14 / 13 |
| Battery ADC (raw only) | 36 |

These are inherited software definitions, not independently verified wiring.
Assumed board: ESP32 DevKit V1 (DOIT), Arduino-ESP32 3.3.7 and Pololu
VL53L1X 1.3.1, matching the M5 workflow. Install through Arduino IDE Boards
Manager and Library Manager, or compile with:

```bash
arduino-cli compile --fqbn esp32:esp32:esp32doit-devkit-v1 walle-encoder-lab/m6/firmware/walle_m6
```

Only after compilation and hardware-owner review, upload with the motor supply
physically disconnected. Close the serial monitor. Open the M6 page in Chrome
or Edge and click Connect ESP32. Select the actual ESP32 USB bridge (COM number
varies); do not select a Bluetooth peripheral. Test manually turning one wheel
at a time, confirm forward signs (+ left, − right), check the ToF sensors against
a ruler, set and clear the encoder reference, disconnect, and reconnect.
Stop if the readings are unexpected; do not proceed to motor motion.

## Protocol (115200 baud, newline-delimited ASCII)

| Browser request | Firmware response |
| --- | --- |
| `M6HELLO` | `M6H,1,<encoder-init-ok>,READONLY` |
| `M6PING` | Keeps telemetry session active |
| `M6STOP` | `M6A,STOP` after driving motor pins LOW |
| (board startup) | `M6BOOT,1` |
| (every 100 ms during session) | `M6T,ms,rawL,rawR,encoderOK,tofL,tofF,tofR,adc,0` |

Raw counts are signed 32-bit. The board timestamp is unsigned 32-bit milliseconds.
The ToF fields are integer mm or -1 when invalid/stale; battery ADC is 0–4095
and is not a calibrated battery voltage. The last field is always 0 (no motor
drive). The sketch stops streaming after 1.5 seconds without contact and never
enables the motors. Unknown requests are ignored.

Passing browser/software tests only validates the parser, connection logic
with synthetic serial streams, and existing model calculations; it does not
validate ESP32 compilation, timing, sensors, wiring, polarity or physical motion.
