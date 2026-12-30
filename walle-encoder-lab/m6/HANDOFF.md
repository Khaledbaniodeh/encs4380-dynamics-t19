# WALL.E · T19 — M6 hardware handoff

**Status:** website and M6 firmware prepared for team review; physical commissioning,
measurements and acceptance are pending. Arduino Verify is not a physical test.
Do not upload the motion firmware until the hardware owner has reviewed it.

## 1. Preserve the working robot configuration

- Keep the known M5 firmware, pin map and calibration as a rollback reference.
- Compare the M6 firmware pin map and driver polarity against the real wiring.
- Verify independent motor-power cutoff, clear test area, encoder signs and sensor
  mounts. Never rely on software STOP as the only cutoff.
- Read the relevant firmware README for setup, protocol and supported commands.
  - Read-only v1: [walle_m6](firmware/walle_m6/README.md).
  - Motion v4: [walle_m6_motion](firmware/walle_m6_motion/README.md).
- Use the team's Arduino toolchain and board configuration. DOIT ESP32 DEVKIT V1
  is the board profile used for the reported compile check. Confirm the actual board.

## 2. Verify telemetry before motion

- Sketch: `firmware/walle_m6/walle_m6.ino`.
- With motor power independently isolated, use the read-only firmware and the
  matching connection option in M6. Check the verified serial identity and fresh
  telemetry; check left, front and right ToF readings and their physical orientation.
- Confirm encoder direction with the owner: M4 logical forward is left raw positive,
  right raw negative. M4 scales are 19.6422 left and 19.5134 right ticks/mm.
  Recheck them if the physical configuration has changed.
- Save any real diagnostic trace if needed. Diagnostic readings are not acceptance.

## 3. Commission motion and determine the effective track

- Sketch: `firmware/walle_m6_motion/walle_m6_motion.ino`. Use matching Motion v4.
- Review driver output, safety limits, sensor behavior and the independent cutoff;
  verify individual movement and stopping in a clear test area before the guided tests.
- Nominal axle track is 82 mm; it is not a measured effective width.
- Independently observe the ten-turn procedure and actual signed encoder changes. Measure the geometric axle width with a ruler. Record separately measured deviation from 3600° (positive extra rotation, negative shortfall). Calculate with actual angular travel; keep the nominal 82 mm distinct from the ruler measurement and effective width.
  Manual capture requires motor power isolated; for powered calibration use the
  dedicated bounded ten-spin routine only after commissioning. The nominal encoder
  target is not proof of ten complete turns. If it stops early or overshoots, do not confirm exact ten turns. Only use an independently measured actual angle near ten turns for the corrected estimate; otherwise record an incomplete attempt and repeat.
- Enter the measured counts and video/data reference into Physical Experiments.
  Select the completed calibration in Overview & Setup > Calibration profile.
  Review compatibility and copy the saved width into the command track field.
  Reapply after reload; this is not a firmware configuration write.

## 4. Individual moves, alignment and acceptance

- Verify the individual 180 mm straight move, 182 mm cell-to-cell move, right/left
  90° turns and 180° turnaround. Confirm the real maze pitch independently.
- For automatic wall alignment, measure the actual sensor offset, centred front
  reading and verified safe range; use measured side references when applicable.
  Confirm swept and rear clearance independently (no rear sensor). Observe the
  actual before/after heading and re-centering; a completed routine is not proof.
- Guided Tests plans each movement; each step requires a fresh safety confirmation,
  separate Arm and Execute. Begin alone sends no movement.

| Physical experiment | Independent measurement to record |
|---|---|
| Ten-spin calibration | Actual ten complete turns and signed encoder count changes, scales |
| Wall alignment | Before/after heading error and re-centering observation |
| Eight right turns | Eight completed right turns; signed final heading difference, absolute ≤ 5° |
| 2×2 loop | Marked-start X/Y offsets and return distance ≤ 20 mm |
| Dead-end turn | Completed 180° turnaround without wall contact; observe re-centering |

The dead-end task specifically requests the rear-wall reference after turning.
The existing three ToF sensors provide left, front and right only. The separate
HAL pre-aligns with the dead-end wall while it is in front, turns on encoders
and checks available front/side sensors afterward; it cannot directly measure
the now-rear wall. Do not claim direct rear alignment. Agree on the reference
method with the instructor/team, verify actual re-centering independently, and
revise the sensor layout or procedure if the specification requires a direct
rear measurement.

## 5. Close out the actual evidence

- Keep a video or measurement-file reference for every saved physical attempt.
  Record unsuccessful, incomplete and uncertain attempts too, with notes.
- Record the operator, actual experiment date, firmware/configuration and track used.
- Reports & Export: review the five-task checklist and three acceptance indicators.
  Latest attempts determine the reported result, not the best historical result.
- Export the physical CSV, JSON backup, Markdown report and/or printable PDF. Save diagnostic JSON files if later comparisons are needed; these are separate from physical evidence.
- The Trello acceptance card requires a calibration record, turn-test video, M6 Git tag, milestone list link and individual weekly update. Create the agreed milestone tag only after review and actual tests; share the two repository revisions as relevant.
  Save the named evidence files separately and verify they match the references.
  Browser-local records are not synchronized or automatically uploaded.
- The maze-solver HAL lives in the separate micromouse-robotics repository.
  Verify the intended integration revision, its build and real-robot behavior with
  the owner; the lab's firmware and website do not by themselves certify the HAL.

No model animation, synthetic graph, encoder estimate or compilation result is
a substitute for independent physical observation. A physical milestone is still
unverified until the real tests are performed, reviewed and documented.
