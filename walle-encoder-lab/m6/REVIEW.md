# WALL.E M6 — software release review

Preparation review, 30 December 2026. This is a software handoff, not a
certification of completed hardware tests. M6 files are to be reviewed on
the team branch before merging to main.

## 1. M6 scope and traceability

The team’s [Trello board](https://trello.com/b/0mWNmnhv/encs4380-t19-walle)
lists the following M6 cards:

| Card / requirement | Prepared implementation | Remaining verification |
|---|---|---|
| [Track Width Calibration](https://trello.com/c/tf6vb8pK/81-m6-track-width-calibration-ten-full-spins) | Signed scale conversion, ten-spin illustration, live manual capture, bounded powered spin, independent angle correction and ruler comparison, physical record, reviewed profile | Independently measure ruler width, rotations, actual angle and raw counts on the floor. Record effective width and validate turning with it. |
| [Encoder Turns](https://trello.com/c/bVrpZR3m/79-m6-encoder-turns-90-left-90-right-180) | Right/left 90° and 180° encoder target geometry, model, one-shot commands, firmware terminal counts and graphs | Review polarity and cutoff, commission moves, capture actual encoder samples. |
| [ESP32 HAL & One-Cell Movement](https://trello.com/c/teMhxlLJ/80-m6-esp32-hal-one-cell-movement) | Dedicated v4 firmware supports both 180 mm and 182 mm commands; **separate** micromouse-robotics HAL integration implements cell moves, turns, M5 straight control and stationary wall observations | Separate HAL branch/commit review, real configuration and wall threshold validation, solver/HAL integration tests. Keep guards disabled until reviewed. |
| [Wall Alignment & Dead-End](https://trello.com/c/mxPmTOHf/82-m6-wall-alignment-dead-end-turn-around) | Front-wall bounded alignment, side reference checks when available, simulation; separate HAL pre-aligns against dead-end wall, turns, checks post-turn available sensor readings | Measure front and side references, heading before/after, actual centering and no wall contact. **No rear sensor exists:** the direct after-turn rear-wall reference described by this card is not implemented. Confirm alternative pre-turn reference with team/instructor or change sensing/procedure. |
| [Acceptance Tests & Submission Evidence](https://trello.com/c/hPGqsJyI/83-m6-acceptance-tests-submission-evidence) | Three rehearsals and supervised guided sequences, independent physical log, history, PDF/CSV/JSON/Markdown report | Eight right turns within ±5°, 2×2 return within 20 mm, actual dead-end 180° without contact; real evidence, team review, M6 Git tag, milestone-list link and personal updates. |

The acceptance card states the deadline is Wednesday 6 January 2027. Keep
physical results and evidence truthful: no sample or simulated result can
substitute for a measured result.

## 2. Comparison against M5

Reference: the [M5 technical README](https://github.com/Khaledbaniodeh/encs4380-dynamics-t19/blob/main/walle-encoder-lab/m5/README.md),
[M5 page](https://khaledbaniodeh.github.io/encs4380-dynamics-t19/walle-encoder-lab/m5/)
and its report in GitHub main as inspected during this review.

| M5 capability | M6 equivalent / design decision |
|---|---|
| Shared laboratory theme, navigation, entrance drawing / 3D robot | Dedicated M6 entrance animation and eight lab tabs, shared style and robot assets. |
| ESP32 Web Serial, simulation, status and STOP | Separate read-only/Motion v4 handshake, stale-telemetry/fault handling, simulation, explicitly armed one-shot movement and independent physical cutoff requirement. |
| Controller experiments and interactive diagrams | M6-specific track-width, differential-drive moves, heading, front wall alignment and three acceptance rehearsals. M5 gain tuning is not duplicated as an M6 task. |
| Live robot drawing and readings | Encoder-relative live pose, sample validity, motor PWM and ToF visualization, offline preview, 2D/3D rehearsals. |
| Charts and run diagnosis | Rolling telemetry, captured movement trace, wheels, velocity, relative heading, PWM, ToF, ADC, sample cursor and CSV export. ADC is raw, not calibrated battery voltage. |
| Saved runs, replay and comparison | Save motion trace JSON, reopen two files, inspect either graph by sample and compare terminal data/settings. M6 file review is explicitly **manual file save** and individual graph inspection, not M5's automatic full-run archive or synchronized dual replay. Physical records autosave separately. |
| Acceptance evidence, saved files and printable report | Latest manual outcomes; five-task checklist, three acceptance statuses, all attempts/history, raw CSV, mergeable physical JSON and PDF/Markdown snapshot. |
| Firmware and tests | Separate sketches, host tests, mocked Web Serial tests, page graph tests, CI workflow with Arduino compile. Physical build/upload/commissioning still require owner. |
| Technical guide | M6 README, browser guide, firmware guides, hardware handoff, this review. |

## 3. Verified in preparation

- M6: 107 Node tests passed, including geometry, UI fixtures, mock board
  protocol, regression checks, diagnostics archive validation and physical log.
- M4/M5: seven page/preload/style regression tests passed using files read
  from main overlaid with the previously delivered M6 entrance changes.
- M6 motion host C++ assertions passed; the separate HAL policy and motion
  host assertions also passed.
- Contributor Arduino Verify screenshots: v1 read-only (995,105 bytes flash,
  50,796 static RAM bytes), Motion v4 (1,022,919 bytes flash; 51,552 static RAM
  bytes), and separate HAL sketch (988,531 bytes flash; 54,928 static RAM
  bytes), DOIT ESP32 DEVKIT V1 profile. These are compilation observations,
  not upload or robot tests.
- Contributor desktop screenshots confirmed the offline setup tabs, movement
  preview, graphs, guided sequence selections and report empty state. Final
  diagnostic-archive and angle-correction forms need browser confirmation.
- The provided CI workflow checks Node, C++ and Arduino-ESP32 3.3.7 builds;
  remote CI has not been run as part of this preparation.

## 4. Release procedure

1. Verify the actual latest local branch and working-tree changes, and review
   the diff; do not commit generated files, private data or untracked recordings.
2. From the Dynamics repository root:

   ```powershell
   node --test walle-encoder-lab/m6/tests/*.test.mjs
   node --test walle-encoder-lab/m5/tests/pages.test.mjs
   git diff --check
   git diff --cached --check
   git status --short
   ```

3. Verify desktop page offline and review the new controls. Do not add
   simulated attempts to the physical log. Review printed report preview.
4. Commit source changes on the M6 development branch and open a team review.
   Keep shared M4/M5 pages and firmware unchanged. The separate HAL must be
   reviewed and committed on its own robotics branch (do not copy it into the
   Dynamics website).
5. Follow [HANDOFF.md](HANDOFF.md) with the physical robot. Retain diagnostic
   and physical files separately. Only after actual tests and review, complete
   the agreed milestone tag and Trello evidence checklist.

No remote branch, PR, tag, or physical record was created in this review.
