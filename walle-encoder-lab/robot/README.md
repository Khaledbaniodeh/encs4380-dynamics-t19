# 3D WALL.E on the milestone page

`index.html` shows the robot in two views, **Body** and **X-ray**. It is parked when the page opens: no maze around it, the robot stays in place and only its wheels, gears and motors turn. **Pause drawings** and a reduced-motion setting stop them too. It is an illustration. The drive, the distances and the motor speeds are made up in `drive.mjs`; nothing is read from the robot.

| Mode | Speed | Page colour |
|---|---|---|
| Park | 0 | cyan |
| Eco | 60 mm/s | green |
| Normal | 90 mm/s | cyan |
| Sport | 320 mm/s | red-orange |

Sport uses the fastest speed both wheels reached in our motor tests so far: left 321 mm/s and right 347 mm/s, at PWM 180 of 255. Higher PWM has not been tested. Eco only drives slower for now; saving battery power is not built. The speeds are in `MODES` in `drive.mjs`, the colours in `home.css` under `data-mode`.

The robot in the drawing is a tidied version of the real one, not a copy. Sizes in mm:

| Part | In the drawing |
|---|---|
| Plates | 110 x 110, 4 thick, 30 apart |
| Motors | lying straight on the lower plate, no riser under them |
| Wheels | 34 diameter, 11 wide, inside the plate outline |
| Distance sensors | left, front and right, 26 above the floor, behind the plate edge |
| On the deck | battery along the left side, ESP32 DevKit on its expansion board beside it, switch in front |
| Between the plates | regulator, gyro and motor driver in one line from front to back |

| File | What it does |
|---|---|
| `drive.mjs` | A closed loop of maze cells, wheel travel, and the three distance readings worked out from the walls. No drawing code. |
| `model.mjs` | Builds the robot, the wires and the inside of the motors. |
| `print.mjs` | Paints the one picture that holds everything printed on the boards, the battery and the sensors. |
| `view.mjs` | Camera, light, floor reflection, sensor beams, labels, the modes, the two views, dragging, the picture quality steps. |
| `open.mjs` | The opening of a lab: the robot comes apart, the camera goes to one part, the lab page grows out of it. |
| `walle.bin` | Shapes of the deck, motors, wheel hub, sensors and small boards, packed from the M2 assembly `WALL-E_M2_Assembly_V2.3mf`. |
| `export_model.py` | Makes `walle.bin` again if the CAD model changes. |
| `icon.svg` | The icon in the browser tab. |
| `normal.webp`, `xray.webp` | Still pictures, shown when WebGL or the 3D library is not available. |

The wheels turn exactly as far as the floor moves. Above 115 mm/s the tread and the hub holes blur, as they do to the eye. The gears and the motor core turn much slower than real ones: at the true speed a 60 Hz screen would show them standing still or going backwards.

## Opening a lab

The **Open** links in `index.html` carry `data-part="m4"`, `data-part="m5"` or `data-part="m6"`. M4 goes to the left motor and its encoder, M5 to the front distance sensor, and M6 to the two wheel drives and the track between them. `PARTS` in `open.mjs` holds the camera place, the caption and the point the page grows out of. It lasts 3.25 s. A click or Enter skips it, Esc cancels it. With reduced motion or paused drawings it is a short fade. Ctrl, Shift and middle clicks stay normal links, and so does everything when the 3D view is not there.

## Slow devices

`GRADES` in `view.mjs` has three steps. The first guess comes from the graphics card, processor cores and memory. After that the real frame times decide, and the picture only ever steps down. Before a step the drawing rests for nine frames. If the page is no quicker without it, the browser itself sets the pace (30 frames a second to save the battery, for example) and the picture stays as it is.

| Step | Sharpness | Floor reflection | Shadows redrawn |
|---|---|---|---|
| 2 | up to 2x | half size | every 3rd frame |
| 1 | up to 1.35x | a third | every 5th frame |
| 0 | 1x, lower if still slow | none | every 12th frame |

Without a graphics card the page keeps the still picture. The robot is prepared in small pieces, so the page can be used while it loads.

## On the M5 page

`m5/robot3d.mjs` uses the same model, light and quality steps, but there the robot is moved only by readings: telemetry, the simulation or a saved run. The parts it swaps are marked with `*` in `view.mjs`. Without a graphics card M5 uses its Top view instead of a still picture.

## On the M6 page

`m6/robot3d.mjs` reuses the shared illustrated robot for offline basic moves, driven by model wheel travel and pose. Top view remains available if the 3D library or WebGL is unavailable. No robot commands or real telemetry are involved.

three.js 0.170.0 comes from jsDelivr. Checks: `node --test m5/tests/robot.test.mjs`.
