# M6 motion firmware — v4 (compile and review candidate)

This sketch is separate from phase 1 (`../walle_m6/`), the read-only
firmware. The contributor selected DOIT ESP32 DEVKIT V1 in Arduino IDE
2.3.11, and Verify screenshots showed memory summaries for both sketches:
995105 / 50796 bytes (read-only flash / static RAM) and
1008779 / 51192 bytes (motion flash / static RAM after the PI macro fix).
The earlier error output identified installed ESP32 core 4.0.0. The CI
workflow uses M5's 3.3.7 core; that separate compile remains pending.
On 30 December 2026 the contributor also supplied the Motion v3 Verify
screenshot, with `M6V3BOOT,3` visible in the sketch and Arduino reporting
"Done compiling": 1,008,819 / 1,310,720 bytes flash (76%), and
51,192 / 327,680 bytes static RAM (15%; 276,488 bytes remaining).
Board: DOIT ESP32 DEVKIT V1; Arduino IDE 2.3.11. The toolchain
version was not shown in this latest screenshot (the earlier error showed 4.0.0).
These are compile reports, not hardware tests. **Do not upload or power
motors on the basis of the source, compile reports or host tests alone.**
Motion v4 adds powered calibration and bounded wall alignment. Its Arduino
Verify is pending; the v3 screenshot is historical. The website requires the
new v4 identity for motion and intentionally rejects v2 and v3. The read-only sketch is unchanged.

## Purpose

Generate encoder targets for the existing 180 mm straight move (F),
a separate 182 mm maze-cell move (C), 90° left and right turns, and a
clockwise 180° turnaround. M4 signed scales:
19.6422 left, 19.5134 right ticks/mm; forward sign +1 for left and -1 for
right. At the initial 82 mm track:

| Motion | Left raw target | Right raw target |
|---|---:|---:|
| Forward 180 mm (F) | +3536 | -3512 |
| Maze cell 182 mm (C) | +3575 | -3551 |
| Left 90° | -1265 | -1257 |
| Right 90° | +1265 | +1257 |
| Turnaround 180° | +2530 | +2513 |

For a turn by angle theta (radians, positive left), the desired signed
wheel travels are -theta*b/2 and +theta*b/2. The raw encoder counts are
rounded using the M4 scales and signs. The initial track is not a measured
effective track; a verified calibration result will be necessary.

The controller compares each wheel's progress to its own target, slows
the leading wheel, tapers duty near the endpoint, and stops driving each
wheel at its target. There is no automatic reversal after overshoot.
This is a bounded commissioning controller; its gains and stop/coast
behavior have not been tuned or measured on WALL.E.

The wheels roll on after the motors are cut, so each move ends slightly past
its heading, and eight turns add that up. `HeadingCarry` compares the counts
300 ms after a completed move with that move's targets and takes the heading
part off the next move, so one move can differ from the listed targets by a
few counts. It is used once. It is dropped after STOP, a fault or a new
handshake, when the wheels were rolled by hand in between (more than 10
counts), and for the ten-spin and wall alignment moves. It uses the encoders
only: wheel slip and a wrong track width are not corrected.

## Powered ten-spin and wall alignment

S uses a nominal 10-revolution clockwise encoder cap (10*pi*b on the left
wheel and its negative on the right), with a 120-second watchdog. STOP and
final settled raw counts support independently counted full turns; a nominal
3600-degree encoder estimate cannot establish ten real physical turns.
Only actual confirmed ten-turn captures may be used for track calibration.

A uses the geometry and bounded state machine in alignment.h. It requires
measured references: front sensor axial offset, desired front clearance,
minimum safe sensor range and optional paired left/right centred readings.
All are integer mm; there are no valid default reference values. The
assumption of an axial centred sensor and planar wall must be checked.
The routine stops between three distinct sample measurements at each
scan/trim pose, fits the wall from ±20° samples, rejects inconsistent or
excessive-angle fits, and corrects heading and front distance. When both
side references are supplied it also performs a limited lateral correction
and verifies the final side discrepancy. No rear sensor is present. Full
swept/rear clearance and cutoff must be verified independently; these
sensor conditions cannot guarantee collision-free motion. The algorithm
does not replace dead-end physical acceptance, and rear-wall alignment
after turnaround is not supported.

The per-trim limits are 45 degrees or 22 mm, with the same conservative
encoder controller, maximum 45 seconds for the entire routine, and
fresh required ToF reads. Terminal reasons distinguish completion from
failed geometry, range, lateral centring and inherited motion faults.
Completion is a board diagnostic only, not physical acceptance. See
[the M6 guide](../../README.md) for operation and remaining HAL integration.

## Safety and limitations

- Same pin map, PCNT adapter and sensor mapping as the team's M5 sketch.
  The pin map and motor/encoder directions still require hardware-owner
  confirmation.
- Bridge STBY GPIO19 stays LOW on initialization and on every stop.
  Only a fresh, explicitly armed, one-shot move can enter the enable
  path. A session token and increasing run IDs prevent replay across
  connections. A board reset, fresh handshake or STOP never starts motion.
- Each move consumes its arm; the 5 s arm expires automatically. No
  guided sequence step starts automatically; alignment contains bounded
  internal trims only after explicit arm and execution.
- PWM limits 35–60 (8-bit duty, 20 kHz) are conservative commissioning
  choices based on M5's initial values, not validated dead-zone or safe
  speed measurements. Track input is restricted to 60–110 mm.
- An independent ESP timer checks 600 ms heartbeat, 120 ms control-loop
  stall and per-run timeout (8 s normal, 120 s nominal spin, 45 s alignment). Encoder read failure, wrong direction,
  overshoot, no progress for 650 ms, bad frames and PWM failure stop drive.
  A delayed heartbeat cannot revive an expired run. STOP removes drive;
  software cutoff does not guarantee physical braking or stopping distance.
- Wall limits (constants in `motion.h`):

  | When | Sensors | Limit |
  | --- | --- | --- |
  | Before F or C | front | 45 mm, and a valid reading is required |
  | During F or C | front | 45 mm, only while the wall is nearer than the distance still to drive (5 mm slack) |
  | Before a turn | left, right | 30 mm |
  | During a turn | left, right | 20 mm |

  A centred WALL.E reads about 39 mm to each side wall (M5 calibration), so one
  45 mm limit for every sensor refused each turn between walls. The front sensor
  is not used for turns: at the centre of a cell it stands close to a wall ahead.
  In the last 45 mm of F or C a wall ahead is expected at the end of the cell, so
  the encoder target ends the move there, also without a valid front reading.
  In the team drawing the robot can stand about 7 mm off centre before a front
  corner touches during a turn. Unknown side ranges do not establish wall
  clearance. This is a guard, not obstacle avoidance, and never proof of the
  dead-end acceptance result.

  Check it on the robot before the first turn between walls: put the wheel axle
  on the centre of a dead-end cell, note the three readings, then turn the robot
  by hand once around and note the smallest side reading. The first must be above
  30 mm and the second above 20 mm. If not, change the constants and
  `LIMITS` in `motion-transport.mjs` together.
- Final raw counts are sampled after a 300 ms passive settling interval;
  later coasting can occur. Encoder-target completion is not a pass of
  a physical acceptance criterion. No physical evidence is generated
  or saved automatically.

Before any hardware test, the hardware owner must independently review
the sketch, verify wiring and motor directions with the wheels lifted,
verify encoder polarity, sensor behavior and physical motor-power cutoff,
retain the working M5 program and ensure one person can cut motor power.
Start with motor power isolated to verify connection and resets. Do not
run near people, walls, table edges or unsupported surfaces. Hardware
commissioning and safe low-duty tests must be planned by the team; this
package requests only a compile, not a flash or powered test.

## Compile and software checks

Board: DOIT ESP32 DEVKIT V1; M5 toolchain Arduino ESP32 core 3.3.7 and
Pololu VL53L1X 1.3.1. In the Arduino IDE open
`walle_m6_motion.ino`, select the board, click Verify. Do not upload.
The board is not needed for Verify.

Host controller check from the repository root:

```bash
g++ -std=c++17 -Wall -Wextra -Werror walle-encoder-lab/m6/tests/motion.test.cpp -o /tmp/m6-motion
/tmp/m6-motion
node --test walle-encoder-lab/m6/tests/*.test.mjs
```

The Github Actions M6 job compiles both sketches and runs the host tests.
The controller passed its host C++ assertions, and 114 M6 JS tests passed
in the preparation environment including synthetic v4 serial tests and ideal-wall geometry assertions. Actual
physical commissioning, tuning and validation remain pending.

## Distinct serial protocol

For the dedicated browser client, not instructions to run motion from
a serial terminal. Version 4 uses its own prefix, so neither the phase 1 read-only
client nor the retired motion v2/v3 clients can arm or control it. Frames are ASCII separated by newline,
115200 baud. All operations other than handshake and STOP require the
current session token. Prior STOP aliases remain stop-only; they
cannot start motion.

| Frame type | Meaning |
| --- | --- |
| M6V4H | Version, readiness, session token, MOTION identity |
| M6V4T | Timestamp, left/right raw counts, encoder status, left/front/right range, ADC, active, armed, run ID, left/right signed PWM, phase |
| M6V4A | ARM / START / STOP acknowledgement and run ID |
| M6V4R | Terminal reason, run ID, raw delta readings and valid flag (wire order: ID, reason, deltaL, deltaR, valid) |
| M6V4X | Rejected operation reason |
| M6V4BOOT | Sketch restarted |

The browser requires explicit safety confirmation, maintains the token
and heartbeat, displays a separate hardware run state, requests STOP on
disconnection/stale telemetry, and never transfers model data to evidence.
These behaviors were tested using synthetic serial streams, not the robot.

The website also offers guided one-shot sequences. Each step requires separate operator confirmation, arm and execution. The 2×2 guide uses C (182 mm) four times, preserving F (180 mm) as a separate commissioning move. The guided encoder trace is not formal acceptance evidence. See [the M6 guide](../../README.md).
