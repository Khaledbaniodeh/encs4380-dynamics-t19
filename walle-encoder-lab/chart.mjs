export const LEFT = '#79def7', RIGHT = '#ffb56b';
export function chart(canvas, traces, options = {}) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#0e1822';
  ctx.fillRect(0, 0, w, h);
  ctx.font = '12px system-ui';
  ctx.fillStyle = '#ecf3fa';
  const x0 = options.digital ? 58 : 62, x1 = w - 16, y0 = 48, y1 = h - 40;
  if (x1 <= x0 || y1 <= y0) return;
  ctx.fillText(options.title || '', 12, 20);
  const points = traces.flatMap(t => t.points).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!points.length) {
    ctx.fillStyle = '#a9bbc9';
    ctx.fillText('Waiting for measurements', 14, 53);
    return;
  }
  let loX = Infinity, hiX = -Infinity, loY = Infinity, hiY = -Infinity;
  for (const [x, y] of points) {
    loX = Math.min(x, loX); hiX = Math.max(x, hiX);
    loY = Math.min(y, loY); hiY = Math.max(y, hiY);
  }
  if (options.x) [loX, hiX] = options.x;
  if (options.digital) [loY, hiY] = [-0.5, traces.length * 1.65 - 0.35];
  if (loX === hiX) { loX -= 1; hiX += 1; }
  if (loY === hiY) { loY -= 1; hiY += 1; }
  if (options.equal) {
    const ratio = (x1 - x0) / (y1 - y0);
    const adjustX = Math.max(0, ((hiY-loY)*ratio - (hiX-loX))/2);
    const adjustY = Math.max(0, ((hiX-loX)/ratio - (hiY-loY))/2);
    loX -= adjustX; hiX += adjustX;
    loY -= adjustY; hiY += adjustY;
  }
  const px = x => x0 + (x-loX) / (hiX-loX) * (x1-x0);
  const py = y => y1 - (y-loY) / (hiY-loY) * (y1-y0);
  const mark = (x, y, a, b) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(a, b); ctx.stroke(); };
  ctx.strokeStyle = '#2b3c4a';
  ctx.fillStyle = '#a9bbc9';
  const steps = w < 400 ? 4 : 6;
  const fmt = n => Number(n.toPrecision(4)).toString();
  for (let i = 0; i <= steps; i++) {
    const x = loX + (hiX-loX)*i/steps, xx = px(x);
    mark(xx, y0, xx, y1);
    ctx.textAlign = i === steps ? 'right' : i === 0 ? 'left' : 'center';
    ctx.fillText(fmt(x), xx, y1 + 15);
  }
  ctx.textAlign = 'right';
  if (!options.digital) for (let i = 0; i <= 4; i++) {
    const y = loY + (hiY-loY)*i/4, yy = py(y);
    mark(x0, yy, x1, yy);
    ctx.fillText(fmt(y), x0 - 5, yy + 4);
  }
  ctx.textAlign = 'left';
  ctx.fillText(options.xLabel || '', x0, h - 7);
  const lane = i => (traces.length-i-1)*1.65;
  if (options.digital) traces.forEach((trace, i) => ctx.fillText(trace.name, 7, py(lane(i)) + 4));
  else if (traces.length > 1) {
    let left = x0;
    traces.forEach(trace => {
      ctx.fillStyle = trace.color;
      ctx.fillText(trace.name, left, 38);
      left += ctx.measureText(trace.name).width + 12;
    });
  }
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0-1, x1-x0 + 1, y1-y0 + 2); ctx.clip();
  traces.forEach((trace, i) => {
    ctx.strokeStyle = ctx.fillStyle = trace.color;
    ctx.setLineDash(trace.dashed ? [4, 3] : []);
    ctx.lineWidth = 1.7;
    let last = null;
    ctx.beginPath();
    for (const [x, y] of trace.points) {
      if (!Number.isFinite(y)) { last = null; continue; }
      const xPos = px(x), yPos = py(options.digital ? y + lane(i) : y);
      if (last == null) ctx.moveTo(xPos, yPos);
      else {
        if (options.digital) ctx.lineTo(xPos, last);
        ctx.lineTo(xPos, yPos);
      }
      last = yPos;
    }
    ctx.stroke();
    if (!options.digital && (points.length < 30 || options.markers)) for (const [x, y] of trace.points) {
      if (!Number.isFinite(y)) continue;
      ctx.beginPath(); ctx.arc(px(x), py(y), 2.8, 0, 2*Math.PI); ctx.fill();
    }
  });
  ctx.restore();
}
