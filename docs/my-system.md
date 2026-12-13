# My System · live motor bench

Updated 13 December 2026. Scope: `my-system.html`, its `my_system*` browser and
Python files, and its UNO firmware/tests. Homepage and all completed HW1/P1–P4
pages/models are preserved. The submitted `v2.0` commit
`67c839f8239ce02605eb7c8662946b8fe626caf5` is not moved or rewritten.

## Choose a workflow

1. Upload the supplied **Motor Lab V3** sketch once to an Arduino UNO.
2. Close Arduino IDE Serial Monitor/Plotter; open My System as a top-level
   HTTPS/localhost page in a desktop browser supporting Web Serial.
3. Connect and explicitly choose the local port. Connection never starts output.
4. Calibrate or load the correct motor's counts per wheel/output revolution.
5. Choose Manual PWM, Hold RPM, or a separate fixed step experiment.
6. Download CSV to retain each capture; browser profile storage does not save logs.

**V2 compatibility:** the new UI recognizes V2 for calibration and fixed step
capture. Manual/Hold RPM stay disabled and explain that V3 is required. Old
three-/four-column recordings still import; legacy logged RPM is ignored.

### Manual PWM

Use raw duty **0–255**, starting default 65, with cap default 127. Start manual
control, change to 127, then Apply PWM. Changing a field/preset alone never
sends a motor command. Values above the cap are rejected; change the cap while
stopped. Duty 127 is 49.8%, not 127 RPM and not guaranteed half maximum speed.
The applied command readout comes from raw device reports, not the text field.

### Hold RPM

Choose a target, duty cap and session duration. Start explicitly, then change
the target and Apply target RPM during the session. The **UNO**, not browser
timing, calculates speed and PI output every 100 ms. The page plots the
acknowledged target alongside count-derived speed and shows target error.

This is one-direction, speed-magnitude control with **PI (Kd=0)**. No position
control, direction inference, unknown-motor identification or automatic
one-revolution calibration is claimed. Low-resolution encoder quantization,
friction and supply/load variation affect tracking. When the duty cap is reached,
the page explains that the requested speed may not be reachable.

The browser does not invent a maximum motor RPM. The 0–5000 target input range
is a software input bound, not a hardware rating or a promise of reachability.

## Automatic motor test — added 14 December 2026

The additional panel uses **existing V3** commands; firmware is unchanged and
no new upload is needed for an already connected V3 board. Calibrate first,
choose 2–8 strictly increasing raw duty levels within the test cap, and set
4–12 whole seconds per level. Defaults are 65, 95, 127 with six seconds each.
The complete planned measurement is approximately 20 seconds; the UNO's hard
session deadline is 22 seconds. Plans above 60 seconds including a two-second
transition allowance are rejected. A 0–255 input range is not an electrical rating.

The browser configures duty zero and the bounded duration with acknowledgements,
then explicitly starts a Manual session. It records a one-second zero baseline,
commands each level, and measures dwell time from the first matching PWM row
reported by the UNO. The next level cannot advance until the command is
acknowledged. After the final level, duty zero is acknowledged and a one-second
zero-command tail is recorded. Completion requires the explicit Stop marker;
an early MCU deadline, user stop, missing acknowledgement, missing encoder
motion, reset or connection loss leaves the test partial. Stop cancels the
scheduler, so delayed acknowledgements cannot launch future levels.

Scheduling runs in the browser; the control/stop/deadline/heartbeat behaviour
remains on the UNO. Tab hiding requests Stop. Nothing starts on field edits,
import or reconnect, and tests never auto-resume. Delayed browser processing
can extend stages, but cannot bypass the MCU deadline. Raw samples retain actual
reported timestamps/PWM, rather than assuming commands took effect exactly on
schedule. Success means acquisition completed, not that the motor met a speed spec.

Python computes each end-window mean as total counts / total elapsed time over
valid same-command intervals within the last two seconds of the actual level.
The previous two-second mean is compared with it: **window agreement** requires
a difference at most max(5 RPM, 5% of the final mean), at least 1.5 seconds of
valid intervals per window, and no interval above 100 ms. Incomplete levels,
insufficient samples and continued drift are labelled separately. This is a
transparent screening rule, not proof of zero speed variation or a calibrated
accuracy certificate. Display smoothing does not affect these mean calculations.

The highest measured mean is drawn only from completed measured levels; it is
not the absolute or manufacturer-rated maximum speed. Lowest tested duty with
motion is not the breakaway threshold: subsequent ascending levels start while
the motor is already moving. No motion/insufficient data never invents an RPM.

Summary CSV and test JSON preserve the plan and review results. The existing
**Download CSV** retains the original raw counts/time with segment and telemetry
metadata for later Import CSV. A summary CSV is a table for comparison, not a
replacement raw capture. Importing a test restores its segment review without
fitting a varying-PWM run as a constant plant step. The motor name, calibration,
source and supply/load notes remain editable through the existing profile.

Verification for this addition: 28 My System Python tests and 17 Node tests pass;
the actual unchanged sketch's host simulation passes. All 97 Python tests were
run: 96 pass, with the same pre-existing integration-helper 9-versus-10 failure.
A desktop browser with preview-only synthetic USB completed all levels, exported
summary/raw/report files, retained a partial stopped test, restored completed
results after viewing the old bench run, and showed the automatic panel at a
375px content viewport without horizontal body overflow. This does not claim a
new real-motor test or physical-phone verification.

## Matching UNO wiring

| UNO | Bench connection |
| --- | --- |
| D9 | L298N ENA; remove ENA jumper |
| D7 / D8 | L298N IN1 / IN2 |
| D2 | Encoder A; CHANGE, both A edges |
| D3 | Encoder B may stay connected, but is not counted |
| GND | Shared encoder/driver/UNO ground |

Verify encoder logic supply, motor supply/current and driver logic-regulator
jumper configuration against the actual hardware. Encoder power and motor power
have different roles. The L298N `+12V` marking labels its motor-supply terminal,
not a requirement to apply 12 V. Do not infer power-wire roles from colors.
USB/UNO logic power does not establish a suitable motor supply.

## Calibration and raw measurements

Counts are **A CHANGE**, both edges of channel A at the gearbox output/wheel
reference, not all quadrature edges. Mark the wheel and manually complete a
known number of revolutions in one direction. The default reference is two
turns; it is editable. The system cannot infer a complete revolution from an
unknown pulse train alone. Back-and-forth motion is counted as travel.

```
CPR = count difference / manually referenced output-shaft turns
RPM = delta_count * 60000 / (CPR * delta_time_ms)
```

Changing CPR recalculates RPM from original counts/time. It does not change
original samples or establish manufacturer-rated speed. Absolute speed and
plant gain inherit reference-turn and encoder errors.

The user's 13 December V2 recording has 601 rows from 0 to 12,000 ms, last count
5542, duty 100% from about 1 to 11 s. Calibration was 277 counts over two manual
turns = **138.5 counts/turn**. Its five-second startup fit yields approximately
K=2.4436 RPM/percentage point, tau=0.5209 s, RMSE=11.63 RPM, R²=0.9475. This is
user hardware measurement evidence; it is not an independent tachometer check
or validation of the new V3 closed-loop controller. The supplied private CSV
and report are not automatically added to the public repository.

`data/my-system/bench-2026-11-30.csv` is an older actual recorded example with
3099 rows and approximate manual **140 counts/turn**, not 140 RPM. Its supply
was undocumented, and its fit warns about later speed drift. It remains clearly
labelled as recorded data, never a live device connection.

## Plant identification and PI starting gains

Use a **fixed open-loop step**: one-second baseline, selected constant PWM,
then one-second command-zero tail. Fit the first-order candidate
`G(s)=K_percent/(tau*s+1)` to raw count intervals. The estimator uses interval
averages of the exponential, bounded tau search and linear least squares for
amplitude; the display smoothing window never changes the fit. Corrupt/mixed
logs are split at resets and partial captures remain labelled.

The gold model belongs only to fixed steps. A Manual/Hold RPM recording is
not fitted as though it were a constant open-loop step. Its CSV metadata
instead retains mode, cap, calibration, gains/settings and timestamped control
telemetry (target, firmware speed and duty). Import preserves this distinction.

Import a My System model report JSON, or identify a fixed step, and choose
**Suggest PI from model**. This fills fields only; it does not start hardware.
The report must use `RPM per PWM percentage point`; a different existing CPR
must be resolved before importing that motor's model. All calculations use the
Python standard library in `python/my_system.py`.

For `C(s)=Kp+Ki/s` and the ideal first-order plant:

```
K_byte = K_percent * 100 / 255
lambda = max(tau, 0.5 seconds)
Kp = tau / (K_byte * lambda)      [duty byte / RPM]
Ki = 1 / (K_byte * lambda)        [duty byte / (RPM*s)]
```

This cancels the ideal plant pole and chooses an ideal closed-loop time
constant lambda. It does not model actuator saturation, friction, additional
sensor poles or transport delay; it is a **starting point**, not automatic
verified tuning. The user's supplied model suggests Kp≈1.0435, Ki≈2.0032.
Defaults Kp=0.5, Ki=1 are explicitly unverified starting gains.

Every 100 ms the UNO computes count-difference RPM, error and
`u=Kp*error+integral`. Conditional integration rejects error accumulation that
pushes an already saturated output further against its limit. The integral
state is also bounded by ±cap. Output is rounded/clamped to `0..cap`; zero
setpoint immediately clears integral and commands zero. Integral resets at
start and stop. A gain or mode change requires stopping first.

## V3 serial protocol · 115200 baud

All commands are newline-terminated. Setup/identification announces
`# READY MOTOR_LAB_V3`. Configuration is acknowledged; the browser sends a start
only after all required settings are acknowledged and not cancelled.

| Command | Effect |
| --- | --- |
| `?` | Identify, no output |
| `h` | Heartbeat |
| `x` | Command zero immediately; `# STOPPED` |
| `c` | Calibration, command zero, raw streaming |
| `s` | Fixed-step baseline/step/tail using configured duration |
| `m` | Manual PWM session, explicit start |
| `a` | PI speed session, explicit start; CPR required |
| `p0`…`p255` | Duty setting; idle or live Manual only; ACK `# PWM value` |
| `d1000`…`d60000` | Idle session duration in ms; ACK `# DURATION value` |
| `l1`…`l255` | Idle cap; ACK `# OK l` |
| `n138.5` | Idle CPR, 0.001…10,000,000; ACK `# OK n` |
| `r100` | Target 0…5000 RPM, idle/live PI; ACK `# OK r` |
| `k0.5`, `i1` | Idle Kp 0…50, Ki 0…100; ACK `# OK k` / `# OK i` |

Raw rows stay `time_ms,pwm_percent,count_A` every approximately 20 ms.
Additional `# CONTROL time_ms,target_rpm,firmware_rpm,pwm_byte` lines arrive
at control intervals and are distinguished from raw samples. They are not
mistaken for a legacy fourth RPM column. Python recalculates displayed RPM
from counts with the active profile.

## Stop and recovery behaviour

- No output on boot, connect, import, mode selection or editing a value.
- Hardware start is an explicit button; requests are serialized with ACKs.
- Stop cancels pending configuration so a late ACK cannot restart output.
- MCU deadline is independent of browser updates (Manual/PI up to 60 seconds;
  fixed steps add baseline/tail; calibration max five minutes).
- Browser sends heartbeat every 500 ms while capturing. UNO disables output
  after more than three seconds without one. Hiding/leaving the page requests
  stop; closing/disconnecting also sends a best-effort stop.
- Manual/PI stop after more than two seconds without encoder edges while output
  is nonzero. This is a loss-of-motion check, not current sensing or proof that
  a wheel is safe. An absent/incorrect encoder cannot be corrected by PI.
- Overlong commands stop output; malformed settings are rejected. Software Stop
  is not a physical power disconnect, and duty limiting is not current limiting.

## Verification and remaining limits

- 21 My System Python tests pass, including PI unit conversion and invalid models.
- Eleven Node protocol/control tests pass, including raw duty limits, command order,
  telemetry validation and no start from configuration alone.
- Host simulation executes the actual `.ino`: fixed steps/calibration, 65→127
  Manual changes, out-of-cap rejection, zero target, deadlines, heartbeat loss,
  missing encoder motion, anti-windup and invalid/live configuration checks.
- The same sketch follows a synthetic first-order plant with quantized counts
  through target changes 100→150→80 RPM. This is not a physical motor test.
- Desktop browser: Python loads; the actual supplied CSV reproduces its model;
  imported report suggests correctly converted gains. A synthetic serial device
  exercises connection-without-start, Manual changes, RPM target changes, Stop,
  raw charts and V2 gating. Preview-only fixtures are excluded from publication.
- A narrow iframe with 375px content viewport shows controls without horizontal
  overflow; this is not a physical-phone USB test.
- Complete Python suite: 90 tests, 89 pass, one pre-existing integration-helper
  failure (`len(changes)` expected 10, actual 9). No unrelated helper/test is
  changed to conceal that failure.
- CI also compiles the real sketch for `arduino:avr:uno`. Compilation does not
  establish electrical correctness or real closed-loop tracking.

V3 must still be uploaded and checked on the user's actual motor, supply and
load. Independent RPM verification, completed assignment design rationale,
chosen specifications, final verified gains and any hardware-comparison bonus
remain separate work. Do not label this change a completed course submission.
