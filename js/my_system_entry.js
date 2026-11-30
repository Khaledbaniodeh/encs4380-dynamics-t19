/* Visual entrance adapted from the user-approved my-system-demo.html.
 * Illustrative animation only; no hardware or measurement commands. */
(function () {
  "use strict";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const tau = Math.PI * 2;
  const clamp = value => Math.max(0, Math.min(1, value));
  const smooth = value => { const t = clamp(value); return t * t * (3 - 2 * t); };
  const ramp = (time, from, to) => clamp((time - from) / (to - from));
  let overlay = null, motor, light, art, fx, viewport;
  let active = false, frame = 0, fallback = 0, destination = "", started = 0;
  const TIME_SCALE = 1.45, COVERED = 1010;

  function resize() {
    if (!overlay) return;
    const width = innerWidth, height = innerHeight;
    const density = Math.min(devicePixelRatio || 1, 2);
    viewport = { width, height, x: width * .5, y: height * .5,
      scale: Math.min(width / 580, height / 510, 1.65) };
    for (const layer of [motor, light]) {
      layer.width = Math.round(width * density);
      layer.height = Math.round(height * density);
      layer.getContext("2d").setTransform(density, 0, 0, density, 0, 0);
    }
  }
function disk(ctx, x, y, radius, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, tau);
  ctx.fill();
}

function ring(ctx, x, y, radius, color, weight = 1, start = 0, end = tau) {
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.beginPath();
  ctx.arc(x, y, radius, start, end);
  ctx.stroke();
}

function linear(ctx, x1, y1, x2, y2, stops) {
  const gradient = ctx.createLinearGradient(x1, y1, x2, y2);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function radial(ctx, x, y, radius, stops) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

function drawShell(ctx) {
  const metal = linear(ctx, -105,-120, 92,137, [[0,"#9badad"],[.17,"#516468"],[.40,"#203438"],[.58,"#455a5d"],[.79,"#152429"],[1,"#48636a"]]);
  const body = linear(ctx, 0,-135, 0,135, [[0,"#77918f"],[.19,"#2d4749"],[.54,"#101c20"],[.87,"#25393e"],[1,"#122127"]]);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-56,-128); ctx.lineTo(0,-128);
  ctx.bezierCurveTo(75,-128,119,-75,119,0);
  ctx.bezierCurveTo(119,75,78,128,0,128);
  ctx.lineTo(-56,128); ctx.bezierCurveTo(-160,128,-171,-128,-56,-128);
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (let line = 0; line < 11; line++) {
    const y = -105 + line * 21;
    ctx.fillStyle = "#070f13a8"; ctx.fillRect(-161,y,161,8);
    ctx.fillStyle = "#a5c5bf4d"; ctx.fillRect(-159,y,157,1.4);
  }
  ctx.restore();
  disk(ctx, 0,0,128,metal);
  ring(ctx,0,0,127,"#adc5c4",1.1,3.48,5.43);
  ring(ctx,0,0,126,"#060e12",2,0,2.4);
  disk(ctx,0,0,119,"#111f23");
  disk(ctx,0,0,117,metal);
  for (let radius = 101; radius <= 116; radius += 2.1) ring(ctx,0,0,radius,"#cedddd2c",.7);
  ring(ctx,0,0,103,"#111f22",2);
  disk(ctx,0,0,94,"#16282e");
  ring(ctx,0,0,93,"#899e9e",1.5,3.14,5.62);
  disk(ctx,0,0,88,"#070f14");
  ring(ctx,0,0,87,"#477177",1,0,2.88);
  for (let i = 0; i < 6; i++) {
    const theta = i * tau / 6 + .16, x = 110 * Math.cos(theta), y = 110 * Math.sin(theta);
    disk(ctx,x,y,5.6,"#0e1e21");
    disk(ctx,x,y,4.6,linear(ctx,x,y-4,x,y+4,[[0,"#b0c0c0"],[.42,"#687f82"],[1,"#223439"]]));
    ctx.save(); ctx.translate(x,y); ctx.rotate(theta);
    ctx.fillStyle = "#18272b"; ctx.fillRect(-2.7,-.7,5.4,1.4);
    ctx.restore();
  }
}

function drawRotor(ctx, rotation, energy) {
  ctx.save();
  ctx.rotate(rotation);
  disk(ctx,0,0,82,radial(ctx,0,0,83,[[0,"#213439"],[.6,"#142830"],[1,"#080e12"]]));
  const blade = linear(ctx, -40,-73,36,-12,[[0,"#a6ceca"],[.23,"#557676"],[.53,"#274950"],[1,"#16282d"]]);
  for (let i = 0; i < 11; i++) {
    ctx.rotate(tau / 11);
    ctx.beginPath(); ctx.moveTo(-10,-18);
    ctx.bezierCurveTo(-5,-40,-30,-57,-23,-77);
    ctx.quadraticCurveTo(-4,-82,14,-77);
    ctx.bezierCurveTo(8,-54,27,-39,13,-16);
    ctx.closePath(); ctx.fillStyle = blade; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-10,-18); ctx.bezierCurveTo(-5,-40,-30,-57,-23,-77);
    ctx.strokeStyle = "#a2d5cc80"; ctx.lineWidth = 1.1; ctx.stroke();
  }
  disk(ctx,0,0,27,linear(ctx,-20,-23,18,27,[[0,"#d4e7e2"],[.24,"#6f9292"],[.49,"#273b42"],[.74,"#55737a"],[1,"#182d33"]]));
  ring(ctx,0,0,22,"#93b6b3",.9);
  disk(ctx,0,0,14,"#13292d");
  disk(ctx,0,0,8,radial(ctx,0,0,8,[[0,"#78bfae"],[1,"#294945"]]));
  ctx.restore();
  if (energy > 0) {
    ctx.save();
    ctx.globalAlpha = energy;
    for (const radius of [49,54,60,69,73,77,81]) {
      ring(ctx,0,0,radius,"#a2f3e639",radius === 77 ? 3 : 1.4,rotation * .55 + radius,rotation * .55 + radius + 3.5);
    }
    ring(ctx,0,0,84,"#73f3d48e",1.8,rotation,rotation + 3.8);
    ctx.restore();
  }
}

const fractures = [
  [0, [[70,-46],[80,-53],[89,-49],[96,-64],[104,-74],[106,-95],[116,-102]]],
  [.11, [[96,-64],[108,-62],[116,-70],[129,-69],[136,-77]]],
  [.35, [[104,-74],[99,-86],[101,-96],[95,-108]]],
  [.12, [[77,41],[84,49],[98,47],[102,60],[115,65],[120,79]]],
  [.29, [[102,60],[99,73],[107,79],[104,91]]],
  [.43, [[115,65],[126,62],[134,70]]],
  [.23, [[-65,58],[-74,65],[-84,59],[-95,68],[-104,63],[-115,73],[-130,76]]],
  [.40, [[-95,68],[-91,84],[-99,90],[-102,108]]],
  [.32, [[-84,-24],[-96,-24],[-101,-33],[-113,-31],[-117,-44],[-128,-48]]],
  [.52, [[-113,-31],[-121,-22],[-129,-19]]],
  [.47, [[-16,85],[-10,95],[-18,103],[-12,115],[-20,130]]]
];

function traceCrack(ctx, points, amount) {
  const steps = amount * (points.length - 1);
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) {
    const step = clamp(steps - i + 1);
    if (step <= 0) break;
    const [x,y] = points[i - 1];
    ctx.lineTo(x + (points[i][0] - x) * step, y + (points[i][1] - y) * step);
  }
}

function drawCracks(ctx, time) {
  const progress = ramp(time, 280, 755);
  if (!progress) return;
  ctx.save();
  ctx.beginPath(); ctx.arc(0,0,128,0,tau); ctx.clip();
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  for (const [delay, points] of fractures) {
    const amount = smooth((progress - delay) / .42);
    if (!amount) continue;
    traceCrack(ctx, points, amount);
    ctx.strokeStyle = "#071d20"; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = "#63ffe57a"; ctx.lineWidth = 3.9;
    ctx.shadowColor = "#63ffd9"; ctx.shadowBlur = 15; ctx.stroke();
    ctx.shadowBlur = 0; ctx.strokeStyle = "#e6fff7"; ctx.lineWidth = 1.45; ctx.stroke();
  }
  ctx.restore();
}

function backdrop(ctx, x, y, scale, width, height) {
  ctx.save();
  ctx.strokeStyle = "#779f9c19"; ctx.lineWidth = 1;
  const spacing = Math.max(25, scale * 36);
  ctx.beginPath();
  for (let col = x % spacing; col < width; col += spacing) { ctx.moveTo(col,0); ctx.lineTo(col,height); }
  for (let row = y % spacing; row < height; row += spacing) { ctx.moveTo(0,row); ctx.lineTo(width,row); }
  ctx.stroke();
  ctx.globalCompositeOperation = "destination-in";
  disk(ctx,x,y,Math.min(width*.64,height*.57),radial(ctx,x,y,Math.min(width*.64,height*.57),[[0,"#fff"],[.25,"#fff"],[1,"#fff0"]]));
  ctx.restore();
}

function drawMotor(time, rotation) {
  const {x,y,scale,width,height} = viewport;
  art.clearRect(0,0,width,height);
  if (time >= 1010) return;
  backdrop(art,x,y,scale,width,height);
  art.save();
  const zoom = 1 + .30 * smooth(ramp(time,0,940));
  const stress = smooth(ramp(time,235,590));
  art.translate(x,y);
  art.scale(scale * zoom,scale * zoom);
  disk(art,0,0,210,radial(art,0,0,210,[[0,"#52ebc929"],[.47,"#43d9be10"],[1,"#47e9c600"]]));
  for (const radius of [145,160,190]) ring(art,0,0,radius,"#83d9cb28",.8);
  ring(art,0,0,160,"#83d9cb77",1.6,-.85,-.32);
  ring(art,0,0,160,"#83d9cb77",1.6,1.78,2.2);
  art.translate(stress * Math.sin(time*.083) * 1.6,stress * Math.sin(time*.059) * 1.05);
  art.rotate(-.15);
  art.scale(.91,1);
  drawShell(art);
  drawRotor(art,rotation,stress);
  drawCracks(art,time);
  art.restore();
}

function drawLight(time, gentle) {
  const {x,y,width,height,scale} = viewport;
  fx.clearRect(0,0,width,height);
  if (time < 0) return;
  if (gentle) {
    const alpha = time < 155 ? smooth(time / 155) : 1 - smooth(ramp(time,155,335));
    fx.fillStyle = "rgba(12,26,30," + alpha + ")";
    fx.fillRect(0,0,width,height);
    return;
  }
  if (time < 430 || time >= 1490) return;
  if (time < 1010) {
    const buildup = smooth(ramp(time,430,875));
    const spread = Math.pow(ramp(time,720,1010), 2.05);
    const corner = Math.hypot(Math.max(x,width-x),Math.max(y,height-y));
    const radius = 185 * scale + corner * 5.2 * spread;
    disk(fx,x,y,radius,radial(fx,x,y,radius,[[0,"rgba(231,255,248,"+ (.82*buildup) +")"],[.15,"rgba(165,255,234,"+ (.65*buildup) +")"],[.40,"rgba(119,249,224,"+ (.27*buildup) +")"],[1,"#a5ffe600"]]));
    const sparkLift = smooth(ramp(time,560,765)) * (1 - smooth(ramp(time,885,995)));
    fx.save();
    fx.translate(x,y); fx.scale(scale,scale);
    fx.globalAlpha = sparkLift;
    for (let i = 0; i < 17; i++) {
      const direction = i * 2.39996;
      const distance = 110 + ramp(time,560,960) * (36 + (i*91 % 87));
      const sx = Math.cos(direction) * distance, sy = Math.sin(direction) * distance;
      disk(fx,sx,sy,i % 3 === 0 ? 1.6 : .9,"#c6ffeb");
    }
    fx.restore();
    const full = smooth(ramp(time,825,1010));
    fx.fillStyle = "rgba(224,251,246," + full + ")";
    fx.fillRect(0,0,width,height);
    return;
  }
  const withdrawal = 1 - smooth(ramp(time,1025,1490));
  fx.fillStyle = "rgba(224,251,246," + withdrawal + ")";
  fx.fillRect(0,0,width,height);
}


  function reset() {
    cancelAnimationFrame(frame);
    clearTimeout(fallback);
    if (overlay) overlay.remove();
    overlay = null;
    active = false;
    document.documentElement.classList.remove("ms-entering");
  }

  function navigate() {
    if (!active) return;
    cancelAnimationFrame(frame);
    clearTimeout(fallback);
    // Hold full coverage while the real document loads.
    overlay.classList.add("ms-entry-covered");
    location.assign(destination);
  }

  function tick(now) {
    if (!active) return;
    try {
      const time = (now - started) / TIME_SCALE;
      if (time >= COVERED) { navigate(); return; }
      drawMotor(time, .6 + time * .00145 + Math.pow(time / 1000, 2) * 55);
      drawLight(time, false);
      frame = requestAnimationFrame(tick);
    } catch (_) { navigate(); }
  }

  document.addEventListener("click", event => {
    const link = event.target.closest && event.target.closest("a[href]");
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey ||
        event.ctrlKey || event.shiftKey || event.altKey || link.hasAttribute("download") ||
        (link.target && link.target.toLowerCase() !== "_self")) return;
    const url = new URL(link.href, location.href);
    const target = new URL("my-system.html", location.href);
    if (url.origin !== target.origin || url.pathname !== target.pathname) return;
    if (active) { event.preventDefault(); return; }
    if (reduced.matches || document.documentElement.classList.contains("paused")) return;
    try {
      overlay = document.createElement("div");
      overlay.className = "ms-entry-overlay";
      overlay.setAttribute("aria-hidden", "true");
      motor = document.createElement("canvas");
      light = document.createElement("canvas");
      art = motor.getContext("2d"); fx = light.getContext("2d");
      if (!art || !fx) { reset(); return; }
      overlay.append(motor, light);
      document.body.append(overlay);
      resize();
    } catch (_) { reset(); return; }
    event.preventDefault();
    active = true;
    destination = url.href;
    document.documentElement.classList.add("ms-entering");
    started = performance.now();
    // Timer is independent of animation frames; failure never strands navigation.
    fallback = setTimeout(navigate, 2400);
    frame = requestAnimationFrame(tick);
  });
  addEventListener("resize", resize);
  addEventListener("pageshow", reset); // Includes browser Back / forward-cache restoration.
  addEventListener("pagehide", () => {
    active = false; // A cached homepage must not navigate again on Back.
    cancelAnimationFrame(frame); clearTimeout(fallback);
  });
  document.addEventListener("visibilitychange", () => { if (active && document.hidden) navigate(); });
  document.addEventListener("keydown", event => {
    if (!active) return;
    if (event.key === "Escape") { event.preventDefault(); navigate(); }
    else if (event.key === "Tab") event.preventDefault();
  });
})();
