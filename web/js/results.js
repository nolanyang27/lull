// The real beach on video. The film plays, a worker reads it about four minutes at a time, and each reading is averaged
// with the ones before and scored against the survey made that day.
import { clamp } from "./beach.js";
import { RAMP, colour } from "./tint.js";
import { score, TALL, WIDE, LONG } from "./tower.js";
const $ = (q) => document.querySelector(q),
  still = matchMedia("(prefers-reduced-motion: reduce)").matches,
  json = async (f) => (await fetch(`data/${f}.json`)).json();
const [{ duck: d }, live] = await Promise.all([json("results"), json("duck/live")]);
$(".key i").style.background = `linear-gradient(90deg, ${RAMP.map(([d, c]) => `rgb(${c}) ${(d / 7) * 100}%`)})`;
// the maps show one kilometre of beach: rows 12 to 96 and columns 50 to 150 of Lull's grid
const TOP = 12,
  LEFT = 50,
  G = 6,
  NONE = -9999;
let at = 20;
d.stored = d.lull;
d.lull = new Array(d.rows * d.cols).fill(NONE); // until the browser has read something

// ---- the maps ----
function paint(a) {
  const base = new ImageData(d.cols * G, d.rows * G);
  for (let i = 0; i < base.height; i++)
    for (let j = 0; j < base.width; j++) {
      const y = clamp((i + 0.5) / G - 0.5, 0, d.rows - 1.001),
        z = clamp((j + 0.5) / G - 0.5, 0, d.cols - 1.001),
        n = (y | 0) * d.cols + (z | 0),
        u = y % 1,
        w = z % 1,
        four = [a[n], a[n + 1], a[n + d.cols], a[n + d.cols + 1]],
        h = ((four[0] * (1 - w) + four[1] * w) * (1 - u) + (four[2] * (1 - w) + four[3] * w) * u) / 100,
        line = h > 0.3 && Math.abs((((h % 1) + 1) % 1) - 0.5) > 0.47 ? 34 : 0;
      base.data.set(four.includes(NONE) ? [12, 18, 21, 255] : [...colour(h).map((t) => t + line), 255], (i * base.width + j) * 4);
    }
  return base;
}
const strips = {};
for (const c of document.querySelectorAll("[data-strip]")) {
  const x = c.getContext("2d");
  c.width = d.cols * G;
  c.height = d.rows * G;
  const s = (strips[c.dataset.strip] = { c, x, base: null, sweep: 1, old: null });
  s.draw = () => {
    if (s.base) x.putImageData(s.sweep < 1 && s.old ? s.old : s.base, 0, 0);
    if (s.base && s.sweep < 1) {
      const y = Math.round(s.sweep * c.height);
      if (!s.old) x.clearRect(0, 0, c.width, c.height);
      x.putImageData(s.base, 0, 0, 0, 0, c.width, y);
      x.fillStyle = "#ffc93c";
      x.fillRect(0, y - 2, c.width, 4);
    }
    mark(x, c.height);
  };
  const move = (e) => {
    if (e.type === "pointermove" && !e.buttons && e.pointerType !== "mouse") return;
    const b = c.getBoundingClientRect();
    set(Math.round(clamp((e.clientX - b.left) / b.width) * (d.cols - 1)));
  };
  c.addEventListener("pointermove", move);
  c.addEventListener("pointerdown", (e) => (c.setPointerCapture(e.pointerId), move(e)));
}
/** Where the slice underneath is cut. */
function mark(x, h) {
  x.fillStyle = "rgb(255 201 60 / .8)";
  x.fillRect((at + 0.5) * G - 1, 0, 2, h);
}
strips.survey.base = paint(d.survey);

// ---- the film ----
const small = document.createElement("canvas"),
  pen = small.getContext("2d"),
  shot = new ImageData((small.width = d.cols), (small.height = d.rows));
const from = new Int32Array(d.rows * d.cols), // which of the film's pixels each spot on the map shows
  usual = new Float32Array(d.rows * d.cols);
let film = null,
  strong = 1,
  seen = false;
function load(f) {
  film = f;
  strips.frame.c.classList.remove("wait");
  let sum = 0;
  for (let i = 0; i < d.rows; i++)
    for (let j = 0; j < d.cols; j++) {
      const n = Math.min(TALL - 1, i + TOP) * WIDE + j + LEFT,
        q = i * d.cols + j;
      // where two cameras meet a few pixels are blank, so show the one beside them
      const m = (from[q] = [0, 1, -1, 2, -2, 3, -3].map((k) => n + k).find((m) => f[m] || f[m + 100 * TALL * WIDE]) ?? n);
      let one = 0,
        two = 0;
      for (let t = 0; t < 256; t += 4) {
        const v = f[t * TALL * WIDE + m];
        one += v / 64;
        two += (v * v) / 64;
      }
      usual[q] = one;
      sum += Math.sqrt(Math.max(0, two - one * one)) / usual.length;
    }
  strong = 34 / sum; // the waves are faint in a gray November sea, so they are drawn stronger
}
function play(now) {
  if (!film) return;
  const s = strips.frame,
    f = still ? 0 : ((now / 1000) * 16) % LONG,
    a = (f | 0) * TALL * WIDE,
    b = (((f | 0) + 1) % LONG) * TALL * WIDE,
    k = f % 1;
  for (let i = 0; i < d.rows; i++)
    for (let j = 0; j < d.cols; j++) {
      const n = from[i * d.cols + j],
        u = usual[i * d.cols + j],
        v = 46 + u * 0.55 + (film[a + n] * (1 - k) + film[b + n] * k - u) * strong,
        q = (i * d.cols + j) * 4;
      shot.data[q] = shot.data[q + 1] = shot.data[q + 2] = v;
      shot.data[q + 3] = 255;
    }
  pen.putImageData(shot, 0, 0);
  s.x.imageSmoothingQuality = "high";
  s.x.drawImage(small, 0, 0, s.c.width, s.c.height);
  mark(s.x, s.c.height);
}

// ---- reading it ----
const worker = new Worker(new URL("./tower-worker.js", import.meta.url), { type: "module" }),
  cm = (v) => `${Math.round(v * 100)} cm`,
  MINUTES = [4, 9, 13, 17],
  told = [], // the average depths after each piece
  errors = [];
let sum = null,
  busy = false,
  want = 1, // how many of the four pieces to read
  stop = false;
function next() {
  if (busy || errors.length >= want || stop) return;
  busy = true;
  now();
  worker.postMessage(errors.length);
}
worker.onmessage = ({ data: m }) => {
  if (m.error) {
    console.error(m.error);
    stop = true;
    busy = false;
    const some = errors.length;
    if (!some) {
      strips.lull.base = paint((d.lull = d.stored));
      for (const s of Object.values(strips)) s.c.classList.remove("wait");
      set(at);
    }
    $("#tower-now").textContent = some ? "The rest of the film didn’t load. The map shows the reading so far. Reload the page to try again." : "The film didn’t load. This is the reading we saved. Reload the page to try again.";
    $("#more").hidden = true;
    return;
  }
  if (m.film) return load(m.film);
  sum = sum ? sum.map((v, n) => v + m.depth[n]) : m.depth;
  told.push(sum.map((v) => v / (m.k + 1)));
  errors.push(score(told[m.k], live.points));
  put(told[m.k]);
  busy = false;
  now(m.ms);
  ladder();
  setTimeout(next, still ? 0 : 900);
};
/** Puts a reading on the map, sweeping in from the sea. */
function put(mean) {
  for (let i = 0; i < d.rows; i++)
    for (let j = 0; j < d.cols; j++)
      d.lull[i * d.cols + j] = i + TOP < TALL && d.survey[i * d.cols + j] !== NONE ? Math.round(mean[(i + TOP) * WIDE + j + LEFT] * 100) : NONE;
  const s = strips.lull;
  s.old = s.base;
  s.base = paint(d.lull);
  s.c.classList.remove("wait");
  s.sweep = still ? 1 : 0;
  s.draw();
  slice();
}
function now(ms) {
  const n = errors.length,
    b = $("#more");
  $("#tower-now").innerHTML = !n
    ? "Your browser is reading the first four minutes…"
    : `<b>${cm(errors[n - 1])}</b> off on average, after ${n === 4 ? "all 17" : MINUTES[n - 1]} minutes of film.${n === 1 && ms ? ` Reading them took your browser ${(ms / 1000).toFixed(1)} seconds.` : ""}`;
  b.disabled = want === 4;
  b.hidden = n === 4;
  b.textContent = want === 4 ? "Reading…" : "Read all 17 minutes";
}
$("#more").onclick = () => {
  want = 4;
  now();
  next();
};

/** The error after each four minutes, beside a guess with no video and the standard method. */
function ladder() {
  const c = $("#ladder"),
    w = c.clientWidth,
    h = c.clientHeight,
    p = Math.min(2, devicePixelRatio || 1);
  if (!w) return;
  c.width = w * p;
  c.height = h * p;
  const x = c.getContext("2d");
  x.scale(p, p);
  x.font = "14px Bricolage, sans-serif";
  const L = 2,
    R = w - 4,
    B = h - 26,
    X = (k) => L + 50 + (k / 3) * (R - L - 100),
    Y = (v) => B - (v / 0.62) * (B - 8);
  const line = (v, text, dash, above) => {
    x.strokeStyle = "#41606a";
    x.setLineDash(dash);
    x.beginPath();
    x.moveTo(L, Y(v));
    x.lineTo(R, Y(v));
    x.stroke();
    x.setLineDash([]);
    x.fillStyle = "#0a2630";
    x.fillText(text, L, Y(v) + (above ? -7 : 17));
  };
  for (let k = 0; k < 4; k++) {
    const v = errors[k];
    x.fillStyle = v ? "#ffc93c" : "rgb(10 38 48 / .07)";
    const y = v ? Y(v) : B - 6,
      wide = Math.min(96, (R - L) / 5);
    x.fillRect(X(k) - wide / 2, y, wide, B - y);
    x.fillStyle = "#0a2630";
    x.textAlign = "center";
    if (v) {
      x.font = "700 15px Bricolage, sans-serif";
      x.fillText(Math.round(v * 100), X(k), B - 9);
      x.font = "14px Bricolage, sans-serif";
    }
    x.fillText(`${MINUTES[k]} min`, X(k), h - 7);
    x.textAlign = "left";
  }
  line(d.score["no video"].mae, `A guess with no video: ${cm(d.score["no video"].mae)}`, [2, 5], true);
  line(d.score.cbathy.mae, "", [7, 5]);
}

// ---- the slice ----
function slice() {
  const c = $("#cut"),
    w = c.clientWidth,
    h = c.clientHeight,
    p = Math.min(2, devicePixelRatio || 1);
  if (!w) return;
  c.width = w * p;
  c.height = h * p;
  const x = c.getContext("2d");
  x.scale(p, p);
  x.font = "14px Bricolage, sans-serif";
  const L = 44,
    B = 34,
    X = (i) => L + ((d.rows - 1 - i) / (d.rows - 1)) * (w - L - 8),
    top = 34,
    Y = (v) => top + ((v + 0.8) / 7.6) * (h - top - B);
  x.fillStyle = "rgb(60 130 140 / .16)";
  x.fillRect(L, Y(0), w - L - 8, Y(6.8) - Y(0));
  const path = (k) => {
    x.beginPath();
    let on = false;
    for (let i = 0; i < d.rows; i++) {
      const v = d[k][i * d.cols + at];
      if (v === NONE) {
        on = false;
        continue;
      }
      x[on ? "lineTo" : "moveTo"](X(i), Y(v / 100));
      on = true;
    }
  };
  x.save();
  x.beginPath();
  x.rect(L, Y(-0.8), w - L - 8, Y(6.8) - Y(-0.8));
  x.clip();
  path("survey");
  x.lineTo(X(d.rows - 1), Y(6.8));
  x.lineTo(X(0), Y(6.8));
  x.closePath();
  x.fillStyle = "#c79460";
  x.fill();
  x.lineWidth = 2;
  x.strokeStyle = "#83d3da";
  x.setLineDash([2, 6]);
  x.lineCap = "round";
  path("standard");
  x.stroke();
  x.setLineDash([]);
  x.lineWidth = 3.5;
  x.strokeStyle = "#ffc93c";
  path("lull");
  x.stroke();
  x.restore();
  x.fillStyle = "rgb(246 241 232 / .74)";
  for (const v of [0, 2, 4, 6]) x.fillText(v ? `${v} m` : "0", 4, Y(v) + 5);
  x.textAlign = "center";
  for (const m of [100, 200, 300]) x.fillText(`${m} m out`, L + ((m + 28) / 420) * (w - L - 8), h - 8); // the water starts about 28 m along
  x.textAlign = "left";
  let t = w < 420 ? 4 : L;
  for (const [n, q] of [
    ["Survey", "#c79460"],
    ["Lull", "#ffc93c"],
    [w < 420 ? "Standard" : "Standard method", "#83d3da"],
  ]) {
    x.fillStyle = q;
    x.beginPath();
    x.arc(t + 6, 9, 5, 0, 7);
    x.fill();
    x.fillStyle = "#f6f1e8";
    x.fillText(n, t + 17, 14);
    t += x.measureText(n).width + (w < 420 ? 34 : 42);
  }
}
function set(v) {
  at = v;
  $("#along").value = v;
  strips.survey.draw();
  strips.lull.draw();
  slice();
}

// ---- loop, only while it can be seen ----
let prev = 0,
  turn = 0;
function frame(t) {
  turn = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - prev) / 1000);
  prev = t;
  play(t);
  const s = strips.lull;
  if (s.sweep < 1) {
    s.sweep = Math.min(1, s.sweep + dt / 0.8);
    s.draw();
  }
}
new IntersectionObserver(([e]) => {
  if (e.isIntersecting === seen) return;
  seen = e.isIntersecting;
  cancelAnimationFrame(turn);
  if (!seen) return;
  turn = requestAnimationFrame(frame);
  next();
}).observe($("#tower"));
new IntersectionObserver(([e]) => e.isIntersecting && next()).observe($("#ladder")); // for anyone who arrives below the maps
next(); // starts before anyone gets here
$("#along").oninput = (e) => set(+e.target.value);
const redraw = () => (slice(), ladder());
addEventListener("resize", redraw);
document.fonts.ready.then(redraw);
set(at);
redraw();
now();
window.reading = { errors, strips, set, again: (k) => put(told[k]), blank: () => (d.lull.fill(NONE), Object.assign(strips.lull, { base: null, old: null }), strips.lull.x.clearRect(0, 0, 9999, 9999), set(at)), frame: play, get film() { return film; } }; // for tests and filming
