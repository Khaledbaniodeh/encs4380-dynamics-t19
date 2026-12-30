const SCALE_L = 19.6422;
const SCALE_R = 19.5134;
const CELL = 180;
const DEG = 180 / Math.PI;

const origin = () => ({ x: 0, y: 0, heading: 0 });

export function advancePose(pose, left, right, track) {
    const angle = (right - left) / track;
    const half = angle / 2;
    const distance = (left + right) / 2;

    const arc = Math.abs(half) < 1e-9
        ? distance : distance * Math.sin(half) / half;

    const middle = pose.heading + half;

    return {
        x: pose.x + arc * Math.cos(middle),
        y: pose.y + arc * Math.sin(middle),
        heading: pose.heading + angle
    };
}

export function simulateMove(
    move,
    commandTrack,
    effectiveTrack,
    forwardMm = CELL
) {
    if (![commandTrack, effectiveTrack, forwardMm].every(v =>
        Number.isFinite(v) && v > 0)) {
        throw new Error('Track widths and distance must be positive.');
    }

    const angles = {
        forward: 0,
        left: Math.PI / 2,
        right: -Math.PI / 2,
        around: -Math.PI
    };

    if (!Object.hasOwn(angles, move)) {
        throw new Error('Unknown move.');
    }

    const angle = angles[move];

    const targetL = move === 'forward'
        ? forwardMm : -angle * commandTrack / 2;

    const targetR = move === 'forward'
        ? forwardMm : angle * commandTrack / 2;

    const rawL = Math.round(targetL * SCALE_L);
    const rawR = Math.round(-targetR * SCALE_R);

    return {
        angle,
        rawL,
        rawR,
        left: rawL / SCALE_L,
        right: -rawR / SCALE_R,
        effectiveTrack
    };
}
const degrees = radians => radians * DEG;

const f = x =>
    (Math.abs(x) < 0.005 ? 0 : x).toFixed(2);

function mount() {
    const calibration =
        document.getElementById('calibration');

    // Protect against duplicate initialization, even if a stale URL loads.
    if (!calibration || document.getElementById('basic-moves')) return;

    calibration.insertAdjacentHTML('afterend', `
        <section class="panel" id="basic-moves">

            <div class="bar">
                <h2>Basic Moves Simulator</h2>
                <span class="state-chip warning">
                    Simulation only
                </span>
            </div>

            <p class="muted">
                Explore how unequal wheel travel and
                track-width calibration affect turning.
                This model does not control the robot.
            </p>

            <div class="fields">

                <label>
                    Command track width (mm)
                    <input id="move-track"
                           type="number"
                           min="40" max="160"
                           step="0.01" value="82" required>
                </label>

                <label>
                    Simulated effective track width (mm)
                    <input id="effective-track"
                           type="number"
                           min="40" max="160"
                           step="0.01" value="82" required>
                </label>

            </div>

            <div class="actions">
                <button class="primary" data-move="forward">
                    Forward 180 mm
                </button>

                <button data-move="left">↶ Left 90°</button>
                <button data-move="right">↷ Right 90°</button>
                <button data-move="around">⤵ Turn around 180°</button>
                <button id="move-reset">Reset pose</button>
            </div>

            <p class="muted">
                Heading convention: positive = left;
                HAL turn commands: +1 right, −1 left,
                2 turnaround.
            </p>

            <p id="move-message"
               role="status"
               class="muted">
                Ready at the origin.
            </p>

            <div class="m6-motion">
                <div class="m6-motion-main">
                    <div class="m6-motion-bar">
                        <div class="seg" role="group" aria-label="Robot view">
                            <button id="move-show-3d" type="button" aria-pressed="false">3D</button>
                            <button id="move-show-top" type="button" class="active" aria-pressed="true">Top view</button>
                        </div>
                        <span id="move-view-status" class="muted" role="status"></span>
                    </div>
                    <div id="move-3d" hidden></div>
                    <div id="move-flat">
                    <canvas id="move-map"
                            width="680" height="430"
                            style="width:100%;height:auto;display:block;border:1px solid var(--line);border-radius:6px"
                            aria-label="Simulated robot path and ideal path">
                    </canvas>

                    </div>
                    <p class="muted">
                        Cyan: simulated path ·
                        Amber dashed: ideal path.
                        Grid: 180 mm test convention.
                    </p>
                </div>

                <div class="m6-heading-panel">
                    <h3>Heading comparison</h3>
                    <canvas id="heading-dial"
                            width="260" height="260"
                            style="width:100%;max-width:260px;height:auto;margin:auto;display:block"
                            aria-label="Heading dial comparing target and simulated angle">
                    </canvas>

                    <div class="metrics">

                        <div class="metric">
                            Target heading
                            <b id="move-target">0°</b>
                        </div>

                        <div class="metric">
                            Simulated heading
                            <b id="move-heading">0°</b>
                        </div>

                        <div class="metric">
                            Cumulative error
                            <b id="move-error">0°</b>
                        </div>

                        <div class="metric">
                            Position (X, Y)
                            <b id="move-position">0, 0 mm</b>
                        </div>

                        <div class="metric">
                            Left wheel travel / raw ticks
                            <b id="move-left">—</b>
                        </div>

                        <div class="metric">
                            Right wheel travel / raw ticks
                            <b id="move-right">—</b>
                        </div>

                    </div>
                </div>
            </div>

            <p class="notice">
                Illustrative kinematics with rounded encoder
                counts; excludes slip, inertia, sensor noise
                and wall contact.
                Simulation does not count toward M6 acceptance.
            </p>

        </section>
    `);

    const $ = id => document.getElementById(id);

    const map = $('move-map');
    const dial = $('heading-dial');

    const buttons = [
        ...document.querySelectorAll('#basic-moves [data-move]')
    ];

    const tracks = [
        $('move-track'),
        $('effective-track')
    ];

    let pose = origin();
    let ideal = origin();

    let trail = [pose];
    let idealTrail = [ideal];

    let last = null;
    let travelL = 0;
    let travelR = 0;
    let busy = false;
    let frame = 0;

    // The 3D renderer receives the same pose and wheel travel as the flat view.
    // Load it only when Basic Moves is actually visible. The numeric model and
    // the top view continue working even when WebGL or the external CDN fails.
    const room = $('move-3d');
    const flat = $('move-flat');
    const threeButton = $('move-show-3d');
    const topButton = $('move-show-top');
    const viewStatus = $('move-view-status');
    let want3D = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    let view = null, loading = false, broken = false, viewState = null;
    const panel = $('basic-moves');

    function setView() {
        const show = want3D && !broken;
        room.hidden = !show;
        flat.hidden = show;
        for (const [button, active] of [[threeButton, show], [topButton, !show]]) {
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        }
        threeButton.disabled = broken;
        if (panel.hidden || !show) return;
        if (view) {
            try {
                if (viewState) view.feed(viewState);
                view.settle();
            } catch (error) { fallback(error); }
        } else if (!loading) {
            loading = true;
            viewStatus.textContent = 'Loading the team robot model…';
            room.textContent = 'Loading WALL.E in 3D…';
            import('./robot3d.mjs?v=2').then(({ mountTurningRobot }) => {
                if (broken) return;
                view = mountTurningRobot(room, () => {
                    viewStatus.textContent = want3D
                        ? 'Drag or use arrow keys to orbit.'
                        : 'Top view of the complete path.';
                }, fallback);
                if (viewState) view.feed(viewState);
            }).catch(fallback);
        }
    }

    function fallback(error) {
        console.warn('M6 3D view not available:', error);
        broken = true;
        want3D = false;
        room.hidden = true;
        viewStatus.textContent = '3D unavailable — using the top view.';
        setView();
    }

    threeButton.addEventListener('click', () => {
        want3D = true;
        if (view && !broken) viewStatus.textContent = 'Drag or use arrow keys to orbit.';
        setView();
    });
    topButton.addEventListener('click', () => {
        want3D = false;
        if (!broken) viewStatus.textContent = 'Top view of the complete path.';
        setView();
    });
    new MutationObserver(setView).observe(panel, {
        attributes: true, attributeFilter: ['hidden']
    });
    // Dashboard initialization chooses Overview before this frame.
    requestAnimationFrame(setView);

    function drawMap(current, expected) {
        const g = map.getContext('2d');
        const w = map.width;
        const h = map.height;

        const points = [
            ...trail, ...idealTrail, current, expected
        ];

        const minX =
            Math.min(...points.map(p => p.x), -180) - 80;

        const maxX =
            Math.max(...points.map(p => p.x), 180) + 80;

        const minY =
            Math.min(...points.map(p => p.y), -180) - 80;

        const maxY =
            Math.max(...points.map(p => p.y), 180) + 80;

        const scale = Math.min(
            (w - 30) / (maxY - minY),
            (h - 30) / (maxX - minX)
        );

        const px = y =>
            w / 2 - (y - (minY + maxY) / 2) * scale;

        const py = x =>
            h / 2 - (x - (minX + maxX) / 2) * scale;

        // Background and maze grid.
        g.fillStyle = '#0b131c';
        g.fillRect(0, 0, w, h);

        g.strokeStyle = '#293747';
        g.lineWidth = 1;

        for (
            let x = Math.ceil(minX / CELL) * CELL;
            x <= maxX;
            x += CELL
        ) {
            g.beginPath();
            g.moveTo(0, py(x));
            g.lineTo(w, py(x));
            g.stroke();
        }

        for (
            let y = Math.ceil(minY / CELL) * CELL;
            y <= maxY;
            y += CELL
        ) {
            g.beginPath();
            g.moveTo(px(y), 0);
            g.lineTo(px(y), h);
            g.stroke();
        }

        // Ideal and simulated paths.
        function path(points, color, dash) {
            g.strokeStyle = color;
            g.lineWidth = 3;
            g.setLineDash(dash);

            g.beginPath();

            points.forEach((p, i) => {
                if (i === 0) {
                    g.moveTo(px(p.y), py(p.x));
                } else {
                    g.lineTo(px(p.y), py(p.x));
                }
            });

            g.stroke();
            g.setLineDash([]);
        }

        path(
            [...idealTrail, expected],
            '#ffb067', [7, 6]
        );

        path(
            [...trail, current],
            '#7fe0ff', []
        );

        // Starting point.
        g.fillStyle = '#8fe3b0';
        g.beginPath();
        g.arc(px(0), py(0), 4, 0, 2 * Math.PI);
        g.fill();

        // Robot footprint.
        g.save();
        g.translate(px(current.y), py(current.x));
        g.rotate(-current.heading);

        const s = 110 * scale;

        g.fillStyle = '#2a48d0';
        g.fillRect(-s / 2, -s / 2, s, s);

        // Left wheel.
        g.fillStyle = '#7fe0ff';
        g.fillRect(
            -s * .56, -s * .29,
            s * .14, s * .58
        );

        // Right wheel.
        g.fillStyle = '#ffb067';
        g.fillRect(
            s * .42, -s * .29,
            s * .14, s * .58
        );

        // Heading arrow.
        g.strokeStyle = '#f0f1ef';
        g.lineWidth = 3;

        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(0, -s * .35);
        g.moveTo(-s * .12, -s * .23);
        g.lineTo(0, -s * .35);
        g.lineTo(s * .12, -s * .23);
        g.stroke();

        g.restore();
    }

    function drawDial(current, expected) {
        const g = dial.getContext('2d');
        const c = 130;

        g.clearRect(0, 0, 260, 260);

        g.strokeStyle = '#42586b';
        g.lineWidth = 2;

        g.beginPath();
        g.arc(c, c, 96, 0, Math.PI * 2);
        g.stroke();

        g.font = '12px system-ui';
        g.fillStyle = '#a5b3c2';
        g.textAlign = 'center';

        [
            [0, '0°'],
            [90, '+90°'],
            [180, '180°'],
            [-90, '−90°']
        ].forEach(([a, label]) => {
            const r = a / DEG;

            g.fillText(
                label,
                c - 113 * Math.sin(r),
                c - 113 * Math.cos(r) + 4
            );
        });

        function needle(theta, color, width, radius) {
            g.strokeStyle = color;
            g.lineWidth = width;

            g.beginPath();
            g.moveTo(c, c);

            g.lineTo(
                c - radius * Math.sin(theta),
                c - radius * Math.cos(theta)
            );

            g.stroke();
        }

        // Target heading.
        needle(expected.heading, '#ffb067', 3, 87);

        // Simulated heading.
        needle(current.heading, '#7fe0ff', 6, 75);

        g.fillStyle = '#f0f1ef';
        g.beginPath();
        g.arc(c, c, 5, 0, Math.PI * 2);
        g.fill();
    }

    function render(current = pose, expected = ideal,
                    wheelL = travelL, wheelR = travelR, moving = false) {
        drawMap(current, expected);
        drawDial(current, expected);

        viewState = {
            pose: current, ideal: expected, trail: [...trail, current],
            idealTrail: [...idealTrail, expected], wheelL, wheelR,
            command: last, moving
        };
        if (view && !broken) {
            try { view.feed(viewState); } catch (error) { fallback(error); }
        }

        $('move-target').textContent =
            f(degrees(expected.heading)) + '°';

        $('move-heading').textContent =
            f(degrees(current.heading)) + '°';

        $('move-error').textContent =
            f(degrees(current.heading - expected.heading)) + '°';

        $('move-position').textContent =
            f(current.x) + ', ' + f(current.y) + ' mm';

        $('move-left').textContent = last
            ? f(last.left) + ' mm / ' + last.rawL
            : '—';

        $('move-right').textContent = last
            ? f(last.right) + ' mm / ' + last.rawR
            : '—';

        // Publish the existing model results to the shared readings panel.
        // Wheel travel and ticks are for the full command; pose is animated.
        // No hardware telemetry or physical evidence is produced.
        document.dispatchEvent(new CustomEvent('m6:model-readings', {
            detail: last ? {
                left: last.left,
                right: last.right,
                rawL: last.rawL,
                rawR: last.rawR,
                x: current.x,
                y: current.y,
                target: degrees(expected.heading),
                heading: degrees(current.heading),
                error: degrees(current.heading - expected.heading),
                effectiveTrack: last.effectiveTrack
            } : null
        }));
    }

    function locked(value) {
        busy = value;

        [...buttons, ...tracks].forEach(el => {
            el.disabled = value;
        });
    }

    function run(move) {
        if (busy) return;

        if (trail.length >= 201) {
            $('move-message').textContent =
                'Reset the pose before continuing.';
            return;
        }

        if (!tracks.every(el => el.checkValidity())) {
            const bad = tracks.find(el => !el.checkValidity());

            $('move-message').textContent =
                'Nothing moved: the ' +
                (bad === tracks[0] ? 'command' : 'simulated effective') +
                ' track width must be from ' + bad.min + ' to ' +
                bad.max + ' mm, with at most two decimals.';
            bad.reportValidity();

            return;
        }

        const commandTrack = tracks[0].valueAsNumber;
        const effectiveTrack = tracks[1].valueAsNumber;

        const data = simulateMove(
            move,
            commandTrack,
            effectiveTrack
        );

        const start = pose;
        const startIdeal = ideal;

        const idealL = move === 'forward'
            ? CELL : -data.angle * commandTrack / 2;

        const idealR = move === 'forward'
            ? CELL : data.angle * commandTrack / 2;

        const startTime = performance.now();

        locked(true);
        last = data;

        $('move-message').textContent =
            'Simulating ' + move + '…';

        function animate(now) {
            const t = Math.min(
                1, (now - startTime) / 600
            );

            const current = advancePose(
                start,
                data.left * t,
                data.right * t,
                effectiveTrack
            );

            const expected = advancePose(
                startIdeal,
                idealL * t,
                idealR * t,
                commandTrack
            );

            render(current, expected, travelL + data.left * t,
                travelR + data.right * t, t < 1);

            if (t < 1) {
                frame = requestAnimationFrame(animate);
            } else {
                pose = current;
                ideal = expected;

                trail.push(pose);
                idealTrail.push(ideal);
                travelL += data.left;
                travelR += data.right;

                locked(false);

                $('move-message').textContent =
                    'Move completed in simulation.';
            }
        }

        frame = requestAnimationFrame(animate);
    }

    buttons.forEach(button =>
        button.addEventListener('click', () =>
            run(button.dataset.move)
        )
    );

    $('move-reset').addEventListener('click', () => {
        cancelAnimationFrame(frame);

        pose = origin();
        ideal = origin();

        trail = [pose];
        idealTrail = [ideal];

        last = null;
        travelL = 0;
        travelR = 0;

        locked(false);

        $('move-message').textContent =
            'Ready at the origin.';

        render();
    });

    render();
}

if (typeof document !== 'undefined') mount();