# WALL.E M7 4×4 Maze Lab

ENCS4380 Team T19. The page listens to the robot or opens a saved log, replays the run in 3D, and prepares what M7 asks for. It never sends anything to the robot. No real M7 result is bundled: the example run is made up and says so.

## Use it

1. **Wall limits.** Put WALL.E on the spot where it decides about walls. Record 20 readings of each sensor with a wall and 20 without, live through the [M6 read-only sketch](../m6/firmware/walle_m6/README.md), from an opened run, or by typing them. The limit is half way between the farthest wall and the nearest open side. When the readings cross, the page gives no limit.
2. **Readiness.** What is still missing, what the M6 page of the same browser already knows (track width and the three acceptance tests), what to check by hand, and the two questions to be ready for.
3. **Maze & replay.** Press **Connect ESP32**, choose the port, then press the start switch of the robot. The page writes the second each line arrives. Without a live connection, open the saved Serial Monitor text. Keys: Space plays, `,` and `.` step one move. The panel beside the maze shows what each sensor reads, the speed of each motor in mm/s and rpm, and what the robot is doing at that moment. **Moving camera** keeps the robot and its next cells in the picture and shows the whole maze at the start and at the end; **2D map** always shows all of it, with the same way, light and robot drawn to scale. The graph under the maze draws both motor speeds and the three distances over time; press a moment in it to go there.
   **Open a maze** takes a maze text file as in M1 (`+---+` and `|`), with its `.goal` file (`x0,y0,x1,y1`) if it has one. Without one the goal is the middle, as in mms. A simple test driver then drives it. It is not the team's solver. To see your own solver, run it in mms, save its output, and open that text together with the maze.
4. **Explore and race.** Moves, turns and seconds of each part, the routes, the shortest known way, and every visit to a cell.
5. **Real maze.** Draw the maze by pressing its sides, or open its text file (`+---+` and `|`). Add a photo. The last map is compared side by side.
6. **Wrong readings.** Every reading that does not fit the real maze, or contradicts an earlier one, with the move where it was read correctly again.
7. **Report & export.** Printable report, text report, log, map as SVG or PNG, readings as CSV, log check with CRC, events, and the log lines.

## How real is the motion

| What the log has | What the maze shows |
|---|---|
| `HAL live` lines, about 16 a second | The robot's own way: both wheels, its angle and the three sensors while it drives. Live it runs about 0.15 s behind the robot |
| Only the lines at the stops | Every stop is real: cell, direction, distance driven and wall readings. The way between two stops is drawn by the page, and the panel says so |
| The example, or a maze opened without a log | Nothing real. The page says it is made up |

A live line looks like this, and any robot that writes it works with the page:

    HAL live <forward|turn|align> t=<ms> L=<mm> R=<mm> deg=<clockwise> l=<mm> f=<mm> r=<mm>

`L`, `R` and `deg` count from the start of that piece of the move. `l`, `f`, `r` are the left, front and right sensor, -1 for no reading. At each stop the page corrects the place with the wall readings and spreads the difference over the move. Wheels that slip without a wall nearby cannot be seen by the encoders, so they cannot be seen here either.

## The light of the sensors

The light is 27° wide, the full angle of a VL53L1X. The robot code does not make the receiving area smaller, so the real angle is 27° too. The light stops at walls and posts. When a reading differs from the drawn walls by more than 45 mm, the light follows the reading. Red: a wall there. Blue: open.

## The four checks

| Check | Passes when the log shows |
|---|---|
| Goal reached | `Goal reached at` a goal cell, and the last move ended there |
| Returned to the start by itself | `Returned home at (0,0)`, and the last move ended there. That nobody touched the robot is for you to confirm |
| Faster second run | the speed run took fewer seconds than exploring. Needs times, so it stays "not proven" for a log without them |
| Map matches the real maze | the last dump arrived whole with a right CRC, and no known side differs from the real maze. Sides never seen are counted and shown |

## Limits

- The robot sends its map over USB. Keep the cable on during the run, or keep the map in the robot until it is connected.
- Connecting can restart the ESP32, so connect before you press the start switch.
- Times are taken when a line reaches the browser, some milliseconds after the robot wrote it.
- Without live lines a motor speed is the average of one part of a move: the encoder distance over the time between two lines. A log without any times shows no speeds and no graph. While the robot drives, the last readings stay on the panel, dimmed.
- Live lines carry the clock of the robot, so a Serial Monitor text saved without times still has speeds and seconds.
- Runs, mazes, photos and readings stay in this browser. Save the log and the report to keep them elsewhere.
- Live USB needs Chrome or Edge on a computer. The 3D view needs a graphics card and internet; without them the 2D map shows the same run.
- The team's robot code does not write live lines yet, so for now a real run is exact at the stops only.
- Not tried with the real robot yet.

## Files

`analyzer.mjs` is a copy of the logic of Khaled's [WALL·E T19 Maze Analyzer](https://github.com/Khaledbaniodeh/walle-t19-maze-analyzer). The original is unchanged. Everything else here is new: `log.mjs` (times and single readings), `sensors.mjs` (limits, wrong readings), `checks.mjs`, `replay.mjs`, `motion.mjs` (speeds and readings at any moment), `path.mjs` (where the robot really was), `trail.mjs` (the ribbon and its arrows), `graph.mjs`, `instruments.mjs`, `simulate.mjs` (the test driver), `map2d.mjs` (the map), `flat.mjs` (the 2D view of the replay), `maze3d.mjs`, `live.mjs` (USB, read only), `store.mjs`, `report.mjs`, `panels.mjs`, `app.mjs`.

Tests: `node --test tests/*.test.mjs` in this folder.
