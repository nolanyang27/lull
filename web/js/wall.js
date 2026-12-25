// Every real seabed we tried, as a map you can flip between the survey and Lull's reading, sort, and look at closely.
import { clamp, smooth } from "./beach.js";
const $ = (q) => document.querySelector(q),
  still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const picture = (src) =>
  new Promise((done) => {
    const i = new Image();
    i.onload = () => done(i);
    i.src = src;
  });
const [d, sand, read] = await Promise.all([
  fetch("data/real.json").then((r) => r.json()),
  picture("data/real-sand.webp"),
  picture("data/real-read.webp"),
]);
const { cols, wide, high, places, list } = d,
  canvas = $("#wall"),
  c = canvas.getContext("2d"),
  cm = (v) => `${Math.round(v * 100)} cm`;
const tiles = list.map(([place, day, error, blind], k) => ({ k, place, day, error, blind, x: 0, y: 0, s: 0, X: 0, Y: 0, S: 0 }));
let W = 0,
  H = 0,
  ratio = 1,
  mode = "place",
  side = 1, // 0 shows the survey, 1 Lull's reading
  flip = 1,
  moved = still ? 1 : 0, // from the last arrangement to this one
  seen = false,
  over = null,
  labels = [],
  marks = [];

/** Where every tile goes. Returns how tall the picture has to be. */
function arrange() {
  labels = [];
  marks = [];
  const small = W < 640,
    head = 34;
  if (mode === "error") {
    const step = 0.05,
      bins = 17, // the last one takes everything from 80 cm up
      bw = W / bins,
      stacks = Array.from({ length: bins }, () => []);
    for (const t of [...tiles].sort((a, b) => a.error - b.error)) stacks[Math.min(bins - 1, Math.floor(t.error / step))].push(t);
    const tall = small ? 380 : 520,
      fullest = Math.max(...stacks.map((s) => s.length));
    let per = 1;
    while (Math.ceil(fullest / per) * ((bw * 0.92) / per) * 1.025 > tall) per++;
    const s = (bw * 0.92) / per;
    stacks.forEach((list, b) => {
      list.forEach((t, n) => {
        t.X = b * bw + (n % per) * s;
        t.Y = head + tall - (((n / per) | 0) + 1) * s * 1.025;
        t.S = s;
      });
      if (b % (small ? 4 : 2) === 0) labels.push([b === bins - 1 ? (small ? "80+" : "80 or more") : `${b * 5}`, b === bins - 1 ? W : b * bw, head + tall + 24, b === bins - 1 ? "right" : "left"]);
    });
    marks = [[d.scores.all.error, "Lull’s average"], [d.scores.all.no_video, "a guess with no video"]].map(([v, text], k) => ({
      x: (v / step) * bw,
      text: `${cm(v)}, ${text}`,
      top: k ? head + tall * 0.42 : head + tall * 0.2,
      foot: head + tall,
      color: k ? "rgb(246 241 232 / .8)" : "#ffc93c",
    }));
    labels.push(["cm of average depth error", 0, head + tall + 48]);
    return head + tall + 58;
  }
  const n = small ? 14 : W < 1000 ? 22 : 30,
    s = W / n;
  let y = 0;
  places.forEach((name, p) => {
    const mine = tiles.filter((t) => t.place === p);
    labels.push([name, 0, y + 22, "left", true]);
    y += head;
    mine.forEach((t, k) => {
      t.X = (k % n) * s;
      t.Y = y + ((k / n) | 0) * s * 1.025;
      t.S = s;
    });
    y += Math.ceil(mine.length / n) * s * 1.025 + 22;
  });
  return y;
}
function lay() {
  W = canvas.clientWidth;
  if (!W) return;
  for (const t of tiles) [t.x, t.y, t.s] = spot(t);
  H = arrange();
  canvas.style.height = `${H}px`;
  ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = W * ratio;
  canvas.height = H * ratio;
}
/** Where a tile is on its way from one arrangement to the next. */
function spot(t) {
  const late = (mode === "error" ? Math.min(1, t.error * 1.1) : t.k / tiles.length) * 0.45,
    q = smooth(late, late + 0.55, moved);
  return [t.x + (t.X - t.x) * q, t.y + (t.Y - t.y) * q, t.s + (t.S - t.s) * q];
}
let prev = 0,
  busy = false;
function draw(now) {
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;
  if (seen) moved = Math.min(1, moved + dt / 1.5);
  const turning = Math.abs(side - flip) > 0.001;
  if (turning) flip += clamp(side - flip, -dt / 1.1, dt / 1.1);
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, W, H);
  const fade = smooth(0.75, 1, moved);
  for (const t of tiles) {
    const [x, y, s] = spot(t);
    if (s < 1) continue;
    const sx = (t.k % cols) * wide,
      sy = ((t.k / cols) | 0) * high,
      g = s > 24 ? 2 : 1,
      a = s - g,
      b = s * 1.025 - g,
      // the flip sweeps across from the left
      f = smooth(0, 0.3, flip * 1.3 - (x / W) * 1);
    c.drawImage(sand, sx, sy, wide, high, x, y, a, b);
    if (f > 0) {
      c.globalAlpha = f;
      c.drawImage(read, sx, sy, wide, high, x, y, a, b);
      c.globalAlpha = 1;
    }
    if (over === t) {
      c.strokeStyle = "#ffc93c";
      c.lineWidth = 3;
      c.strokeRect(x - 1, y - 1, a + 2, b + 2);
    }
  }
  c.globalAlpha = fade;
  for (const [text, x, y, align = "left", strong] of labels) {
    c.font = `${strong ? 650 : 500} ${W < 640 ? 14 : 16}px Bricolage, sans-serif`;
    c.textAlign = align;
    c.fillStyle = strong ? "#f6f1e8" : "rgb(246 241 232 / .75)";
    c.fillText(text, x, y);
  }
  for (const m of marks) {
    c.fillStyle = m.color;
    c.fillRect(m.x - 1, m.top, 2, m.foot - m.top);
    c.font = `650 ${W < 640 ? 14 : 17}px Bricolage, sans-serif`;
    c.textAlign = m.x > W * 0.6 ? "right" : "left";
    c.fillText(m.text, m.x + (m.x > W * 0.6 ? 8 : -1), m.top - 10);
  }
  c.globalAlpha = 1;
  if (seen && (moved < 1 || turning)) requestAnimationFrame(draw);
  else busy = false;
}
function wake() {
  if (busy) return;
  busy = true;
  prev = performance.now();
  requestAnimationFrame(draw);
}
const day = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** The tile under the pointer, large, both ways round. */
function look(t) {
  if (!t || t === over) return;
  over = t;
  const at = [(t.k % cols) * wide, ((t.k / cols) | 0) * high];
  for (const [id, img] of [["#one-sand", sand], ["#one-read", read]]) {
    const k = $(id).getContext("2d");
    k.imageSmoothingQuality = "high";
    k.drawImage(img, ...at, wide, high, 0, 0, 240, 246);
  }
  $("#one").innerHTML =
    `<b>${places[t.place].split(",")[0]}</b>${t.day ? `, ${day.format(new Date(t.day + "T00:00Z"))}` : ""}. Lull is off by <b>${cm(t.error)}</b>. A guess from the waterline alone is off by ${cm(t.blind)}.`;
  wake();
}
const find = (e) => {
  const b = canvas.getBoundingClientRect(),
    x = e.clientX - b.left,
    y = e.clientY - b.top;
  return tiles.find((t) => x >= t.X && x < t.X + t.S && y >= t.Y && y < t.Y + t.S * 1.025);
};
canvas.addEventListener("pointermove", (e) => e.pointerType === "mouse" && look(find(e)));
canvas.addEventListener("click", (e) => look(find(e)));
canvas.addEventListener("keydown", (e) => {
  const [a, b] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [];
  if (a === undefined) return;
  e.preventDefault();
  // the nearest map that way
  const far = (t) => {
    const x = (t.X - over.X) / over.S,
      y = (t.Y - over.Y) / over.S,
      on = x * a + y * b;
    return on > 0.5 ? on + 3 * Math.abs(x * b + y * a) : Infinity;
  };
  const best = tiles.reduce((m, t) => (far(t) < far(m) ? t : m), over);
  if (far(best) < Infinity) look(best);
});
const press = (kind, value) =>
  document.querySelectorAll(`[data-${kind}]`).forEach((b) => b.setAttribute("aria-pressed", b.dataset[kind] === value));
for (const b of document.querySelectorAll("[data-sort]"))
  b.onclick = () => {
    if (mode === b.dataset.sort) return;
    for (const t of tiles) [t.x, t.y, t.s] = spot(t);
    mode = b.dataset.sort;
    moved = still ? 1 : 0;
    press("sort", mode);
    const from = tiles.map((t) => [t.x, t.y, t.s]);
    H = arrange();
    canvas.style.height = `${H}px`;
    canvas.height = H * ratio;
    tiles.forEach((t, k) => ([t.x, t.y, t.s] = from[k]));
    wake();
  };
let untouched = true;
function turn(to) {
  side = to === "read" ? 1 : 0;
  if (still) flip = side;
  press("side", to);
  wake();
}
for (const b of document.querySelectorAll("[data-side]"))
  b.onclick = () => {
    untouched = false;
    turn(b.dataset.side);
  };
let wideWas = 0;
new ResizeObserver(() => {
  if (canvas.clientWidth === wideWas) return;
  wideWas = canvas.clientWidth;
  lay();
  wake();
}).observe(canvas);
// the maps deal themselves out the first time they come into view, then turn into Lull's readings
side = flip = 0;
press("side", "sand");
new IntersectionObserver(([e]) => {
  const first = !moved && e.isIntersecting;
  seen = e.isIntersecting;
  if (first) {
    tiles.forEach((t) => ([t.x, t.y, t.s] = [W / 2, 0, 4]));
    setTimeout(() => untouched && turn("read"), 3200);
  }
  if (seen) wake();
}, { rootMargin: "-12% 0px" }).observe(canvas);
look(tiles.reduce((a, t) => (Math.abs(t.error - d.typical) < Math.abs(a.error - d.typical) ? t : a)));
document.fonts.ready.then(wake);
