// M6 visualization of the same encoder-rounded pose used by Basic Moves.
// Reuses the team's 3D robot, lights, model and orbit controls. No telemetry,
// motor commands, simulated sensor readings or physical proof are generated.
import { Robot } from '../robot/view.mjs?v=7';

const DEG = 180 / Math.PI;
const HOMES = {
    normal: { yaw: 35, pitch: 44, dist: 440 },
    xray: { yaw: 38, pitch: 45, dist: 420 }
};
const LOOKS = { park: { glow: .12, rim: .9, near: 0, low: 0 } };
const mm = n => (Math.abs(n) < .005 ? 0 : n).toFixed(2) + ' mm';
const deg = n => (Math.abs(n * DEG) < .005 ? 0 : n * DEG).toFixed(2) + '°';
const zeroPose = { x: 0, y: 0, heading: 0 };
const EMPTY = {
    pose: zeroPose, ideal: zeroPose, wheelL: 0, wheelR: 0,
    command: null, trail: [zeroPose], idealTrail: [zeroPose], moving: false
};

const tags = [
    { row: 'top', name: 'Target heading', at: [0, 45, 38],
      text: s => s.targetKnown ? deg(s.expected) : '—' },
    { row: 'top', name: 'Relative heading', at: [0, -12, 67],
      text: s => s.valid ? deg(s.heading) : '—' },
    { row: 'low', name: 'Left wheel travel', at: [-49.6, -19.5, 17],
      text: s => s.valid ? mm(s.left) : '—' },
    { row: 'low', name: 'Right wheel travel', at: [49.6, -19.5, 17],
      text: s => s.valid ? mm(s.right) : '—' }
];

// The base renderer uses right and forward coordinates (with right-positive
// heading). M6 uses forward X, left Y and left-positive radians.
export function viewPose(state = EMPTY) {
    const { pose, ideal, wheelL, wheelR, command, moving } = state;
    return {
        x: -pose.y, y: pose.x, deg: -pose.heading * DEG,
        heading: pose.heading, expected: ideal.heading,
        left: wheelL, right: wheelR, command, moving,
        valid: state.valid!==false, targetKnown: state.targetKnown!==false,
        caption: state.caption, source: state.source||'simulation',
        // Wheel travel itself animates the mesh; no invented velocity,
        // heat, power, sensor return, or motor PWM is shown.
        vl: 0, vr: 0, see: { left: 0, right: 0, front: 0 }
    };
}

export class TurningRobot extends Robot {
    get homes() { return HOMES; }
    get looks() { return LOOKS; }
    get labels() { return { normal: tags, xray: tags }; }
    get parked() { return false; }
    get worldOn() { return 1; }
    get reach() { return { span: 1000, ahead: 1 }; }
    tint() { return '#7fe0ff'; }
    words(s) {
        return s.caption || (s.moving ? 'Simulating movement' : 'Simulation · at rest');
    }
    read() {
        return this.s = viewPose(this.input || EMPTY);
    }
    mark() {
        for (const button of this.tabs) {
            const active = button.dataset.view === this.view;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        }
        this.box.dataset.look = this.view;
    }
    failed(error) {
        this.dead = true;
        this.box.dispatchEvent(new CustomEvent('m6-3d-failed', { detail: error }));
    }
    lost() {
        super.lost();
        this.failed(new Error('WebGL context lost'));
    }
    async start() {
        await super.start();
        if (this.dead) return;
        this.box.dispatchEvent(new CustomEvent('m6-3d-ready'));
        this.settle();
    }

    // No distance beams in M6: no sensor or wall-contact model is present.
    beams() { this.beam = {}; }
    clear() {}

    // An open test grid, with no physical walls. The parent class moves
    // this world inversely around the robot's axle (millimetres).
    maze(T, scene) {
        this.world = new T.Group();
        scene.add(this.world);

        const grid = this.grid = new T.GridHelper(180 * 12, 12, 0x43596a, 0x293f4e);
        grid.position.y = .38;
        grid.material.transparent = true;
        grid.material.opacity = .8;
        grid.material.depthWrite = false;
        grid.renderOrder = -1;
        this.world.add(grid);

        const makePath = (colour, dashed) => {
            const g = new T.BufferGeometry();
            g.setAttribute('position', new T.BufferAttribute(new Float32Array(202 * 3), 3));
            g.setDrawRange(0, 0);
            const material = dashed
                ? new T.LineDashedMaterial({ color: colour, dashSize: 9, gapSize: 7 })
                : new T.LineBasicMaterial({ color: colour });
            const line = new T.Line(g, material);
            line.frustumCulled = false;
            line.renderOrder = 2;
            this.world.add(line);
            return line;
        };
        this.targetLine = makePath(0xffb067, true);
        this.modelLine = makePath(0x7fe0ff, false);
        const origin = new T.Mesh(new T.RingGeometry(5, 8, 32),
            new T.MeshBasicMaterial({ color: 0x8fe3b0, side: T.DoubleSide }));
        origin.rotation.x = -Math.PI / 2;
        origin.position.y = 1;
        this.world.add(origin);
        this.updatePaths();
    }

    updatePaths() {
        if (!this.world) return;
        const state = this.input || EMPTY, p = state.pose;
        const pitch=state.gridPitch||180;
        this.grid.scale.setScalar(pitch/180);
        this.grid.position.x = Math.round(-p.y / pitch) * pitch;
        this.grid.position.z = Math.round(-p.x / pitch) * pitch;
        const update = (line, points, y) => {
            const a = line.geometry.attributes.position;
            const list = points.slice(-a.count);
            list.forEach((point, i) => a.setXYZ(i, -point.y, y, -point.x));
            a.needsUpdate = true;
            line.geometry.setDrawRange(0, list.length);
            // Dashed line distance attribute is calculated over the buffer,
            // but only the populated part is drawn.
            if (line === this.targetLine) line.computeLineDistances();
        };
        update(this.targetLine, state.idealTrail, .8);
        update(this.modelLine, state.trail, 1.2);
    }

    feed(state) {
        this.input = state;
        this.read();
        if (this.r && this.stage.clientWidth && !this.dead) {
            this.updatePaths();
            this.settle();
        }
    }
    size() {
        if (this.r) this.updatePaths();
        super.size();
    }
    eye() {
        // Orbit in world coordinates, so a right turn looks like a right
        // turn, rather than a stationary robot with a spinning grid.
        const eye = super.eye();
        eye.yaw += this.s.deg;
        return eye;
    }
    settle() {
        this.busy = .75;
        if (!this.r || this.dead || this.queued || !this.stage.clientWidth) return;
        this.queued = true;
        let then = performance.now();
        const step = now => {
            if (this.dead || !this.stage.clientWidth) {
                this.queued = false;
                return;
            }
            const dt = Math.min(.05, Math.max(0, (now - then) / 1000));
            then = now;
            this.busy -= dt;
            try {
                this.ease(dt);
                // Match encoder-derived wheel travel with the X-ray gearing.
                this.spin.left = this.s.left;
                this.spin.right = this.s.right;
                this.draw();
            } catch (error) {
                this.queued = false;
                this.failed(error);
                return;
            }
            if (this.busy > 0) requestAnimationFrame(step);
            else this.queued = false;
        };
        requestAnimationFrame(step);
    }
}

export function mountTurningRobot(host, ready, failed) {
    host.innerHTML = `
        <div class="three m6-three">
            <div class="art-bar">
                <div class="seg" role="group" aria-label="Robot body">
                    <button type="button" data-view="normal">Body</button>
                    <button type="button" data-view="xray">X-ray</button>
                </div>
                <span class="readout" role="status"></span>
            </div>
            <div class="stage" tabindex="0" role="group"
                 aria-label="WALL.E in 3D. Drag or use arrow keys to orbit. Home resets the camera.">
                <canvas aria-hidden="true"></canvas>
                <svg class="leads" aria-hidden="true"></svg>
                <div class="tags" aria-hidden="true"></div>
                <p class="loading">Loading the 3D robot…</p>
                <button type="button" data-reset hidden>Reset view</button>
            </div>
        </div>`;
    const box = host.firstElementChild;
    box.addEventListener('m6-3d-ready', ready);
    box.addEventListener('m6-3d-failed', e => failed(e.detail));
    return new TurningRobot(box);
}
