# M6 — Turning & Basic Moves Lab

ENCS4380 · Team T19 · WALL.E

**Website contributor:** Waad Melhem, with ChatGPT assistance. **Scope:** kinematic analysis, manual physical experiment documentation and
dedicated M6 read-only telemetry and one-shot motion firmware. A serial
connection, simulated run or encoder-target result does not demonstrate
physical milestone acceptance.

## Open the lab

From **My System → WALL.E Control Lab → Open M6 Lab**, the existing robot
illustration transitions to the two wheel drives. The M6 page contains eight
sections: Overview & Setup, Track Width Calibration, Basic Moves (simulation),
Live Basic Moves (hardware commissioning), Wall Alignment, Acceptance Rehearsal, Physical
Experiments, and Reports & Export.

For local development, run this from the repository root:

```powershell
python -m http.server 8765
```

Open `http://localhost:8765/walle-encoder-lab/m6/`. The optional 3D view
uses the existing team's robot asset and shared rendering code. The top
view is available without WebGL; drawings are illustrative, not CAD proof.

## Interactive robot views

- Track Width Calibration: play the synthetic ten-spin geometry, or switch
  to **3D / X-ray** using the same WALL.E model as Basic Moves. The separate
  manual capture view illustrates heading from signed cumulative counts and
  nominal 82 mm track; the independent rotation marks remain authoritative.
  Entered final counts do not reconstruct a sampled trajectory.
- Live Basic Moves: while disconnected, **Preview selected move** illustrates
  the currently configured fixed command without opening serial or arming.
  A verified Motion v4 run instead draws a relative pose from successive
  matched active/settling frames and the pre-command encoder baseline.
  Relative odometry uses the command track. Sample gaps, encoder faults,
  discontinuities and disconnection blank the live view. The last sampled
  pose is not replaced with terminal counts; inspect the terminal readings
  separately. Valid ToF rays are schematic, not wall clearance.
- Wall Alignment: adjust synthetic starting heading/gap, play, step, or scrub
  the ideal front-sensor scan (+20°, −20°), normal fit and gap restoration.
  The offset/reference are lesson geometry only; never use them as physical
  settings. Side re-centering, collision and sensor noise are not modeled.
  The live alignment link only selects the existing Motion v4 command;
  there is no automatic arming or movement from the illustration.
- Acceptance Rehearsal: the top view and shared 3D robot use the same
  existing encoder-rounded model sample; the 3D grid has no physical wall
  model. None of these visuals can establish physical milestone acceptance.

The interactive views do not change the ESP32 sketch, serial protocol,
motor safety controls, physical log or HAL. Browser rendering/WebGL and
real-robot behavior need to be checked independently.

## Guided experiment workspace

The Live Basic Moves tab has three internal views:

- **Move & Monitor**: configure the selected movement first, inspect live
  state and the terminal result, or jump to the robot visualization and
  offline preview. The next-action text reflects the existing controller
  state; it is not a safety authorization.
- **Guided Tests**: select one of the three acceptance sequences, inspect the
  planned commands and independent measurement instructions, and begin a
  guide only after the existing commissioning and safety confirmations.
  Begin selects the first step and opens Move & Monitor; no ARM or MOVE is
  sent. Every subsequent step still needs its own confirmation, Arm and
  Execute. Step cards distinguish planned, current, encoder target
  reached, interrupted and unexecuted commands. Selecting a new future plan
  does not assign previous results to it.
- **Telemetry & Graphs**: inspect board samples without leaving the outer
  hardware tab. Arm and Execute are unavailable when their own control
  view is hidden. During an active arm/run the Guided Tests view is locked;
  Move & Monitor and Telemetry remain available. The existing global STOP,
  physical cutoff, tab-leave stop and browser-hide disconnect behavior are
  unchanged.

Acceptance Rehearsal now links directly to the corresponding guided hardware
test and physical observation form. This only selects the experiment; model
parameters, simulated readings and verdicts are never copied. The archived
guide may be exported or recorded independently from Guided Tests after
returning to idle. No new robot commands, physical statuses, firmware or HAL
behavior are introduced by the workspace.

## Telemetry and diagnostics

Open **Live Basic Moves → Telemetry & graphs**. The diagnostics stay inside the
hardware panel so that inspecting them does not leave the supervised movement
tab. They subscribe to the existing validated board events and send no command.

- **Recent live data**: a rolling 15/30/60-second view of verified samples
  (at most 600 samples), in either read-only v1 or Motion v4. The sample rate
  is derived from the median observed board timestamp interval, not a claimed
  firmware setting. Missing samples, encoder faults and counter
  discontinuities break the relevant graph lines. Travel restarts at a
  continuous-segment reference; wheel velocity uses signed logical encoder
  differences divided by the actual board time interval.
- **Last movement trace**: automatically captures the pre-command baseline
  and matched active/settling samples (up to 2000), for each actual Motion v4
  movement. Relative heading uses the commanded track, not independent
  heading measurement. A gap/fault breaks heading continuity; terminal
  counts and result reason remain separate, including interrupted runs.
  The latest captured trace remains available after disconnect until another
  movement or page reload. Save its JSON before another run replaces it.
- **Offline example**: explicitly synthetic 90-degree right-turn teaching
  data, including illustrative time, PWM, ToF and ADC samples. Available only
  disconnected; not a predictive motor or wall-sensor simulation. It cannot
  be exported as verified telemetry or included in physical records.

The chart groups cover wheel travel and velocity; relative heading and signed
PWM; left/front/right ToF ranges and raw battery ADC (not calibrated battery
voltage). The sample cursor lets the operator examine older values without
pausing acquisition. Select *Follow latest sample* to return to the newest.
Recent data are blanked on disconnect or stale samples; a retained trace is
clearly labeled as archived. Read-only v1 has no motor PWM or heading field.

**Export telemetry CSV** exports only verified board samples from the chosen
recent window or captured motion trace, with timestamps, signed raw counts,
validity, calculated quantities and distinct terminal-result rows. Empty
fields represent unknown values. Export the current run before a new one replaces it or before leaving/reloading
the page. **Save last trace JSON** preserves raw board frames, terminal outcome
and motion settings. Reopen up to two Motion v4 files with **Trace A/B**, select
Inspect graphs for either file, and compare terminal estimates and sampling
quality. Different commands, widths, PWM or alignment references are explicitly
flagged. File review reconstructs derived readings from raw data; imported
files are not authenticated live data, cannot send movement, cannot be exported
as verified board CSV and do not alter the physical experiment log.
The capture is session-only until explicitly saved.

## Robot setup and recorded calibration profiles

Overview & Setup has three sections: **Robot checks**, **Calibration profile**
and **Milestone checklist**. The robot image is the team's existing WALL.E
asset. The top-view schematic identifies three wall sensors: a highlighted beam
indicates an available board-reported range, not a calibrated sensor or verified
physical clearance. Missing readings are blank. The schematic is not to scale.

For encoder direction checks, the hardware owner must isolate motor power
independently and observe each wheel. Set a new encoder reference for each
observed forward movement. The expected signed raw change is positive on the
left and negative on the right. These session-only confirmations are cleared if
the connection or idle state is lost; they do not authorize an arm command.

To select a calibration:

1. Calculate width from ten independently counted physical rotations and raw
   signed encoder changes. If the physical calculation is successful, the
   calculator can copy only those measured values into a new unsaved physical-log
   draft, with a confirmation before replacing any existing draft.
2. Review the draft, enter a real evidence reference and confirm the observation
   before saving it. Synthetic examples cannot be copied.
3. In Overview & Setup → Calibration profile, select a completed physical
   calibration record and click Save selection. This stores only the selected
   record ID locally; the width is recomputed from its raw readings.
4. The Motion v4 command uses its fixed M4 encoder scale constants, 19.6422
   and 19.5134 ticks/mm, and supports the existing 60–110 mm track range. Records
   with different scales or an out-of-range width are viewable but not applicable.
5. Review the selected record and explicitly copy its rounded width into the
   Live Basic Moves command field. It is a local field update only, permitted
   while disconnected or verified idle and never during an active/pending guided
   test. The normal arm/execute checks remain required. The command field is
   not persisted on reload, and neither the firmware nor the simulation's
   independent command/effective-track fields are changed by this action.
6. Export profile JSON for review with its source record and compatibility
   metadata. The normal physical-log JSON backup remains the source of saved
   physical observations. Profile selection does not constitute acceptance.

Phase 1 verification: the existing 65 Node tests and five added setup tests
passed. The hardware UI fixture also checks that the field update sends no
motor command and is rejected during a guide. Physical verification and
visual verification was subsequently provided in desktop screenshots; the final archive and angle-correction additions still require visual confirmation.
No firmware or HAL source changes are included in this setup revision.

## ESP32 connection — read-only firmware v1

Use Chrome or Edge on a secure origin (HTTPS or localhost). Select Read-only v1
for the [M6 read-only firmware guide](firmware/walle_m6/README.md).
Do not flash until the team has reviewed the board/pin mapping, confirmed the
physical motor-power cutoff, retained the M5 sketch and successfully compiled
the new sketch.

- Connect ESP32 invokes the browser's real Web Serial port chooser, not an
  HTML imitation. Select the USB bridge belonging to the connected ESP32.
- The page opens at 115200 baud, checks the dedicated v1 M6 READONLY identity,
  then requests and validates live telemetry. M4/M5 sketches are intentionally
  not compatible.
- Overview & Setup displays current raw signed counts, changes from an
  explicitly captured reference, three ToF readings, raw battery ADC and device
  sample time. Missing or stale values remain blank. An encoder error clears
  the reference. No telemetry is copied automatically into the physical log.
- Disconnect closes the session. A board reboot or stale serial stream clears
  the readings and requires reconnection. STOP sends the M6 read-only stop
  request only after the handshake and displays the acknowledgement.
  An unverified board cannot be stopped by this page; use the physical cutoff.
- Simulation and manual evidence still work without a device. Neither writes
  motor commands. The existing report and acceptance criteria remain unchanged.

## Live Basic Moves — motion firmware v4

The [motion firmware](firmware/walle_m6_motion/README.md) and newly integrated
browser client use a separate v4 handshake. Select **Motion · v4** in the
connection toolbar for that sketch (or Read-only · v1 for the original
telemetry-only sketch). The port chooser is real Web Serial, and selecting a
port does not start a move. Both sketches follow the team's M5 pin map, PCNT
conventions, ToF addresses and serial baud rate. Do not upload or power motors
until the hardware owner has reviewed the wiring, limits, cutoff and plan.

The live tab previews signed raw encoder targets for the retained 180 mm
straight move (F), a 182 mm maze-cell move (C), left/right 90-degree turns
and a clockwise 180-degree turnaround. Motion v4 uses a distinct handshake
from v2 and v3; the new page intentionally rejects the earlier motion sketches. Initial track width is
82 mm; use an independently calibrated value, not the synthetic example.
The firmware restricts command track to 60–110 mm and PWM to 35–60, unvalidated
commissioning limits. The browser requires a verified v4 identity, ready board,
fresh valid encoder data, an idle state and explicit safety confirmation.
Arming and execution are separate clicks; arming expires and is consumed by
one move. The guided test panel queues one planned step at a time in the UI only. No guided acceptance sequence starts its next move automatically. The single explicitly armed wall alignment command performs bounded internal trims.

The firmware reports active/armed state, raw counts, ToF, PWM and final
coast-down counts. The browser monitors incoming samples, acknowledgements
and run IDs; disconnect, stale or invalid data, mismatched run, lost
acknowledgement and leaving the hardware tab request STOP. Hiding the browser
tab disconnects the motion session. The firmware timer provides an independent
heartbeat/loop/timeout cutoff. Software STOP is not a physical cutoff or
braking guarantee.

The board can refuse a move before it starts, for example when a wall is too
close. The robot has not moved then, so the page keeps the connection, shows the
reason with the reading and its limit, and a guided sequence keeps its place:
correct the position, confirm and arm again. The limits are listed in the
[Motion v4 README](firmware/walle_m6_motion/README.md).

The heading error left by the wheels rolling on after one move is taken off the
next one, so it does not add up over eight turns or the 2×2 loop. This uses the
encoders only and has not been measured on WALL.E yet.

The final left/right travel, distance and heading are encoder estimates
from the terminal frame, not independently measured physical error.
They never enter the physical evidence log automatically. Powered calibration
and wall alignment are implemented as separate explicitly armed commissioning
routines in Motion v4. Their tolerances and behavior remain physically unverified.

## Powered ten-spin calibration (S)

From Track Width Calibration choose **Open powered ten-spin calibration**,
or choose **Powered ten-spin calibration** under Live Basic Moves. Verify
the motor and decoder polarity, sufficient open space throughout a full
rotation, physical cutoff and independent heading reference with the hardware
owner first. The controller drives both wheels in opposite directions with a
nominal ten-revolution encoder cap based on the entered command track and a
120-second timeout. The cap is deliberately not a physical turn counter.
The operator independently counts the actual rotations and requests STOP
at the tenth full rotation, allowing for settling. If the nominal cap or a
fault stops the robot early, or it overshoots, do not certify the capture.
Use another reviewed run or the manual-spin capture instead.

A valid signed terminal reading from STOP or encoder-target completion can
be copied into the physical track-width calculator only after independently
observing exactly ten full rotations in the same direction, including coast.
The calculator still requires separate confirmation. It derives the effective
track from the two signed M4 encoder changes; it does not reuse a nominal
encoder-based angle as independent evidence. Record the actual experiment
and evidence in Physical Experiments, not the simulation.

## Automatic wall alignment (A)

Select **Automatic wall alignment** in Live Basic Moves. Commission the
ordinary turns and straight movements first. This routine is for a real
nearby planar front wall and small initial misalignment. WALL.E's front,
left and right ToF sensors are used; there is no rear range sensor. Measure
the front sensor's axial offset from the rotation centre, the front range at
the centred square pose, and a minimum safe range covering the real chassis
and stopping/coasting behavior. If lateral centring is needed, also measure
both side readings in the desired pose. Both side references zero explicitly
omits lateral centring. Check the entire swept area and rear translation
clearance independently; the controller cannot detect obstacles behind it.
Do not run the routine against unsuitable geometry or unreviewed references.

The controller stops to collect distinct, fresh samples at each scan pose,
fits a planar wall from a small +20°/−20° angular scan and checks the
centre reading against the fit. It corrects the heading, optionally makes a
small side shift, and adjusts the front distance. Each internal trim is
limited to 45° or 22 mm, and the entire routine times out at 45 seconds.
Poor fit, missing required samples, excessive heading/lateral correction,
out-of-range readings, detected near objects, encoder faults, heartbeat
loss or watchdog faults abort the routine. Final range and encoder checks
are diagnostic, not independent physical measurements or proof of clearance.
The numerical thresholds are design limits for review, not experimentally
validated accuracy. An axial centred front sensor is a geometry assumption
that must be checked on the real robot.

In a dead end, a front wall may be used **before** the 180° turnaround.
After turning, the wall behind is not measurable by this sensor arrangement.
Do not claim rear-wall alignment or automatic dead-end acceptance. Record
the actual before/after heading, centring and wall contact independently.

The lab sketch is separate from the maze solver HAL. The project brief also
requires integration of mm_forward, mm_turn and mm_sense in the separate
micromouse-robotics repository. This update does not implement that HAL.

## Guided hardware tests — operator-supervised sequences

In **Live Basic Moves**, choose an Eight right turns, 2×2 loop (182 mm cell pitch),
or Dead-end turn guide. After the hardware owner has physically commissioned
the single movements and prepared independent measurement references, select
the calibrated track and reviewed PWM and confirm the preparation checklist.

**Begin guided test does not send ARM or MOVE.** It freezes the track/PWM and
prepares the first movement. Each step requires a fresh safety confirmation,
Arm, and Execute. A matching valid terminal encoder-target frame prepares
the next step but cannot arm or execute it. STOP, aborted/expired arms,
faults, connection loss or leaving the hardware panel interrupt the guide;
do not resume from an unknown physical pose. Restart from an independently
established starting reference.

| Guide | Command sequence | Independent physical observation |
| --- | --- | --- |
| Eight right turns | R × 8 | Final heading error relative to start, ≤5° absolute |
| 2×2 loop | C, R × 4 pairs (182 mm per forward leg) | Return distance to start; project criterion ≤20 mm |
| Dead-end turn | U | Actual 180° turnaround, no wall contact; observe re-centring |

**Important:** Motion v4 retains the separation of the existing 180 mm forward test (F)
from a 182 mm cell-to-cell move (C). At the existing M4 scales, C targets
+3575 and -3551 signed raw encoder ticks. The guided 2×2 loop uses C for
each forward leg to match the project brief. Verify the actual maze pitch
and physically commission this firmware before the formal loop test.
Dead-end motion must first be commissioned in open space; an encoder
target is not proof of wall clearance or effective re-centring.

The guide displays session-only terminal encoder diagnostics with signed
count changes, command distance, run IDs, stop reasons, cumulative heading and a constant-
curvature encoder odometry estimate based on the commanded track. These
are not independent physical measurements, do not account for slip or
manual repositioning, and never mark a criterion as met. Export the separate
diagnostic CSV before starting another guide or reloading; incomplete traces
remain identifiable and missing terminal data is not fabricated. The
**Open physical observation form** button selects the relevant experiment
only. Enter actual independent readings, completion and evidence there;
do not copy encoder estimates into independent-error fields.

## Live manual spin capture — measured encoder counts

The calibration tab has a separate live capture panel that works with either
verified M6 firmware, while the drive is idle and the motor supply is
physically isolated. It never sends a motor command.

1. Confirm the encoder scales and the independent motor-power isolation.
   Mark the starting heading and capture the initial two raw counts.
2. Rotate by hand in one direction and mark each independently observed
   full turn. The operator counts rotations; encoder counts do not
   independently certify them.
3. After ten marks, stop at the starting heading, wait for counts to settle
   and explicitly confirm ten complete physical rotations. The effective width
   calculator uses signed accumulated changes, preserving 32-bit counter wrap.
4. Copy final counts and the frozen scales into the existing calculator (the
   physical confirmation remains unchecked), or export a separate timestamped
   CSV of actual sample counts and operator marks.

The capture rejects interrupted or stale packets, a changed connection,
encoder faults, direction inconsistency, an active/armed driver, visibility
loss, and incomplete marks. Capture does not automatically change motor
commands or the physical log. **A hand-rotated track estimate is provisional**:
powered turning slip/coast and independently measured effective track width
must still be evaluated during the team's hardware commissioning. The
synthetic diagram and manual-entry form remain available offline.

## Calibration and motion model

The inherited M4 scales are 19.6422 ticks/mm (left) and 19.5134 ticks/mm
(right). The initial track width is 82 mm, not a completed M6 measurement.
The forward raw encoder signs are +1 for the left and −1 for the right.

For signed raw count changes cL and cR, logical wheel travel is
sL = cL / 19.6422, sR = −cR / 19.5134 (mm), using the actual measured
wheel scales when available. For ten independently verified full rotations:

`effective track width = |sR − sL| / (20π)`

For an independently measured angular deviation ε (degrees) from the nominal
ten-turn experiment, use θ = (3600 + ε) × π / 180 radians and
`b = |sR − sL| / |θ|`. Positive ε is extra turn in the spin direction;
negative ε is short of the target. Blank means verified exact ten turns.
Only independent measurements can justify correction; never derive ε from
the same encoder estimate. Enter a measured geometric ruler width to report
the difference between effective and geometric track. Both optional readings
are preserved in physical calibration records and CSV/JSON reports.
Opposite logical wheel directions are required. Calibration rejects invalid
counts and scales. The synthetic 81.50 mm example is deliberately not evidence.

The differential-drive model uses
`Δθ = (sR − sL) / effective track width` (radians) and
`Δs = (sL + sR) / 2`; the pose is advanced along the corresponding arc.
Positive heading is left; the robot's HAL convention shown in the interface
is +1 right, −1 left, 2 turnaround. Commands use the selected nominal track
width, round wheel distances to encoder counts, and simulate the resulting
motion using the selected effective width.

The Basic Moves panel uses the earlier M4 180 mm test distance.
The 2×2 rehearsal uses a configurable centre-to-centre pitch, default 182 mm
per the project brief: four straight legs and four right turns through the
four cell centres. These are explicitly different conventions.

## Acceptance rehearsal and physical criteria

| Experiment | Physical measurement / criterion |
| --- | --- |
| Ten-spin calibration | Independently count ten rotations; record signed raw wheel count changes and scales. |
| Wall alignment | Record before/after heading and observations about centring; do not invent a pass threshold. |
| Eight right turns | Final heading relative to marked starting heading within ±5°. |
| 2×2 loop | Return distance from marked starting point ≤20 mm, calculated from independently measured offsets. |
| Dead-end turn | Complete a 180° turnaround without wall contact; observe re-centring. |

The model can rehearse heading and path error, but excludes slip, inertia,
motor dynamics, sensor noise and wall contact. A model result within a
limit is not a physical pass. In particular, the dead-end rehearsal cannot
decide wall clearance or re-centring.

Example synthetic checks observed during website development:

| Rehearsal settings | Model result |
| --- | --- |
| Eight turns, command/effective track 82/82 mm | heading error −0.08° |
| Eight turns, 82/80 mm | heading error about −18.08° |
| 2×2 loop, 82/82 mm, 182 mm pitch | return error 0.27 mm |
| 2×2 loop, 82/80 mm, 182 mm pitch | return error about 20.07 mm |
| 180° turnaround, 82/82 mm | heading error 0.02°; contact unknown |

These numbers are software simulation outputs only. They are not measurements
from WALL.E.

## Physical experiment log and evidence

Choose the actual experiment and enter the observed readings, attempt
completion, evidence reference and optional operator, date, configuration
and notes. Review the draft and manually confirm that the attempt was real
before saving. Incomplete or uncertain attempts do not pass. Evidence links
are references only, not uploaded or independently checked by this website.
An attempt saved by mistake can be removed under **View details** after a
confirmation; keep real failed attempts, they belong in the record.

Records are browser-local. Export the physical CSV for raw readings and
the JSON backup for restoration or sharing; import backups through the
Physical Experiments panel. Reports summarize the latest saved attempt
per criterion and retain the full evidence register, including failed
or incomplete attempts. Simulation is excluded. With no records, the
report correctly shows 0 of 3 reported criteria met and Not tested.
Print / Save PDF uses the browser print dialog.

## Implementation and verification

| File | Responsibility |
| --- | --- |
| `index.html`, `style.css`, `dashboard.mjs` | Lab shell, navigation, readings, report and status |
| `calibration.mjs`, `live-calibration.mjs` | Track-width calculator, synthetic demonstration and operator-marked live manual encoder capture |
| `moves.mjs`, `robot3d.mjs` | Differential-drive moves, pose and optional 3D drawing |
| `acceptance.mjs`, `rehearsal-view.mjs` | Test sequences, playback, error charts and paths |
| `transport.mjs`, `motion-transport.mjs`, `hardware.mjs` | Separate v1/v4 Web Serial clients, live readings, one-shot arm/run/STOP and encoder reference |
| `guided-tests.mjs` | Operator-supervised sequence state, terminal encoder diagnostics and separate CSV (no motor or evidence writes) |
| `firmware/walle_m6/` | Dedicated ESP32 sketch, motor drive locked out |
| `firmware/walle_m6_motion/` | Separate motion firmware and pure C++ controller; physical commissioning pending |
| `physical.mjs` | Physical log evaluation, persistence and CSV/JSON handling |
| `tests/*.test.mjs` | Geometry, thresholds, model sampling, evidence handling and page links/preloads |

Run from the repository root:

```powershell
node --test walle-encoder-lab/m6/tests/*.test.mjs
node --test walle-encoder-lab/m5/tests/pages.test.mjs
```

The assembled M6 source passed 114 automated Node.js tests, including
static module preload and entrance link checks. The M6 website was reviewed
on the contributor's laptop using local
simulation and desktop screenshots/recordings. Physical measurements,
physical hardware integration and controller tuning, independent evidence,
actual-phone testing, inspection of the last archive/calibration UI on the contributor’s browser, and final printed output verification remain pending.
The website does not replace the course milestone's firmware and robot
acceptance requirements.

### Verification record — 30 December 2026

The contributor supplied desktop screenshots of all three guided sequence
selections and of the updated 182 mm 2×2 guide (C, R repeated four times),
with Motion v3 required and hardware controls locked while disconnected.
The Motion v3 Arduino IDE 2.3.11 screenshot shows `M6V3BOOT,3`, the
DOIT ESP32 DEVKIT V1 board selection and "Done compiling".

| Check | Observed result |
| --- | --- |
| Read-only v1 Arduino Verify | 995,105 bytes flash, 50,796 bytes static RAM (earlier contributor screenshot) |
| Motion v2 Arduino Verify | 1,008,779 bytes flash, 51,192 bytes static RAM (earlier contributor screenshot) |
| Motion v3 Arduino Verify | 1,008,819 / 1,310,720 bytes flash (76%); 51,192 bytes static RAM (15%), 276,488 bytes free |
| Motion v4 Arduino Verify | Team-reported successful compilation (DOIT ESP32 DEVKIT V1; 1,022,919 bytes flash reported in Arduino IDE). Physical commissioning remains pending. |
| Motion v4 with the 30 December fixes, arduino-cli compile (ESP32 core 4.0.0) | 1,023,451 / 1,310,720 bytes flash (78%); 51,576 bytes static RAM (15%) |
| M6 Node.js tests | 114/114 passed in preparation environment, including mocked serial and UI tests |
| M4/M5 page regression tests (reconstructed with GitHub main and existing M6 entrance patch) | 7/7 passed |
| C++ controller and alignment ideal-geometry host assertions | Passed in preparation environment |
| Separate micromouse-robotics HAL | Host assertions passed; contributor Arduino Verify screenshot reported 988,531 flash bytes and 54,928 static RAM bytes. Physical configuration and commissioning remain pending. |
| GitHub Actions ESP32 core 3.3.7 compile | Pending; the workflow is provided |
| Real ESP32 connection and powered motion | Not tested on WALL.E |
| Independent physical acceptance | Not tested; no physical pass claimed |

Compile success and mock transport tests do not demonstrate real hardware
operation. No upload to the physical robot is claimed.

### Team handoff and remaining work

1. Keep the functioning M5 sketch and configuration. The hardware owner
   reviews the M6 pin map, driver polarity, PCNT counts, ToF readings,
   firmware protocol, limits and independent motor-power cutoff before
   any powered test. The v1 read-only sketch is available for initial
   USB/telemetry checks with motor power isolated.
2. Review the v4 sketch and repeat compilation using the team's toolchain;
   confirm the real USB handshake and encoder direction with the owner.
   Perform physical safety commissioning and verify individual moves
   and cutoff behavior before using any guided sequences.
3. Obtain a real track-width calibration from independently observed
   rotations and signed counts, confirm the maze pitch and validate
   powered-turn behavior. Use the powered S routine with an independent
   turn count, or manual-spin capture if appropriate; neither certifies
   accuracy without real measurements.
4. Validate one-cell forward, 90-degree turns and the turnaround on the
   robot, then independently measure the eight-turn, 2×2 and dead-end
   tests. The guided interface schedules only separately confirmed
   one-shot commands. The bounded A wall alignment routine is implemented
   but has not been physically commissioned. Measure the actual before/after
   pose, validate the references and report failed attempts. The separate
   maze-solver HAL integration belongs to the micromouse-robotics checkout;
   verify its revision and behavior independently of this lab.
5. Record actual readings, evidence references and any incomplete or
   failed attempts in Physical Experiments. Export the physical CSV,
   JSON backup, Markdown snapshot and printable report. Do not use simulated readings or
   encoder-target completion as independent evidence.

The source is ready for team review, not certified for unattended robot
operation or a completed physical milestone. The team’s dead-end card asks to
use the wall behind the robot after the turn. There is no rear ToF sensor:
the separate HAL uses the front wall before the turn, encoder turn control, and
available post-turn front/side observations; direct rear-wall verification is
not implemented. Verify re-centering independently and obtain team/instructor
agreement on this method or revise sensing/mechanics before claiming that
specific requirement is satisfied. See [release review](REVIEW.md).


### Reports, exports and handoff

The report checklist shows coverage of five physical experiments and the latest
reported outcome for each. Only the three acceptance criteria count toward the
acceptance indicator; the calibration and alignment are recorded tasks, not
extra acceptance criteria. Optional context warnings do not alter results.
The attempt-history view charts only completed, valid physical measurements;
wall-contact and re-centering observations remain qualitative. An empty log
displays no bars or invented values. Previous successful results do not
override newer failed or incomplete attempts.

Print / Save PDF includes the checklist, latest results and complete evidence
register; the interactive history selector is omitted from print. Markdown is
a standalone report snapshot suitable for saving alongside team evidence.
The physical CSV and mergeable JSON backup preserve the actual records.
No evidence files are uploaded automatically. Read [HANDOFF.md](HANDOFF.md)
for the robot owner’s commissioning and submission checklist.
