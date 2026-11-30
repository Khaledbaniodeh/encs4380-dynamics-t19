# My System motor bench — development preview

Prepared separately from the submitted `v2.0` commit
`67c839f8239ce02605eb7c8662946b8fe626caf5`. No existing P1–P4 or HW1 model,
test, or module page is changed. The original release/tag must remain available.
Three homepage links open the measurement preview; its animation is preserved.

## What works in this implementation

- Static `my-system.html`, Python via Pyodide, Plotly, and browser Web Serial.
- An editable named motor profile; no fixed assumption that all motors have
  140 counts/revolution. Profile storage is local to the browser.
- Counts refer to gearbox output/wheel revolutions, using **A CHANGE**, both
  edges of channel A, not all edges of both A and B.
- Calibration from manually counted complete reference turns, either live USB
  or previously recorded start/end counts. The program cannot identify a
  complete revolution from an unknown pulse train without an independent
  reference. Turn in one direction; back-and-forth motion is counted as travel.
- Live baseline, PWM step, timed stop, count/speed charts, and CSV download.
- Import of old `time_ms,pwm_percent,count_A,rpm` or new three-column captures.
  Legacy RPM is ignored; the active calibration is applied to raw counts/time.
- Mixed serial logs are split at headers, resets and decreasing counters.
  Normally completed clean runs are preferred. Corrupted or partial captures
  are flagged; they are never silently joined into a single experiment.
- A bounded, standard-library Python first-order estimator. A displayed window
  is for smoothing only; the fit uses the original count intervals.
- Estimates/plots can be recalculated after correcting counts/revolution without
  altering original timestamps or counts. Downloadable reports retain units,
  calibration source, fitting window and limitations.

This is **measurement and identification**, not a claim that the full required
My System controller design, generated encoder PID firmware, or hardware bonus
is complete. Review the model and use its K/tau in P1–P3 next. Hardware validation
and an independent experiment remain necessary.

## Actual saved experiment

`data/my-system/bench-2026-11-30.csv` contains the second clean completed capture
from Khaled's supplied mixed serial log: 3,099 timestamp/PWM/count rows, first
timestamp 20 ms, last 61,982 ms, last count 25,075. The earlier interrupted run
and corrupted separator are excluded. The fourth legacy RPM column was removed
because it is recalculated, not treated as independent ground truth.

Its calibration is an **approximate manual 140 A-CHANGE counts per output turn**,
not 140 RPM, not a manufacturer specification and not a verified encoder
datasheet value. Supply during capture was not documented. The example button
is labelled as a recorded run, never a live connection or simulated data.

With that approximate calibration and a 5-second startup window, the candidate
fit is about K=4.2084 RPM/PWM-percentage-point and tau=0.2959 s. These are
conditional estimates. The page warns about manual calibration and a later
speed window differing from the startup plateau by over 10%; do not silently
present the whole minute as an ideal stationary first-order step.

## First use

1. Confirm physical motor/encoder supply and current, shared ground, and L298N
   logic-regulator/jumper configuration with the actual hardware documentation.
   A 6V motor rating is different from the driver's permitted supply range.
2. Upload `firmware/my_system_motor_lab/my_system_motor_lab.ino` once to UNO.
   Wiring for this bench: D9 ENA (ENA jumper removed), D7 IN1, D8 IN2, D2 encoder
   A CHANGE, grounds shared. Encoder power is independent of motor power.
3. Keep the wheel free and secured. Close Arduino IDE Serial Monitor/Plotter.
4. Open the page as a top-level HTTPS/localhost page in a desktop browser with
   Web Serial. Click **Connect Arduino**, explicitly choose the local board.
   A ChatGPT/cloud browser cannot access a USB device attached to a different
   physical computer; the user must connect from their own computer/browser.
5. Live controls stay disabled unless the sketch identifies as MOTOR_LAB_V2.
   Old sketches support CSV import, not this live calibration protocol.
6. Calibrate using a known number of full wheel turns, or enter a verified
   output-shaft count value and its source. Save the profile if wanted.
7. Set the PWM percentage and 1..60 second run. One second of baseline and a
   one-second stopped tail are additional to the selected run time.
8. Start explicitly; inspect the live plot, then the estimate and quality notes.
   Download CSV to retain raw measurements; profile storage does not store logs.

Phone browsers can review recordings and run Python analysis; direct USB is
feature-detected rather than promised on all phones. Physical-phone usability
and actual UNO-to-page integration have **not** been verified in this preview.

## Serial protocol, 115200 baud

Commands are ASCII lines ending in `\n`:

| Command | Action |
| --- | --- |
| `?` | Identify sketch: `# READY MOTOR_LAB_V2` |
| `p100` | Set duty byte 0..255 while idle; acknowledges `# PWM 100` |
| `d60000` | Set motor-on duration 1,000..60,000 ms while idle |
| `c` | Motor command zero; stream raw counts for manual calibration |
| `s` | Baseline, timed PWM step, zero-command tail; no auto-repeat |
| `x` | Disable motor and end capture |
| `h` | Browser heartbeat while capturing |

Rows are `time_ms,pwm_percent,count_A`, where time is the Arduino's elapsed
capture clock and count is cumulative. Comment markers include `# FINISHED`,
`# STOPPED` and `# WATCHDOG`. The browser waits for configuration acknowledgements
before `s`; connecting or importing never sends a start command.

The sketch keeps timing, zero command on startup, stop and the maximum duration
on the MCU. Three seconds without a heartbeat disables output. Hiding the tab
requests stop. This is not a safety-rated power cutoff or current limiter.
After a reset/disconnect, the app retains the partial capture and never resumes
the motor automatically. Changing the selected motor profile requires review
of real wiring/power; a browser profile is not hardware validation.

## Numerical method and units

`RPM = delta_count * 60000 / (CPR_output_A_CHANGE * delta_time_ms)`.
The smoothing selector controls a trailing display window only. It introduces
display delay, so fitting it would bias tau; identification uses raw intervals.

The taught model is `y(t)=y0+K*delta_u*(1-exp(-(t-t0)/tau))`. A count difference
measures average speed over `[ta,tb]`. Its matching model average after t0 is
`y0 + delta_y * [1 - tau*(exp(-ta/tau)-exp(-tb/tau))/(tb-ta)]`.
This is the elementary integral of the same first-order step, not a different
motor model. For each bounded positive tau candidate, amplitude is calculated
by scalar least squares; a grid then interval refinement chooses tau.

PWM input is **0..100 percentage points** throughout identification. Thus K in
RPM per percentage point must be multiplied by 100 if a later model instead
uses duty fraction 0..1. Do not copy the numeric gain across these conventions.
The app does not automatically change submitted P1/P2/P3 defaults or equations.

The first-order estimate needs a rising PWM step and a baseline, enough samples,
positive count calibration and actual motion. Review sample gaps, search bounds,
tau relative to sample interval, residuals, window length, and speed drift.
Noisy quantized points are measurements; smoothing does not create precision.

## Checks

Run from the repository root:

```sh
python -m unittest discover -s tests -p test_my_system.py -v
node --test tests/test_my_system_serial.mjs
g++ -std=c++17 -Itests/arduino_stub -include tests/arduino_stub/Arduino.h tests/test_my_system_firmware.cpp -o /tmp/my-system-firmware-check
/tmp/my-system-firmware-check
```

The C++ host simulation checks the actual sketch's command, stop, baseline,
duration and heartbeat logic against fake Arduino I/O. It is **not** an AVR
compile, electrical test or proof of working USB hardware. Mock transport checks
are similarly distinct from the user's physical browser/board connection.

AI assistance: ChatGPT helped implement and review this preview. The student
must review calibration, units, protocol and estimation before the course demo.

## Verification record — 30 November 2026

- 19 new Python measurement/calibration/identification tests pass.
- 6 Node transport/framing/command tests pass.
- The C++ host simulation passes; Arduino CLI/AVR compilation was unavailable.
- Repository-wide Python discovery: 87 pass, 1 existing failure in
  `test_integration.test_build_changes_has_all_expected_files` (`9 != 10`).
  Its helper and test are unchanged. Do not report the complete suite green.
- Browser: Python loads; actual saved recording plots and fits; changing CPR
  from 140 to 280 halves K while keeping tau fixed; changing the display window
  leaves the fit unchanged; CSV download/reimport retains raw data/calibration;
  entered-reference calibration works; invalid equal counts show a concise
  error without altering the previous calibration.
- Desktop and 390/320/768 px iframe layout checks after charts resize show no
  page-level horizontal overflow. Tables/nav retain their own horizontal scroll.
  These are browser-width checks, not physical-phone tests.
- The page was reviewed on recorded measurements, not a fake live device.
  The actual user's USB permission flow, physical UNO, motor and new firmware
  together remain unverified and must be tested on the user's computer.
- Existing tracked module/model/test files that were available in the review
  checkout match the `67c839f` release tree hashes. `index.html` and README are
  the only edited pre-existing paths; new feature files are separate.
- No push, PR, release update, GitHub Pages deployment, issue/status change or
  hardware command to the user's board was performed during this implementation.

## Integration — 30 November 2026

The user authorized integrating this measurement preview into the live site
after the separate review copy. The homepage links and registry now open
`my-system.html`. The submitted `v2.0` tag/release and all existing module
files remain unchanged. Hardware verification is still pending; publishing
the page does not turn recorded-data checks into physical-board evidence.
