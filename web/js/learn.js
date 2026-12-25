// How the network learned: its reading of real sand at nineteen moments of training, replayed.
import { chart } from "./draw.js";
import { smooth } from "./beach.js";
const $ = (q) => document.querySelector(q),
  still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const g = await (await fetch("data/learning.json")).json(),
  all = new Uint8Array(await (await fetch("data/learning.bin")).arrayBuffer()),
  size = g.rows * g.cols,
  at = (step, beach) => all.subarray((step * g.beaches + beach) * size, (step * g.beaches + beach + 1) * size);
const last = g.steps.length - 1,
  show = $("#learn-now"),
  slide = $("#lesson"),
  curve = $("#curve");
slide.max = last;
for (let b = 0; b < g.beaches; b++) {
  chart($(`#truth-${b}`), Float32Array.from(at(last + 1, b), (v) => v * g.unit), null, g.rows, g.cols);
}
let t = still ? last : 0,
  held = false,
  shown = -1;
const seenBeaches = (s) => (s * 16).toLocaleString("en-US");
function paint() {
  const k = Math.min(last - 1, Math.floor(t)),
    f = smooth(0, 1, t - k),
    key = Math.round(t * 12);
  if (key === shown) return;
  shown = key;
  for (let b = 0; b < g.beaches; b++) {
    const p = at(k, b),
      q = at(k + 1, b);
    chart($(`#guess-${b}`), Float32Array.from(p, (v, n) => (v + (q[n] - v) * f) * g.unit), null, g.rows, g.cols);
  }
  const steps = g.steps[k] + (g.steps[k + 1] - g.steps[k]) * f,
    off = g.error[k] + (g.error[k + 1] - g.error[k]) * f;
  show.innerHTML = t < 0.05 ? `Before any training, it’s off by <b>${Math.round(off * 100)} cm</b>.` : `After <b>${seenBeaches(Math.round(steps))}</b> practice clips, it’s off by <b>${Math.round(off * 100)} cm</b>.`;
  slide.value = t;
  line(t);
}
function line(t) {
  const p = Math.min(2, devicePixelRatio || 1),
    w = curve.clientWidth,
    h = curve.clientHeight;
  if (!w) return;
  if (curve.width !== Math.round(w * p)) [curve.width, curve.height] = [Math.round(w * p), Math.round(h * p)];
  const c = curve.getContext("2d"),
    X = (k) => 6 + (k / last) * (w - 12),
    Y = (v) => h - 22 - (v / Math.max(...g.error)) * (h - 40);
  c.setTransform(p, 0, 0, p, 0, 0);
  c.clearRect(0, 0, w, h);
  c.fillStyle = "rgb(10 38 48 / .16)";
  c.fillRect(0, Y(0), w, 1.5);
  c.font = "14px Bricolage, sans-serif";
  c.fillStyle = "#41606a";
  c.fillText(`${Math.round(g.error[0] * 100)} cm off`, 6, Y(g.error[0]) - 12);
  c.textAlign = "right";
  c.fillText(`${Math.round(g.error[last] * 100)} cm`, w - 6, Y(g.error[last]) - 12);
  c.textAlign = "left";
  c.fillText("start", 6, h - 5);
  c.fillText("0", w - 12, Y(0) - 5);
  c.beginPath();
  g.error.forEach((v, k) => c.lineTo(X(k), Y(v)));
  c.strokeStyle = "rgb(10 38 48 / .25)";
  c.lineWidth = 2;
  c.lineJoin = "round";
  c.stroke();
  const k = Math.min(last - 1, Math.floor(t)),
    v = g.error[k] + (g.error[k + 1] - g.error[k]) * (t - k);
  c.beginPath();
  for (let n = 0; n <= k; n++) c.lineTo(X(n), Y(g.error[n]));
  c.lineTo(X(t), Y(v));
  c.strokeStyle = "#0a2630";
  c.lineWidth = 4;
  c.stroke();
  c.beginPath();
  c.arc(X(t), Y(v), 7, 0, 7);
  c.fillStyle = "#c62f16";
  c.fill();
}
let prev = 0,
  rest = 0,
  next = 0;
function run(now) {
  if (held) return;
  next = requestAnimationFrame(run);
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  if (t < last) t = Math.min(last, t + dt * 1.7);
  else if ((rest += dt) > 5) t = rest = 0;
  paint();
}
slide.oninput = () => {
  held = true;
  t = +slide.value;
  paint();
};
paint();
new ResizeObserver(() => line(t)).observe(curve);
if (!still)
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(next);
    if (!e.isIntersecting) return;
    prev = performance.now();
    next = requestAnimationFrame(run);
  }).observe($("#replay"));
