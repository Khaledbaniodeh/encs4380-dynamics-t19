# WALL.E M5 Straight-Line Control Lab

ENCS4380 Team T19 — separate from the working M4 Motor & Encoder Lab. This is a development bench tool, not a competition HAL. No physical M5 results are bundled.

## Firmware and wiring

- M4: upload `../firmware/walle_encoder_lab/walle_encoder_lab.ino`, open `../m4.html`. The M4 page and sketch have their own [guide](../README.md).
- M5: open `firmware/walle_m5/walle_m5.ino` with the accompanying headers in Arduino IDE. Choose ESP32 Dev Module / DOIT ESP32 DEVKIT V1, Arduino-ESP32 **3.3.7** (same core as M4); install Pololu **VL53L1X 1.3.1** via Library Manager. Wire, WiFi, PCNT and esp_timer are provided by the ESP32 core. Close Serial Monitor before opening Web Serial. Use desktop Chrome/Edge and HTTPS or localhost.
- Current source references: M4 firmware from Dynamics main 6b87b1e; robotics M3 Combined Test V2 from main ef37244. Pin assignments below do not conflict. GPIO34/35 are input-only and have no internal pull-ups: verify existing encoder signal levels and external biasing before powered tests. GPIO5/15 are existing motor pins; do not change the established wiring.
- Keep the physical motor supply cutoff accessible. The ESP32 STBY must be held low when reset or disconnected; verify the physical pull-down. PWM is duty, not current limiting. The ADC estimate is not evidence of battery safety; independently verify battery and motor supply/load. Do initial tests with wheels lifted.

| Function | GPIO / address |
|---|---|
| TB6612 L IN1, IN2, PWM | 5, 25, 26 |
| TB6612 R IN1, IN2, PWM | 15, 27, 18 |
| STBY | 19 |
| Left encoder A/B | 34/35 |
| Right encoder A/B | 32/33 |
| Battery ADC | 36, nominal divider 51k/10k (6.1) |
| I2C SDA/SCL | 21/22 |
| Left ToF | XSHUT 23, 0x30 |
| Front ToF | XSHUT 14, 0x32 |
| Right ToF | XSHUT 13, 0x34 |
| Optional IMU | 0x68 presence probe only |

No diagonal sensors. IMU model is not assumed. Radios are disabled; USB heartbeat is a development safety feature. The final autonomous race HAL will need a separate integration.

## Workflow

1. Connect, wait for fresh telemetry, check the firmware identity. Confirm motor cutoff and that the encoders count in the expected direction. Use 500 ms individual motor checks at PWM 40 (wheels lifted). Adjust sign only if a forward mechanical rotation produces negative normalized counts. Verify distance calibration with a ruler; initial defaults are left 19.6422 and right 19.5134 ticks/mm, sign +1/-1, track 82 mm, diameter 43 mm. M4 CPR supplied by team: 2774.0667/2773.8667. M5 does not replace M4 calibration.
2. Place WALL.E centred and aligned inside the actual cardboard corridor. Collect 20 pairs at newly updated valid readings. The left/right averages are independent references (sensor mounting position and offset combined). Check standard deviations and export CSV. Apply the updated configuration.
3. Open Loop: put the middle of the robot on the line where cell 1 starts, and measure every distance from that line. Choose 180 mm first, PWM 55, target-independent stop by average encoder distance. Confirm clear space and cutoff before Start. Save physical forward and lateral drift; heading is optional. Increase to 450 and 910 mm when verified. Equal PWM is intentionally not corrected.
4. P: compare conservative trial Kp values e.g. 0.3, 0.6, 1.0 PWM/mm (not measured optimal); hold PWM, target, surface, battery conditions and calibration comparable. Stop if oscillatory. PI: start with selected P and low Ki e.g. 0.05, 0.1, 0.2 PWM/(mm·s). Keep integral limit and maximum correction conservative. Gains are changes between runs, not during them. Compare physical drift, RMS mismatch, oscillation crossings, and stopping error. Choose and write the reason, not simply the lowest encoder RMS.
5. Wall Centering: use calibrated references and thresholds. Watch the side readings and remove a wall section in the safe test area. If either reading is invalid/stale/outside threshold, wall correction is disabled, integral wall bias removed, and encoder balancing remains. Return of both walls ramps the target mismatch. Front obstacle protection is only triggered by fresh valid close readings; invalid/no-target front readings do NOT prove clearance.
6. Speed Profile: choose acceleration/deceleration distances and cruise PWM. Verify stopping position physically; controller stops motor drive at target minus optional compensation. Coast is not actively braked, so adjust compensation based on measured runs. Short runs may have no cruise plateau. A PWM profile is not a measured velocity target.
7. Final Acceptance: start with the middle of the robot on the line where cell 1 starts (corridor 168 mm, cell pitch 182 mm per Project Brief). The nominal 910 mm is five pitches and ends where cell 5 ends; the centre of cell 5 is at 819 mm. Check with the course staff which point counts, and set the target to match. Require three actual hardware attempts that complete normally within ±10 mm of the measured target, no wall contact and confirmed centre. Failed/aborted/simulated attempts do not count; save all failed attempts. Changing target/tolerance starts a separate series. Record videos independently.

## Drawing, comparison and saved runs

- **3D and Top view** draw the same readings, live and in a replay, and never send anything to the robot. Forward position and heading come from the encoders. Sideways position comes from the side sensors when they see the walls, and from the encoders otherwise; the line under the drawing says which. Slip does not show, so the ruler still decides.
- **Close-up of the stop.** The limits shown are the ones used for acceptance, but the distances there come from the robot's own sensors. Record the ruler values in the form below it.
- **Compare** plays two saved runs together and lists their numbers side by side. It names settings that differ, because such runs cannot be compared fairly.
- **Saved runs** stay in this browser, in localStorage. About 160 full-length runs fit. If the storage is full the page says "Not saved" and keeps the run open: export the archive, delete runs you do not need, then save again.
- **Keep the tab in front during a run.** Browsers slow down hidden tabs, the heartbeat then arrives too late, and the ESP32 cuts the motors after 750 ms. This is intended.

## Controller equations and sign

PCNT initialization matches M4's signed x4 convention; calibrated distances are raw count changes times wheel sign divided by that wheel's ticks/mm. Right minus left distance is positive when the right wheel advances farther; positive correction raises left PWM and lowers right PWM. Heading is positive toward the left, estimated in radians from differential travel divided by track width. Pose integrates forward and lateral motion using midpoint heading; heading error and lateral displacement are different.

`control.h` contains pure, host-testable logic. `Pose::update` integrates deltas and wheel speed. `Controller::step` calculates P = Kp × error, I = Ki × integral(error × dt) and conditional integration (freeze if integration pushes saturation farther); I limit is in mm·s. The steering limit respects both PWM headroom and separate minimum operating PWM. In open loop, corrections are exactly zero. Wall error is ((right − right reference) − (left − left reference))/2, positive if displaced left. Desired differential travel is negative for positive wall error; PI acts on actual mismatch minus desired mismatch. This avoids fighting the intended heading change. The telemetry P and wall components sum to the effective P. Wall target returns to zero when walls are unavailable. `profile` takes the smaller acceleration and deceleration ramp fraction, so overlapping ramps remain bounded.

Firmware updates on a nominal 20 ms period with actual dt; ToF polling is in a separate FreeRTOS task with non-waiting `read(false)`. Serial telemetry at 100 ms is separate and dropped if TX capacity is insufficient. Device-side timer drops STBY for missing heartbeat (750 ms), run deadline or control loop stall (150 ms); loop also stops on no encoder progress (1200 ms), wrong direction, front obstacle, PWM error, target or manual stop. Physical cutoff is primary. Firmware and physical timing still need verification.

## Protocol and exports

115200 baud, ASCII newline-delimited. M5 uses distinct M5-prefixed commands. M5HELLO checks identity, M5PING keeps heartbeat, M5CFG accepts a full validated configuration in model.mjs field order, M5START and M5MANUAL require a fresh heartbeat and ID, M5STOP disables drive. M5T is telemetry in model.mjs keys order. M5A acknowledges config/start/stop, M5X is a rejection. M5BOOT detects an unexpected reset. The browser never computes physical wheel PWM.

CSV includes raw absolute PCNT counts, wheel distances and velocities (mm, mm/s), elapsed milliseconds, X/Y (mm), heading (radians and derived degrees), raw PWM duty, error (mm), P/I/wall components (PWM), ToF distances in mm (-1 invalid), sensor update counts/age, loop period, battery estimate and stop reason. Source is hardware/simulation/imported-review. Gain metric settling time uses ±2 mm maintained through end for at least 500 ms; missing settling is blank. Physical and estimated measurements are separate. Save trial records locally; export the full JSON archive and each relevant CSV/SVG. No ZIP dependency. Settings are split into tabs: This test shows the values that matter for the open experiment, and the other tabs hold the rest. After every run a result card explains what happened, where, which part to check and what to do. Wall contact is inferred from the side readings or encoders and the measured 110 x 110 mm footprint; there is no bump sensor, so confirm it by eye. Every saved run has a Replay button in Gain Comparison, Final Acceptance and Reports: it plays the recorded readings on the corridor drawing at 0.5x to 4x and never sends anything to the robot. Runs can be deleted with one Undo, except attempts in the current acceptance series. `report.html` builds a printable A4 report from the robot runs saved in the browser. It lists what is missing, never fills in a number, and marks its simulation preview as a practice copy. Graphs include selectable recent time windows and sparse hover tooltips. Simulations are illustrative and never physical evidence.

## Tests and limitations

Host tests: `node --test tests/*.test.mjs`; `g++ -std=c++17 -Wall -Wextra -Werror tests/control.test.cpp -o /tmp/m5-control && /tmp/m5-control`. The M4 regression remains in the parent tests directory. Browser smoke test requires Playwright Chromium and local HTTP serving the Dynamics repository root. CI compiles both Arduino sketches and runs the host tests. Do not treat host tests or simulation as physical validation. Initial gains, offsets, stopping compensation, actual sample timing, regulator/battery and mechanical traction all require real bench checks. AI assisted implementation and review; the team must validate and understand the equations, code and physical measurements.

References: Micromouse Milestone Plan — ENCS4380 (20 Oct 2026), page 6, M5; Micromouse Project Brief — ENCS4380 (20 Oct 2026), page 3, maze dimensions.

### M5 wiring revision — 23 December 2026

Reflash the dedicated M5 sketch before connecting. The XSHUT array remains in logical left/front/right order: GPIO 23/14/13, I²C 0x30/0x32/0x34. All other pins, packet layouts and steering signs are unchanged. Firmware v1 handshake does not distinguish the previous wiring revision. With motors unpowered, block each sensor individually and check that only the corresponding Left, Front or Right display responds. Do not run a wall-centering trial until this is confirmed and a fresh physical centre calibration is saved/applied. Previous side-reference captures are marked obsolete; encoder calibration and historical runs remain intact.

Safety confirmation is in memory only, bound to the live connection and the explicitly selected physical setup (lifted wheels / floor corridor). Normal target completion, lifted test completion, navigation, saving, clearing and idle configuration edits preserve it. Reconnection, reset, STOP, serious faults, stale telemetry, page reload and physical setup changes revoke it. Confirm the checklist again after revocation. The physical motor-power cutoff and firmware heartbeat protection remain mandatory. Simulation is never a physical safety confirmation.

The hardware panel captures 20 independent fresh valid side pairs, reports separate mean and population standard deviation, and requires Save & Apply to synchronize references to the ESP32. Old raw calibration remains exportable. Configuration indicators distinguish draft fields, local storage and acknowledged device values.

### Observing wheel speed after target cutoff

A normal hardware Speed Profile or Final Acceptance target stop now retains the original
controller stop sample and records up to 1.5 s of additional passive encoder observations.
Motor PWM and STBY are cut at exactly the existing target condition; the controller is
not stepped during the observation. The existing M5T packet length and handshake are
unchanged: stopped phase 6 announces capture, 4 marks passive samples, and 5 marks the
last observation (not necessarily zero speed). Saved runs without a passive tail are not
retroactively filled in. Keep the robot untouched until the capture finishes. STOP,
reconfiguration, reconnect or encoder read failure cancels it.

Firmware without these phases needs no reflash. It freezes its own speed and distance at
the cutoff, but its packets still carry the live raw encoder counts. The browser then
records the same 1.5 s and works out each speed as the change in counts divided by the
ticks/mm and by the time since the previous packet, about 100 ms. Each value is therefore
an average over that interval, and the count can be up to about 20 ms older than the
packet time. These samples are marked `speed_source=raw-counts`. Speed is zero only when
the counts did not change.

The browser stores these readings separately as `postStop`, extends motion/PWM graphs
and replay, and includes the raw observations in CSV with `sample_stage=post-stop`.
Controller and acceptance metrics continue using the original `data` samples, and
physical acceptance still requires ruler measurements. A partial capture cannot establish
stopping speed. Do not rerun or overwrite existing evidence solely to change old graphs.
