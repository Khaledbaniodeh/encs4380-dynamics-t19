# WALL.E Motor & Encoder Lab

ENCS4380 Dynamics Lab and Micromouse T19 bench instrumentation. The [Dynamics assignment](https://github.com/Khaledbaniodeh/encs4380-dynamics-t19) is the canonical source. The robotics repository carries a locally usable copy under `tools/walle-encoder-lab/`. The Arduino UNO lab uses its original firmware, count convention, and serial protocol.

## M7 4×4 Maze Lab, 30 December 2026

The [M7 page](m7/) replays a run of the robot in 3D and prepares what M7 asks for. It opens from the Control Lab entrance. It only listens: it never sends anything to the robot. Nothing needs to be flashed again, and M4, M5 and M6 are unchanged.

![M7 replay with the moving camera, made-up example run](docs/m7-3d.png)

- **Wall limits.** Record 20 readings of each sensor with a wall and 20 without. The page gives the limit between them, or says that the readings cross.
- **Maze & replay.** Follow the robot live over USB, or open a saved Serial Monitor text. A moving camera, a view that follows WALL.E, and a 2D map show the same run, with sensor distances, motor speeds and a graph over time.
- **Open a maze.** Load a maze text file as in M1. A simple test driver drives it. It is not the team's solver.
- **Explore and race, real maze, wrong readings.** Seconds and moves of each part, the robot's map against the real maze, and every wall reading that was wrong.
- **Report & export.** A printable report, the log, the map as SVG or PNG, and the readings as CSV.
- **Half turns** are drawn to the right, the way the robot makes them, and the sensor light has the real 27° angle and stops at walls and posts.

![M7 2D map of the same moment](docs/m7-2d.png)

The log reading and the checks come from Khaled's [WALL·E T19 Maze Analyzer](https://github.com/Khaledbaniodeh/walle-t19-maze-analyzer), copied with his permission. The analyzer itself is unchanged.

**How real is the motion?** The stops are real for any log of the robot: cell, direction, distance and wall readings. Between two stops the page draws the way itself and says so, unless the robot also sends `HAL live` lines while it drives. The team's robot code does not send them yet. The format is in the [M7 guide](m7/README.md#how-real-is-the-motion).

**Status:** 103 M7 Node tests pass, and the page was checked in a browser with a pretend ESP32, at desktop and phone sizes. It has not been tried with the real robot. The example run and both pictures are made up and are not M7 evidence.

## M6 Turning & Basic Moves Lab, 30 December 2026

The [M6 page](m6/) is available from the Control Lab entrance. The opening illustration focuses on both wheel drives; the page follows the existing M4/M5 navigation, typography and readings-panel layout.

- **Track-width calibration:** calculate the effective track width from ten independently counted physical rotations and signed encoder changes. The synthetic animation is an example only.
- **Basic moves:** model a 180 mm forward move, 90° left/right turns and a 180° turnaround, with a top view and an optional 3D illustration. Compare command track width with simulated effective track width.
- **Acceptance rehearsal:** animate eight right turns, the 2×2 centre-to-centre loop and a dead-end turn. See error history, model paths and the applicable numerical limit. The 182 mm loop pitch follows the project brief and can be adjusted.
- **Physical experiments:** manual measurement plan, draft evaluation, confirmation of a real attempt, recorded evidence references and browser-local history. Synthetic results never populate this log.
- **Reports and export:** latest attempt for each criterion, complete evidence register, printable report, CSV and JSON backup/import. The three criteria reflect the latest saved attempt per test, not the best historical attempt.

**Status:** M6 software is prepared for team review and physical commissioning. It includes read-only v1 and Motion v4 ESP32 sketches; live encoder/ToF telemetry; manual and powered ten-turn measurement; correction for measured angular deviation and ruler-width comparison; a reviewed calibration profile; interactive 2D/3D models; explicitly armed basic moves; measured-reference wall alignment; guided hardware sequences; live graphs, trace JSON reopening and comparison; a manually confirmed physical log; and PDF/CSV/JSON/Markdown reports. The contributor supplied Arduino Verify screenshots for v1, motion v2/v3/v4 and the separate HAL sketch. The M6 browser and host-controller tests pass in preparation; actual robot calibration, commissioning, tuning and independent measurements are pending. No direct rear-wall sensor is installed; review the pre-turn reference method and independently measure re-centering. M4/M5 lab logic, wiring and firmware are unchanged. See [technical guide](m6/README.md), [hardware handoff](m6/HANDOFF.md) and [release review](m6/REVIEW.md).

### M6 fixes, 30 December 2026

**Flash the [Motion v4 sketch](m6/firmware/walle_m6_motion/) again.** The first and third fix below are inside it. The page cannot tell the old v4 sketch from the new one, because the serial protocol is the same. The read-only v1 sketch, the wiring and the M4 and M5 labs are unchanged.

- **Turns beside a wall.** The sketch refused every turn with a wall within 45 mm of any sensor, but a centred WALL.E reads about 39 mm to each side. Turns now look at the two sides only: 30 mm before the turn, 20 mm during it. Forward moves keep 45 mm, except where a wall ahead is expected at the end of the cell.
- **Refused moves.** The page used to disconnect and hide the reason. It now stays connected and names the reading and its limit, and a guided test stays on the same step.
- **Rolling on after a move.** The heading error left by one move is taken off the next. In a simple model with 0.5 mm of rolling per wheel, eight right turns end about 1° off instead of 7°. This has not been measured on the robot.
- **Page.** Simulation and Physical log wait until the page is ready, the checklist fits a phone, an attempt saved by mistake can be removed after a confirmation, and Basic Moves says when a track width is not accepted.

**Before the first turn between walls:** compare the three readings in a dead-end cell with the limits, as described in the [Motion v4 README](m6/firmware/walle_m6_motion/README.md). The limits come from the M5 side readings and the team drawing. The front reading at a cell centre has not been measured.

**Status:** 114 M6 Node tests, the C++ controller tests and the ESP32 compile pass. The page was tested with a pretend board. Nothing has been tried on the real robot yet.

## M5 3D view and fixes, 27 December 2026

The [M5 page](m5/) draws WALL.E in 3D inside its corridor, moved by the readings of the run. The sketches, the wiring and the serial protocols are unchanged, so nothing needs to be flashed again.

![M5 during a simulated run, with the robot in 3D](docs/m5-3d.png)

- **3D or Top view.** Both draw the same readings, live and in a replay. Drag to look from another side, or switch to X-ray. Without a graphics card or an internet connection the page uses the Top view, and a device set to reduced motion starts with it.
- **Start line.** The middle of the robot stands on the line where cell 1 starts, and every distance is measured from that line. 910 mm is five cell pitches, so it ends where cell 5 ends. The centre of cell 5 is at 819 mm. Check with the course staff which point counts before the final attempts.
- **Close-up of the stop.** When a run reaches its target, the camera moves in and shows the distance from the target, wall contact and the gap on each side. **Save picture** keeps it as an image.
- **Compare.** The button beside Replay plays two saved runs together and lists their numbers side by side. The second robot is violet and see-through.
- **Side readings** refresh twice a second, so they can be read. The recorded data keeps every reading.
- **Fixed, lost runs:** after about 30 full runs the browser storage was full. The page still said "Saved", but the run was gone after a reload. Runs now take about a quarter of the space, so about 160 fit. If the storage does fill up, the page says "Not saved" and keeps the run open until there is room. Older saved runs still open.
- **Fixed, two tabs:** a run deleted in one tab no longer comes back from another.
- **Faster opening.** The pages load their code in one step, and M4 and M5 no longer jump while they open. **Connect ESP32** and **Simulation** stay off until the page is ready, so an early click is not lost.

![M5 close-up of the stop, in simulation](docs/m5-stop.png)

| File | Purpose |
| --- | --- |
| `m5/corridor.mjs`, `m5/robot3d.mjs` | Switch between 3D and Top view; the 3D robot driven by readings |
| `m5/stop.mjs`, `m5/versus.mjs` | Close-up and its picture; numbers for comparing two runs |
| `m5/runs.mjs` | Compact storage of saved runs |
| `m5/tests/pages.test.mjs` | Checks that each page lists the code files it loads. After adding or renaming a module, update the `modulepreload` lines between `head:start` and `head:end` |

**Status:** checked in simulation, with a pretend ESP32 on the serial port, at phone and desktop sizes, and with a slowed-down processor. It has not been run with the physical robot or on a real phone yet. Both pictures show simulation, not M5 evidence.

## Entrance update, 27 December 2026

The [entrance](index.html) now shows WALL.E in 3D instead of the maze recording. This part of the update did not touch the M4 and M5 pages, both sketches, the wiring or the serial protocols.

![Control Lab entrance with the 3D robot](docs/control-lab-3d.png)

- **Modes.** Park, Eco, Normal and Sport change the driving speed and the page colour. Eco only drives slower; saving battery power is not built.
- **Body and X-ray.** X-ray shows the motors, the wiring and the signals between the parts. Drag, or use the arrow keys, to look from another side.
- **Opening a lab.** The robot comes apart, the camera goes to the part that lab is about, and the lab page grows out of it: the motor and its encoder for M4, the distance sensor for M5. A click or Enter skips it, Esc cancels it. With reduced motion or paused drawings it is a short fade.
- **Slow devices.** The page measures its own speed and lowers the picture quality if needed. Without a graphics card or an internet connection it shows a still picture, and the links work as before.

![M4 opening: the motor taken apart](docs/open-m4.png)

It is an illustration. The drive and its readings are made up, and nothing is read from or sent to the robot. It is a tidied version of our robot, not an exact copy. File list and settings: [robot/README.md](robot/README.md).

**Status:** checked in Chrome on one laptop, at desktop and phone sizes, and with a slowed-down processor. It has not been tried on a real phone yet.

## M4 update, 26 December 2026

The [M4 page](m4.html) now has the same layout and drawings as M5, and measurements survive a reload. **The M4 sketch changed:** upload it again to use PWM above 180. The M5 sketch, the wiring and the pins are unchanged.

![M4 180 mm test in simulation, with the path the encoders recorded](docs/m4-180mm.png)

- **Experiments follow the milestone.** Each task has its own section, with settings in tabs, a drawing driven by the readings, a result card that says what failed and what to check, and every reading beside it.
- **180 mm test.** The drawing follows both encoders about ten times a second. It shows a swerve on the way, the largest angle, the angle at rest and how far the robot ended beside the line. Before, it always drew a straight path. Wheel slip and a wrong track width do not show, so the ruler still decides the result.
- **PWM up to 255.** Values above 180 show a warning, because WALL.E's motors are used only up to 180. The page blocks values that the connected sketch does not allow. The 180 mm routine stays at 127.
- **Autosave.** Measurements are kept in this browser with IndexedDB. Nothing is uploaded. If the page is open twice, only the first tab saves. Export the files if you need a copy.
- **Saved files.** Open CSV and JSON files exported from this lab, several at once. Their rows carry the file name and cannot be edited. Averages use one set of trials at a time.
- **Replay.** Motor runs, 180 mm runs and paths can be played again from their readings. Replay never sends anything to the robot. 180 mm runs saved before this update have no readings, so only their end angle is shown.
- **Report.** The [M4 report](m4/report.html) is a printable A4 page. It uses robot measurements only and lists what is missing. Simulation appears only in a marked practice copy.
- **Fixed:** duty cycle could pass 100% when the wheel changed speed during a capture. It now uses whole cycles only.

| File | Purpose |
| --- | --- |
| `lab.mjs`, `m4.html`, `lab.css` | M4 page logic, page and styles |
| `m4/views.mjs`, `m4/panel.mjs` | Drawings and plots; readings panel and milestone checklist |
| `m4/data.mjs`, `m4/store.mjs` | Saved files, which rows are shown, the path of a run; autosave |
| `m4/diagnose.mjs`, `m4/replay.mjs` | Result cards; replay |
| `m4/report.html`, `m4/report.mjs` | Printable report |
| `m4/simulation.mjs` | Simulated ESP32 for practice. It does not contain the team's distance routine |

**Status:** tested in simulation, with files the team exported earlier, and with host tests. This version has not been run on the robot yet. After uploading the sketch, check directions, STOP and the motor-power switch with the wheels raised before any floor run.

## Control Lab update, 24 December 2026

The entrance and the M5 page were redesigned in the dark Dynamics Lab theme. M4, both firmware sketches and the serial protocols are unchanged, so nothing needs to be flashed again for this update.

![Control Lab entrance with the maze recording](docs/control-lab.png)

**Entrance** ([index.html](index.html))

- (Replaced by the 3D robot on 27 December.) The maze played a recorded simulation of an Explore, Return and Race run on the team's 8x8 maze. The page only played moves back; it contains no solver.
- Each milestone has a moving drawing you can use. M4: drag the wheel and watch A, B and the ticks. M5: compare an unsteered and a steered run, or press Push. M6: eight right turns, with a dial that shows the 5 degree limit. M7: a 4x4 maze. M6 and M7 open their own labs.
- The **Open WALL.E encoder lab** button on the Dynamics Lab homepage opens this page with the same encoder entrance as the Arduino motor lab. Escape cancels it.
- Pause drawings stops all motion. Devices set to reduced motion start paused.

![M5 during a simulated acceptance run](docs/m5-run.png)

**M5** ([m5/](m5/), [guide](m5/README.md))

- Every reading stays visible beside the experiment: wheels, controller terms, position, distance sensors and system state.
- Settings are grouped in tabs above a live corridor drawing. After a run, a result card says what happened, where, which part to check and what to do.
- Gain Comparison warns when the ticked runs cannot be compared fairly. Saved runs can be replayed or deleted, with one Undo.
- The [M5 report](m5/report.html) is a printable A4 page. It uses robot runs only and lists what is still missing. Simulation runs appear only in a marked practice copy.
- Fixed: acceptance attempts stopped counting towards three in a row after a page reload, unless a new series had been started by hand.

| File | Purpose |
| --- | --- |
| `scenes.mjs`, `maze-runs.mjs`, `home.css` | Entrance drawings, recorded moves, entrance styles |
| `m5/app.mjs`, `m5/model.mjs` | M5 page logic; run data, metrics and acceptance rules |
| `m5/robot.mjs`, `m5/readings.mjs`, `m5/settings.mjs` | Corridor and sensor drawings, readings panel, settings tabs |
| `m5/diagnose.mjs`, `m5/gains.mjs`, `m5/replay.mjs` | Result card, gain comparison, replay |
| `m5/report.html`, `m5/report.mjs`, `m5/report.css` | Printable report |

**Status:** checked with simulated runs on desktop and phone-size screens. It has not been run with the physical robot yet, and both pictures show simulation, not M5 evidence.

## Install and connect

1. Open [walle_encoder_lab.ino](firmware/walle_encoder_lab/walle_encoder_lab.ino) in Arduino IDE 2. Add the [Espressif board index](https://espressif.github.io/arduino-esp32/package_esp32_index.json) in Preferences and install **esp32 by Espressif Systems 3.3.7**. Select **DOIT ESP32 DEVKIT V1**, or the corresponding classic ESP32 board only if the actual board uses that target. Do not choose an S3. Compile and upload with the motor-power switch off.
2. Confirm USB and an external supply cannot backfeed one another on the actual DevKit/regulator wiring. Establish common ground. Use the verified power path on your board. Keep the physical motor-power switch accessible and retain the fuse.
3. Close Arduino Serial Monitor. Open **WALL.E Lab** in recent desktop Chrome or Edge via GitHub Pages or localhost. For local use run `python -m http.server 8765` from the repository root. Open [the assignment copy](http://localhost:8765/walle-encoder-lab/) or [the robotics copy](http://localhost:8765/tools/walle-encoder-lab/), depending on the checkout. Click **Connect ESP32** and select the USB bridge at 115200 baud. Identify **WALL.E protocol v1** before running a test.
4. Start with wheels off the floor and motor VM switched off. Rotate each wheel by hand and check all four A/B lines, x4 directions, both counters, the capture plot and ADC estimate against a multimeter. Treat the encoder sign per wheel as a measured property. Use the manual tests to verify actual forward wiring for both motors before floor tests.
5. For powered tests, verify load, peak voltage, current, stall current and thermal limits with the actual parts. Use a suitable independently current-limited bench source where available. The team's approved robot topology feeds the driver VM from switched 2S LiPo. The 6 V nominal motor rating and full battery voltage of 8.4 V still apply during PWM pulses. Use independent battery/cell monitoring, even when the browser displays a plausible estimate. Use a physical motor-power cutoff for a firmware-independent stop.

### Wiring reference

| Circuit | ESP32 or rail | Notes |
| --- | --- | --- |
| TB6612FNG AIN1 / AIN2 / PWMA | 5 / 25 / 26 | A drives left; GPIO5 is a strapping pin. |
| BIN1 / BIN2 / PWMB | 15 / 27 / 18 | B drives right; GPIO15 is a strapping pin. |
| STBY | 19 | Retain DevKit schematic R501, 10 kΩ pull-down. Confirm LOW through reset before connecting motor VM. |
| Driver VCC / VM / GND | 3.3 V / fused switched motor supply / common GND | Verify breakout supply and motor ratings. |
| AO1 / AO2, BO1 / BO2 | Left and right motor terminals | Verify mechanical forward direction and both actual harnesses. |
| Left encoder A/B | 34 / 35 | Input-only, no internal pulls. |
| Right encoder A/B | 32 / 33 | Configured as plain inputs. |
| Encoder VCC/GND | Verified encoder supply / common GND | Verify encoder variant, harness pinout, rated VCC and output structure on both units. |
| Battery ADC | 36 (VP / ADC1) | 51 kΩ high side, 10 kΩ low side, 100 nF ADC to GND, nominal ratio 6.1. Never connect battery positive directly to VP. |
| MP1584EN | Verified regulated 3.3 V path | Verify the regulator unloaded and loaded, and confirm USB isolation. |
| SDA / SCL | 21 / 22 | ToF and IMU share I²C. Lab firmware leaves these unused. |
| ToF XSHUT L / FL / F / FR / R | 13 / 16 / 14 / 17 / 23 | Three bench-tested sensor positions, provision for five; unused here. |
| Start / reset / LED / buzzer | 39 / EN / 2 / 4 | Start is input-only with external bias. EN is hardware reset. GPIO2 is a strapping pin. Unused in the diagnostic sketch. |

The project name JGA12-N20 6 V 150 RPM describes the motor and nominal output speed. The matching encoder supply, output topology, motor-shaft CPR, gearbox ratio and harness pinout are still unconfirmed. The older DevKit schematic includes proposed conditioning and does not establish those measurements. The lab uses the team's current direct, 3.3 V-compatible signals and excludes the proposed SN74LV6T17. Verify logic voltages before plugging encoder outputs into the ESP32. For confirmed open-drain/open-collector channels, provide suitable external pull-ups to a verified 3.3 V logic rail and check sink current and edge timing. Verify push-pull HIGH levels and onboard pull-ups on the actual modules. GPIO34/35 cannot supply internal pulls. A digital capture cannot verify electrical compatibility.

## Collect M4 evidence

- **Logic analyzer.** Pick a wheel or both. Start a single capture and turn the wheel by hand or explicitly start a powered capture with Motor tests settings. Stop, zoom, pan, or set the display width in milliseconds. Start state and edges use A=bit 0/B=bit 1 per wheel; right occupies bits 2–3. The plot is a step plot. Full periods use rising-edge intervals. HIGH width uses complete pulses. Phase is the average leading-to-lagging rising-edge offset as a fraction of its leading-channel cycle. Reversals, stalls, invalid transitions and overflow can make aggregate phase and duty ambiguous. A leads B gives positive raw x4 counts for steady rotation. Mechanical forward depends on wiring and wheel mounting. CSV import retains the synthetic label when present; imported recordings remain marked as opened from a file.
- **Interrupt vs PCNT.** Reset at rest. Record both wheel counts and compare at several verified PWM values. The M4 plan asks for comparison at full speed. Use the independently verified safe setup and document the highest tested point and its limitation. The sketch accepts up to 255 and reports its limit to the page. The page warns above 180, the highest level used with WALL.E's motors. Both counters use both edges of A and B. GPIO interrupts reject two-bit jumps. PCNT uses two channels per unit with the other input controlling polarity, no software-added glitch filter, and watch points at ±30,000 with the IDF accumulator enabled. Counter reset sets a fresh shared logical epoch. PCNT and IRQ are sampled in one telemetry frame with small retrieval skew. PCNT is the denominator for percentage difference; zero yields an undefined percentage. Saturation/coalesced events above the verified rate remain possible. Earlier UNO x2 unsigned calibration is incompatible.
- **Calibration.** At rest, take a baseline, rotate by the chosen full-turn reference and record. Signed x4 count magnitude divided by revolutions yields CPR; repeat for each wheel. Enter theoretical *wheel* CPR only if verified from the actual encoder and gearbox. Next, push the unpowered robot along a measured 1 m ruler five times. Record each wheel after each push at rest. `ticks/mm = |delta ticks| / reference mm`. Use the actual reference length, repeat flagged trials, and reject questionable ones with reasons. Rejections stay in the export. Statistics use the accepted mean and sample standard deviation, with a 5% deviation review flag when there are at least three values. Apply after five accepted distance trials. Store measured track width between the wheel centerlines. Diameter is recorded as a geometry reference; the measured left/right ticks/mm drive the calculations.
- **Motor characterization.** Start with 120/255, 20 kHz, 8-bit PWM. PWM limits duty, not current. Above 180, check the motor, driver and supply ratings first and keep runs short. Manual runs are bounded pulses. The automatic sweep runs separate bounded pulses for each PWM, waiting for a measured quiet interval between them. The dedicated dead-zone test permits no-motion cutoffs and proceeds from rest at each level. For asymmetrical motors, run the dead-zone test individually for each wheel so a stalled partner cannot truncate the moving wheel's observation. It reports each onset as the first tested duty with at least four net ticks and movement in two telemetry intervals. Verify ambiguous low-speed results on the bench. A no-progress abort is not proof that the motor cannot move at that duty. The last half of each completed level, up to two seconds, supplies the window mean and sample SD. Inspect raw samples for speed drift. RPM is `60 * signed ticks/s / CPR`; linear wheel speed is `signed ticks/s / ticks/mm`. PWM percentage is `100 * byte / 255`. Battery readings use scaled ESP32 ADC millivolts with a nominal 6.1 ratio and are estimates.
- **Odometry.** Verify the sign of both encoders against forward motion. Use measured track width and left/right ticks/mm. From the signed wheel increments, `ds=(dl+dr)/2`, `dtheta=(dr-dl)/track`. The browser integrates a constant-curvature step at the midpoint heading with the arc correction `sin(dtheta/2)/(dtheta/2)`. x/y are mm, heading is unwrapped, velocity is mm/s and angular velocity is rad/s. This is encoder-only relative pose and accumulates slip and calibration errors. Capture/telemetry gaps are excluded from pose updates. The course also requests printing pose over serial; implement that supported output in your own assessed robot firmware. The lab's USB stream carries encoder data to a browser odometry plot.
- **180 mm.** Enter valid ticks/mm and calculate separate integer x4 targets. The stock sketch advertises that its team adapter is unavailable. The team supplies `teamDistanceStep()` with [the documented interface](firmware/walle_encoder_lab/distance_adapter.h), enables its compile flag, and uploads the reviewed diagnostic build. Or record start/end counts with the lab connected as an independent observer of externally controlled movement. Record physical travel with a ruler on the same reference marks. Mark external stops only when observed to be encoder-driven. Signed error is measured minus target. A failed/incomplete trial resets the streak. Five consecutive encoder-stopped 180 mm runs within ±5 mm satisfy the distance criterion. A custom target cannot extend the M4 streak. Synthetic trials do not pass acceptance.
- **Reports.** Download waveform CSV, comparison CSV, revolutions and distance-calibration tables, speed vs PWM PNG and CSV, raw motor telemetry, dead-zone and odometry CSV, acceptance CSV, profile JSON or a consolidated session JSON. The live plots are local. The profile persists in localStorage and measurements in IndexedDB, in this browser only. About 12,000 rows per stream are kept; the oldest rows go first, and the session JSON lists the streams that lost rows.

## Safeguards and limitations

A 4,096-event buffer stores transitions with unsigned microsecond-relative timestamps, then drains compact CSV records with motors off. Capture suppresses the usual 10 Hz count telemetry. Firmware reports buffer drops and the browser checks transfer completeness. A valid digital quadrature capture is not an analog oscilloscope measurement. It cannot determine signal voltage amplitude, overshoot, electrical noise or electrical edge times. ISR latency, timer resolution, coalesced edges and buffer capacity limit the result. The instructor decides whether it is acceptable in place of the requested oscilloscope experiment.

STBY is LOW on boot, STOP, errors, motor timeout and loss of heartbeat. A periodic ESP32 timer task cuts STBY without waiting for serial writes; bounded serial work and their TX-space checks prevent a bulk transfer from occupying the motion path. The browser pings every 200 ms, the MCU cuts power to the driver outputs after 750 ms without a heartbeat, and sustained lack of required wheel progress triggers a 1.2 s cutoff. Timed tests are limited to 8 s. The browser requests STOP when a powered test loses visibility. Software shutdown can fail under hardware or firmware failure. Keep the switch that cuts VM or the supply accessible, with the STBY pull-down and appropriate fuse/protection. With both wheels raised, test the physical switch, Stop, unplugged USB, loss of heartbeat, stale browser session, held stationary wheel under a current-limited setup, and non-resuming reconnect before putting WALL.E on the floor. Wi-Fi and Bluetooth are disabled in the sketch.

### Protocol v1

At 115200 baud, send a newline-terminated ASCII command with a positive request ID. Commands: `HELLO id`, `PING id`, `STOP id`, `RESET id`, `ARM id`, `CAP id mask duration_ms`, `CAPSTOP id`, `RUN id pwmL pwmR duration_ms signL signR`, `DRIVECAP id pwmL pwmR duration_ms signL signR mask capture_ms`, and team-enabled `DIST id ticksL ticksR cruise approach encoderSignL encoderSignR timeout_ms`. Mask 1/2/3 selects left/right/both. Each ARM is consumed at motion start. PING has no reply and cannot activate output. An explicit STOP drops STBY before reporting its acknowledgement.

- `H,id,WALLE,1,ready,distance_adapter,max_pwm`: identity, capability flags and the highest manual PWM. Older sketches omit the last field, and the page then allows up to 180.
- `A,id,COMMAND,applied_left,applied_right`, or `X,id,reason`: acknowledgement or error.
- `T,millis,epoch,irqL,irqR,pcntL,pcntR,invalidL,invalidR,pwmL,pwmR,adc_mV`: one count sample; signed x4 values relative to the most recent baseline.
- `W,id,mask,initial_bits,duration_us`, repeated `E,time_us,state_bits`, and `Z,id,event_count,dropped`: a bounded, ordered waveform transfer.
- `R,id,reason,elapsed_ms,irq_deltaL,irq_deltaR,pcnt_deltaL,pcnt_deltaR`: a terminated motion session. Diagnostics use coast (STBY LOW). Ruler travel includes coast, so measure after the robot comes to rest.

For the team adapter, cruise and approach are inputs in duty bytes. The callback receives signed forward-normalized counts and target counts about every 10 ms. Return bounded per-wheel forward duty and set `complete` with both duties zero only after the team's own encoder-stop condition is met. Implement a quick callback and leave hardware access, shutdown and serial to the wrapper. Review, compile and verify the routine independently. The lab's production-default build leaves the completion algorithm entirely to the team.

## Verification and maintenance

```sh
node --test tests/*.test.mjs m5/tests/*.test.mjs
g++ -std=c++17 -Wall -Wextra -Werror tests/firmware.test.cpp -o /tmp/walle-test
/tmp/walle-test
arduino-cli compile --fqbn esp32:esp32:esp32doit-devkit-v1 firmware/walle_encoder_lab
```

For browser regression, install Playwright in a separate test environment, install its Chromium, and serve the repository. From a directory where Playwright resolves, run `WALLE_TEST_URL=http://localhost:8765/ node walle-encoder-lab/tests/browser.test.cjs`. For the robotics copy, set `WALLE_STANDALONE=1 WALLE_TEST_URL=http://localhost:8765/tools/walle-encoder-lab/` and use its test path. The fixture runs only in tests and always labels its observations synthetic. The browser checks exercise protocol framing and representative UI interactions; neither the browser fixture nor the host PCNT model measures hardware timing.

To synchronize copies, run `python tools/sync-walle-encoder-lab.py PATH_TO_ROBOTICS_CHECKOUT` in the Dynamics repository. Review and commit the generated directory in robotics. The script copies the canonical lab and the current shared My System stylesheet, adjusting stylesheet and navigation URLs for local use. Use `--check` to verify the snapshot.

**AI assistance and course boundaries.** AI assisted with the diagnostic browser UI, numerical tooling, bench sketch, tests, and documentation. The Project Brief allows AI as a tutor/reviewer and reserves solver, controller, driver and HAL implementation for the team. This diagnostic tool stays outside those assessed files. Team members must review and explain the instrumentation and implement the assessed robot motion code themselves. Record the assistance under the course's disclosure process. The official Milestone Plan governs submission evidence and physical acceptance.
