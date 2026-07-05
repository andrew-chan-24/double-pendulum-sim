const canvas = document.getElementById("simCanvas");
const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });

// ===== Performance-first canvas sizing =====
// Force DPR=1 for speed (huge perf win on retina displays)
const DPR = 1;
const LOGICAL_W = 1100;
const LOGICAL_H = 760;

canvas.width = Math.floor(LOGICAL_W * DPR);
canvas.height = Math.floor(LOGICAL_H * DPR);

const W = canvas.width;
const H = canvas.height;
const origin = { x: W * 0.5, y: H * 0.18 };

// Offscreen canvas for persistent trails (cheap incremental drawing)
const trailCanvas = document.createElement("canvas");
trailCanvas.width = W;
trailCanvas.height = H;
const trailCtx = trailCanvas.getContext("2d", { alpha: true, desynchronized: true });

// UI
const ui = {
  l1: byId("l1"), l2: byId("l2"), m1: byId("m1"), m2: byId("m2"), g: byId("g"), speed: byId("speed"),
  l1Val: byId("l1Val"), l2Val: byId("l2Val"), m1Val: byId("m1Val"), m2Val: byId("m2Val"), gVal: byId("gVal"), speedVal: byId("speedVal"),
  startStopBtn: byId("startStopBtn"), resetBtn: byId("resetBtn")
};

function byId(id){ return document.getElementById(id); }

const p = {
  l1: +ui.l1.value,
  l2: +ui.l2.value,
  m1: +ui.m1.value,
  m2: +ui.m2.value,
  g: +ui.g.value,
  speed: +ui.speed.value
};

let s = {
  a1: Math.PI * 0.88,
  a2: Math.PI * 0.56,
  w1: 0,
  w2: 0
};
let initial = { ...s };

let running = false;
let dragging = null;

// ===== Fast physics loop =====
const FIXED_DT = 1 / 120;  // smaller dt, smoother/faster temporal progression
const MAX_STEPS = 20;      // allow catch-up if frame drops
const MAX_FRAME = 1 / 8;
let lastTime = 0;
let accumulator = 0;
let simTime = 0;

// ===== Trail timing =====
const TRAIL_SECONDS = 5;
const FADE_INTERVAL = 1 / 30;  // trail fading at 30 Hz
const DOT_INTERVAL = 1 / 60;   // trail point stamping at 60 Hz
let fadeAcc = 0;
let dotAcc = 0;

// Keep last positions for incremental trail drawing
let prevX1 = null, prevY1 = null, prevX2 = null, prevY2 = null;

function refreshOutputs(){
  ui.l1Val.value = `${p.l1.toFixed(0)} px`;
  ui.l2Val.value = `${p.l2.toFixed(0)} px`;
  ui.m1Val.value = p.m1.toFixed(1);
  ui.m2Val.value = p.m2.toFixed(1);
  ui.gVal.value = p.g.toFixed(2);
  ui.speedVal.value = `${p.speed.toFixed(1)}x`;
}

function positions(st = s){
  const sa1 = Math.sin(st.a1), ca1 = Math.cos(st.a1);
  const sa2 = Math.sin(st.a2), ca2 = Math.cos(st.a2);

  const x1 = origin.x + p.l1 * sa1;
  const y1 = origin.y + p.l1 * ca1;
  const x2 = x1 + p.l2 * sa2;
  const y2 = y1 + p.l2 * ca2;
  return { x1, y1, x2, y2 };
}

// Angular accelerations (same physics)
function accelerations(st){
  const { a1, a2, w1, w2 } = st;
  const { l1, l2, m1, m2, g } = p;
  const delta = a1 - a2;
  const c2d = Math.cos(2*a1 - 2*a2);

  const den1 = l1 * (2*m1 + m2 - m2*c2d);
  const den2 = l2 * (2*m1 + m2 - m2*c2d);

  const a1dd = (
    -g*(2*m1 + m2)*Math.sin(a1)
    -m2*g*Math.sin(a1 - 2*a2)
    -2*Math.sin(delta)*m2*(w2*w2*l2 + w1*w1*l1*Math.cos(delta))
  ) / den1;

  const a2dd = (
    2*Math.sin(delta)*(
      w1*w1*l1*(m1+m2)
      + g*(m1+m2)*Math.cos(a1)
      + w2*w2*l2*m2*Math.cos(delta)
    )
  ) / den2;

  return { a1dd, a2dd };
}

// Semi-implicit Euler: much cheaper than RK4
function stepFast(dt){
  const { a1dd, a2dd } = accelerations(s);
  s.w1 += a1dd * dt;
  s.w2 += a2dd * dt;
  s.a1 += s.w1 * dt;
  s.a2 += s.w2 * dt;
}

function clearTrail(){
  trailCtx.clearRect(0, 0, W, H);
  prevX1 = prevY1 = prevX2 = prevY2 = null;
}

function fadeTrailOnce(){
  // Remove approx 1/TRAIL_SECONDS of trail per second.
  // Alpha tuned experimentally for visible ~5s persistence.
  trailCtx.save();
  trailCtx.globalCompositeOperation = "destination-out";
  trailCtx.fillStyle = "rgba(0,0,0,0.07)";
  trailCtx.fillRect(0, 0, W, H);
  trailCtx.restore();
}

function stampTrail(){
  const { x1, y1, x2, y2 } = positions();

  // Mass 1 trail
  trailCtx.strokeStyle = "#38bdf8";
  trailCtx.lineWidth = 2;
  trailCtx.globalAlpha = 0.8;
  trailCtx.beginPath();
  if (prevX1 == null) trailCtx.moveTo(x1, y1);
  else trailCtx.moveTo(prevX1, prevY1);
  trailCtx.lineTo(x1, y1);
  trailCtx.stroke();

  // Mass 2 trail
  trailCtx.strokeStyle = "#f59e0b";
  trailCtx.lineWidth = 2;
  trailCtx.globalAlpha = 0.8;
  trailCtx.beginPath();
  if (prevX2 == null) trailCtx.moveTo(x2, y2);
  else trailCtx.moveTo(prevX2, prevY2);
  trailCtx.lineTo(x2, y2);
  trailCtx.stroke();

  trailCtx.globalAlpha = 1;
  prevX1 = x1; prevY1 = y1; prevX2 = x2; prevY2 = y2;
}

function draw(){
  // Background
  ctx.fillStyle = "#020617";
  ctx.fillRect(0, 0, W, H);

  // Trails (single blit)
  ctx.drawImage(trailCanvas, 0, 0);

  const { x1, y1, x2, y2 } = positions();

  // Rods
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(origin.x, origin.y);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Pivot
  ctx.fillStyle = "#e5e7eb";
  circle(ctx, origin.x, origin.y, 4);

  // Masses
  const r1 = 8 + p.m1 * 3.2;
  const r2 = 8 + p.m2 * 3.2;
  ctx.fillStyle = "#38bdf8"; circle(ctx, x1, y1, r1);
  ctx.fillStyle = "#f59e0b"; circle(ctx, x2, y2, r2);
}

function circle(c, x, y, r){
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

function animate(ms){
  const now = ms * 0.001;
  if (!lastTime) lastTime = now;
  let frame = now - lastTime;
  lastTime = now;
  if (frame > MAX_FRAME) frame = MAX_FRAME;

  if (running){
    accumulator += frame * p.speed;

    let steps = 0;
    while (accumulator >= FIXED_DT && steps < MAX_STEPS){
      stepFast(FIXED_DT);
      simTime += FIXED_DT;
      fadeAcc += FIXED_DT;
      dotAcc += FIXED_DT;

      if (fadeAcc >= FADE_INTERVAL){
        fadeTrailOnce();
        fadeAcc = 0;
      }
      if (dotAcc >= DOT_INTERVAL){
        stampTrail();
        dotAcc = 0;
      }

      accumulator -= FIXED_DT;
      steps++;
    }
  }

  draw();
  requestAnimationFrame(animate);
}

// UI bindings
["l1","l2","m1","m2","g","speed"].forEach((k) => {
  ui[k].addEventListener("input", () => {
    p[k] = +ui[k].value;
    refreshOutputs();
    if (!running) draw();
  });
});

ui.startStopBtn.addEventListener("click", () => {
  running = !running;
  ui.startStopBtn.textContent = running ? "Stop" : "Start";
});

ui.resetBtn.addEventListener("click", () => {
  running = false;
  ui.startStopBtn.textContent = "Start";
  s = { ...initial, w1: 0, w2: 0 };
  accumulator = 0;
  simTime = 0;
  fadeAcc = 0;
  dotAcc = 0;
  clearTrail();
  stampTrail();
  draw();
});

// Dragging when paused
canvas.addEventListener("pointerdown", (e) => {
  if (running) return;
  const m = pointer(e);
  const pos = positions();
  const r1 = 8 + p.m1 * 3.2;
  const r2 = 8 + p.m2 * 3.2;

  if (dist(m.x, m.y, pos.x2, pos.y2) <= r2 + 10) dragging = "m2";
  else if (dist(m.x, m.y, pos.x1, pos.y1) <= r1 + 10) dragging = "m1";

  if (dragging) canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e) => {
  if (!dragging || running) return;
  const m = pointer(e);

  if (dragging === "m1"){
    const dx = m.x - origin.x;
    const dy = m.y - origin.y;
    s.a1 = Math.atan2(dx, dy);
  } else {
    const pos = positions();
    const dx = m.x - pos.x1;
    const dy = m.y - pos.y1;
    s.a2 = Math.atan2(dx, dy);
  }

  s.w1 = 0; s.w2 = 0;
  initial = { ...s };

  simTime = 0;
  fadeAcc = 0;
  dotAcc = 0;
  clearTrail();
  stampTrail();
  draw();
});

canvas.addEventListener("pointerup", stopDrag);
canvas.addEventListener("pointercancel", stopDrag);

function stopDrag(e){
  dragging = null;
  if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
}

function pointer(e){
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (canvas.width / r.width),
    y: (e.clientY - r.top) * (canvas.height / r.height)
  };
}
function dist(x1,y1,x2,y2){ return Math.hypot(x1-x2, y1-y2); }

// init
refreshOutputs();
clearTrail();
stampTrail();
draw();
requestAnimationFrame(animate);