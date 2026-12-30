// M6 Task 1: geometry, signed encoder conversion and a clearly synthetic rehearsal.
// This module sends no robot commands and does not save physical-log records.
export const INITIAL_TRACK = 82;
export const FULL_SPINS = 10;
export const SCALE_L = 19.6422;
export const SCALE_R = 19.5134;
export const DEMO_TRACK = 81.5;
const TAU = 2 * Math.PI;

export function calculateTrackWidth(rawLeft, rawRight, scaleLeft, scaleRight, angleError = 0, rulerWidth = null) {
    if (![rawLeft, rawRight].every(Number.isSafeInteger) ||
        ![scaleLeft, scaleRight].every(v => Number.isFinite(v) && v > 0)) {
        throw new Error('Enter valid encoder counts and calibration values.');
    }
    const leftDistance = rawLeft / scaleLeft;
    const rightDistance = -rawRight / scaleRight;
    if (!Number.isFinite(leftDistance) || !Number.isFinite(rightDistance)) {
        throw new Error('Encoder travel must be finite.');
    }
    if (!leftDistance || !rightDistance ||
        Math.sign(leftDistance) === Math.sign(rightDistance)) {
        throw new Error('The wheels must rotate in opposite logical directions. Check the encoder count signs.');
    }
    if(!Number.isFinite(angleError)||Math.abs(angleError)>180)throw new Error('Enter an independently measured angular deviation within ±180°.');
    if(rulerWidth!==null&&(!Number.isFinite(rulerWidth)||rulerWidth<=0))throw new Error('Enter a positive measured ruler width.');
    const actualAngleDeg = FULL_SPINS * 360 + angleError;
    const trackWidth = Math.abs(rightDistance - leftDistance) / (actualAngleDeg * Math.PI / 180);
    if (!Number.isFinite(trackWidth) || trackWidth <= 0) {
        throw new Error('Calculated track width must be positive and finite.');
    }
    return { leftDistance, rightDistance, trackWidth, difference: trackWidth - INITIAL_TRACK, actualAngleDeg, rulerWidth, rulerDifference:rulerWidth===null?null:trackWidth-rulerWidth };
}

export function syntheticCounts(turns, direction = 1) {
    if (!Number.isFinite(turns) || turns < 0 || turns > FULL_SPINS ||
        ![-1, 1].includes(direction)) throw new Error('Invalid synthetic rotation.');
    const distance = direction * Math.PI * DEMO_TRACK * turns;
    // A right spin moves the left wheel forward and the right wheel backward.
    return { rawLeft: Math.round(distance * SCALE_L), rawRight: Math.round(distance * SCALE_R) };
}

const fmt = n => (Math.abs(n) < .005 ? 0 : n).toFixed(2);
const $ = id => document.getElementById(id);
const COLOR = { ice: '#7fe0ff', right: '#ffb067', centre: '#8fe3b0', muted: '#a5b3c2',
    ink: '#f0f1ef', line: '#293747', field: '#0b131c' };

function drawDiagram(canvas, turns, width, clockwise = true) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    const cx = w / 2, cy = h / 2 - 12;
    const wheel = 81;
    const rot = (clockwise ? 1 : -1) * turns * TAU;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = COLOR.field;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1c2b38'; ctx.lineWidth = 1;
    for (let x = cx % 36; x < w; x += 36) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = cy % 36; y < h; y += 36) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    const line = (x1,y1,x2,y2,color,weight=2) => {
        ctx.strokeStyle = color; ctx.lineWidth = weight;
        ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
    };
    const text = (value,x,y,color=COLOR.muted,size=14,align='center') => {
        ctx.font = '600 '+size+'px system-ui,sans-serif';
        ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';
        ctx.fillText(value,x,y);
    };
    const arrow = (x,y,angle,color,size=8) => {
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);
        ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-size,-size*.56);
        ctx.lineTo(-size,size*.56);ctx.closePath();ctx.fill();ctx.restore();
    };
    ctx.save();ctx.translate(cx,cy);
    ctx.strokeStyle=COLOR.line;ctx.lineWidth=2;ctx.setLineDash([6,7]);
    ctx.beginPath();ctx.arc(0,0,wheel,0,TAU);ctx.stroke();
    ctx.beginPath();ctx.arc(0,0,143,0,TAU);ctx.stroke();
    ctx.setLineDash([]);
    // The outer arc illustrates progress through the current revolution.
    const frac = turns >= FULL_SPINS ? 1 : turns % 1;
    if(frac > 0) {
        ctx.strokeStyle=COLOR.centre;ctx.lineWidth=4;ctx.beginPath();
        ctx.arc(0,0,143,-Math.PI/2,-Math.PI/2+(clockwise?1:-1)*frac*TAU,!clockwise);ctx.stroke();
    }
    line(0,-157,0,-131,COLOR.centre,2);
    ctx.rotate(rot);
    // Original technical schematic, not a dimensioned CAD representation.
    ctx.fillStyle='#233fb6';ctx.strokeStyle='#6580e2';ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(-71,57);ctx.lineTo(-78,-44);ctx.lineTo(-47,-87);
    ctx.lineTo(47,-87);ctx.lineTo(78,-44);ctx.lineTo(71,57);
    ctx.lineTo(53,78);ctx.lineTo(-53,78);ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle='#111a24';ctx.fillRect(-47,-50,94,51);
    ctx.strokeStyle='#53667a';ctx.strokeRect(-47,-50,94,51);
    ctx.fillStyle='#b9c8d4';ctx.fillRect(-16,-40,34,26);
    for(let i=0;i<7;i++){ctx.fillStyle='#d7b76a';ctx.fillRect(-43+i*13,-47,5,4);ctx.fillRect(-43+i*13,-8,5,4);}
    ctx.fillStyle='#242a39';ctx.fillRect(-39,14,78,25);
    ctx.fillStyle='#f3b966';ctx.fillRect(24,14,15,25);
    text('WALL.E',0,55,COLOR.ink,13);
    // Wheel rectangles and signed direction arrows.
    for (const [x,col,dir] of [[-wheel,COLOR.ice,clockwise?-1:1],[wheel,COLOR.right,clockwise?1:-1]]) {
        ctx.fillStyle='#10141a';ctx.fillRect(x-12,-32,24,64);
        ctx.strokeStyle=col;ctx.lineWidth=2;ctx.strokeRect(x-12,-32,24,64);
        for(let y=-23;y<32;y+=11)line(x-8,y,x+8,y,'#526477',1);
        const ax=x+(x<0?-32:32);
        line(ax,-33,ax,33,col,3);arrow(ax,dir*33,dir*Math.PI/2,col,12);
    }
    // Fixed axle distance rotates with the body; labels outside remain legible.
    line(-wheel,94,wheel,94,COLOR.ink,1.5);
    line(-wheel,38,-wheel,100,COLOR.muted,1);
    line(wheel,38,wheel,100,COLOR.muted,1);
    arrow(-wheel,94,Math.PI,COLOR.ink,8);arrow(wheel,94,0,COLOR.ink,8);
    ctx.restore();
    ctx.fillStyle=COLOR.centre;ctx.beginPath();ctx.arc(cx,cy,5,0,TAU);ctx.fill();
    text('Start heading',cx,16,COLOR.muted,12);
    text('b = '+fmt(width)+' mm',cx,h-22,COLOR.ink,19);
    text(clockwise?'Clockwise spin':'Counter-clockwise spin',14,h-22,COLOR.muted,12,'left');
    text('Schematic',w-14,h-22,COLOR.muted,12,'right');
}

function mount() {
    const form = $('calibration-form'), result = $('calibration-result');
    if (!form || !result || form.dataset.m6Mounted) return;
    form.dataset.m6Mounted = 'true';
    const message = $('calibration-message'), canvas = $('cal-diagram');
    let animation = 0, visualMode='geometry',visualWidth=INITIAL_TRACK;
    const stop = () => { if (animation) cancelAnimationFrame(animation); animation = 0; };
    function metrics(width) {
        $('cal-visual-width').textContent = fmt(width)+' mm';
        $('cal-quarter-l').textContent = fmt(Math.PI*width/4)+' mm';
        $('cal-quarter-r').textContent = fmt(Math.PI*width/4)+' mm';
    }
    function progress(turns, counts = null) {
        $('cal-progress').value = turns;
        $('cal-spins').textContent = Math.floor(turns + 1e-8)+' / '+FULL_SPINS;
        $('cal-live-left').textContent = counts ? String(counts.rawLeft) : '—';
        $('cal-live-right').textContent = counts ? String(counts.rawRight) : '—';
        document.dispatchEvent(new CustomEvent('m6:visual-calibration',{detail:{turns,counts,width:visualWidth,mode:visualMode,
            scales:visualMode==='synthetic'?[SCALE_L,SCALE_R]:[$('scale-left').valueAsNumber,$('scale-right').valueAsNumber]}}));
    }
    function reset() {
        stop(); visualMode='geometry';visualWidth=INITIAL_TRACK;result.hidden = true;
        message.textContent = 'Waiting for measurements.'; message.className = 'muted';
        $('cal-mode').textContent='Geometry diagram'; $('cal-mode').className='state-chip';
        $('cal-progress-label').textContent='Ten-spin illustration';
        $('cal-progress-note').textContent='The example animates synthetic counts. No live telemetry.';
        progress(0); metrics(INITIAL_TRACK); drawDiagram(canvas,0,INITIAL_TRACK);
    }
    function show(cal, synthetic) {
        for (const [id,value] of [['left-distance',cal.leftDistance],['right-distance',cal.rightDistance],
            ['track-result',cal.trackWidth],['track-difference',cal.difference]]) {
            $(id).textContent = fmt(value)+' mm';
        }
        metrics(cal.trackWidth);
        $('cal-angle-result').textContent=fmt(cal.actualAngleDeg)+'°';
        $('cal-ruler-result').textContent=cal.rulerWidth===null?'Not supplied':fmt(cal.rulerWidth)+' mm';
        $('cal-ruler-difference').textContent=cal.rulerDifference===null?'—':fmt(cal.rulerDifference)+' mm';
        $('cal-result-note').textContent = synthetic
            ? 'Calculated from synthetic encoder counts, not a robot measurement. This result is not logged or applied to the robot.'
            : 'Estimate from manually entered counts. Review the physical experiment before applying the value; nothing is saved automatically.';
        result.hidden=false;
    }
    form.addEventListener('submit', e => {
        e.preventDefault(); reset();
        try {
            if (!$('spin-confirm').checked) throw new Error('Confirm the independently measured ten-turn procedure first.');
            const rawLeft=$('ticks-left').valueAsNumber, rawRight=$('ticks-right').valueAsNumber;
            const cal=calculateTrackWidth(rawLeft, rawRight, $('scale-left').valueAsNumber, $('scale-right').valueAsNumber,
                $('cal-angle-error').value===''?0:$('cal-angle-error').valueAsNumber,
                $('cal-ruler-width').value===''?null:$('cal-ruler-width').valueAsNumber);
            show(cal,false);
            message.textContent='Track width estimate calculated from entered readings.';
            message.className='pass';
            $('cal-mode').textContent='Entered readings'; $('cal-mode').className='state-chip';
            $('cal-progress-label').textContent='Operator-confirmed ten-turn measurement';
            $('cal-progress-note').textContent='Final entered counts only; this is not a recorded motion trace.';
            visualMode='entered';visualWidth=cal.trackWidth;progress(FULL_SPINS,{rawLeft,rawRight});
            drawDiagram(canvas,0,cal.trackWidth,cal.leftDistance>0);
        } catch(e) { message.textContent=e.message; message.className='error'; }
    });
    form.addEventListener('input',reset);
    form.addEventListener('reset',reset);
    $('demo-calibration').addEventListener('click', () => {
        // Do not populate or confirm the physical form using fake measurements.
        stop(); form.reset();
        const counts=syntheticCounts(FULL_SPINS);
        const cal=calculateTrackWidth(counts.rawLeft,counts.rawRight,SCALE_L,SCALE_R);
        show(cal,true);
        message.textContent='Synthetic example only — not a physical measurement.';
        message.className='notice';
        $('cal-mode').textContent='Simulation only'; $('cal-mode').className='state-chip warning';
        $('cal-progress-label').textContent='Simulated rotations';
        $('cal-progress-note').textContent='Illustrated encoder counts, assuming ideal in-place motion.';
        visualMode='synthetic';visualWidth=cal.trackWidth;
        const paint=turns=>{
            progress(turns,syntheticCounts(turns));
            drawDiagram(canvas,turns,cal.trackWidth);
        };
        if(matchMedia('(prefers-reduced-motion: reduce)').matches) { paint(FULL_SPINS); return; }
        const start=performance.now(), duration=9000;
        paint(0);
        const step=now=>{
            const turns=FULL_SPINS*Math.min(1,Math.max(0,(now-start)/duration));
            paint(turns);
            if(turns<FULL_SPINS) animation=requestAnimationFrame(step); else animation=0;
        };
        animation=requestAnimationFrame(step);
    });
    reset();
}
if(typeof document !== 'undefined') mount();
