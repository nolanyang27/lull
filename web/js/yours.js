// Any beach on video: mark a rectangle of sea, and Lull lays it flat, reads it and paints the depth back on the picture.
// The clip is opened by the browser itself and never leaves it.
import { clamp } from "./beach.js";
import { colour, RAMP } from "./tint.js";
const $ = (q) => document.querySelector(q),
  still = matchMedia("(prefers-reduced-motion: reduce)").matches,
  RATE = 2, // frames a second, as in training
  LEAST = 256, // two minutes and eight seconds of them
  MOST = 512;
const view = $("#yours canvas"),
  pen = view.getContext("2d"),
  film = document.createElement("video"),
  say = (t) => ($("#yours-now").innerHTML = t);
film.muted = film.loop = film.playsInline = true;
film.preload = "auto";
const CONTROLS = ["#read-it", "#out", "#along-it", "#file", "#sample"];
let corners = [], // far left, far right, near right, near left, as shares of the picture
  held = -1,
  truth = null, // the survey, when the clip is ours
  result = null,
  paint = null, // the depths as a picture, in the camera's view
  shown = 0,
  busy = false,
  seen = false,
  pointed = null;

/** The projection that takes the unit square to four corners: u along the beach, v from far to near. */
function project([a, b, c, d]) {
  const dx1 = b[0] - c[0],
    dx2 = d[0] - c[0],
    sx = a[0] - b[0] + c[0] - d[0],
    dy1 = b[1] - c[1],
    dy2 = d[1] - c[1],
    sy = a[1] - b[1] + c[1] - d[1],
    det = dx1 * dy2 - dx2 * dy1,
    g = (sx * dy2 - dx2 * sy) / det,
    h = (dx1 * sy - sx * dy1) / det;
  return [b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1], g, h, 1];
}
const go = (m, u, v) => {
  const w = m[6] * u + m[7] * v + m[8];
  return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w];
};
const back = ([a, b, c, d, e, f, g, h, i]) => [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
/** Four corners make a usable rectangle only if they go round without crossing. */
const sound = (q) => {
  const turn = q.map((p, i) => {
    const r = q[(i + 1) % 4],
      s = q[(i + 2) % 4];
    return (r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0]);
  });
  return turn.every((t) => t > 1e-4);
};
/** Things look smaller farther away, so the far edge can't be the longer one. */
const skewed = () => {
  const long = (a, b) => Math.hypot((a[0] - b[0]) * view.width, (a[1] - b[1]) * view.height);
  return long(corners[0], corners[1]) > 1.15 * long(corners[2], corners[3]);
};
const size = () => {
  const tall = 4 * Math.round(clamp(+$("#out").value || 220, 160, 480) / 20),
    wide = 4 * Math.round(clamp(+$("#along-it").value || 400, 160, 800) / 40);
  return { tall, wide };
};

// ---- opening a clip ----
const once = (name) =>
  new Promise((yes, no) => {
    const done = (f, v) => () => (film.removeEventListener(name, a), film.removeEventListener("error", b), f(v)),
      a = done(yes),
      b = done(no, new Error("This browser can’t play that file. Try an MP4."));
    film.addEventListener(name, a);
    film.addEventListener("error", b);
  });
let mine = null;
async function open(src) {
  result = paint = truth = pointed = null;
  $("#yours").classList.add("on");
  film.pause();
  film.src = src;
  film.load();
  await once("loadeddata");
  view.classList.remove("wait");
  view.width = Math.min(1280, film.videoWidth);
  view.height = Math.round((view.width * film.videoHeight) / film.videoWidth);
  view.style.aspectRatio = `${view.width} / ${view.height}`;
  film.play().catch(() => {});
  $("#read-it").disabled = false;
  $("#read-it").textContent = "Read the seabed";
}
let turns = 0; // counts the clips asked for, so a slow one can't replace a newer one
async function sample() {
  const mine = ++turns;
  say("Loading the sample…");
  const s = await (await fetch("data/sample/drone.json")).json();
  // fetched whole, because jumping about in a video needs a server that can send parts of it
  const whole = async (kind) => {
    const clip = await (await fetch(`data/sample/drone.${kind}`)).blob();
    if (mine === turns) await open(URL.createObjectURL(clip));
  };
  await whole("webm").catch(() => whole("mp4"));
  if (mine !== turns) return;
  $("#sample").hidden = true;
  s.exact = s.corners.map(([x, y]) => [x / s.size[0], y / s.size[1]]);
  corners = s.exact.map((p) => p.slice());
  truth = s;
  $("#out").value = s.out;
  $("#along-it").value = s.along;
  say("Two minutes of the Duck film, redrawn the way one camera 120 m up would see it. The corners are already set. Press <b>Read the seabed</b>.");
}
async function own(file) {
  if (!file) return;
  turns++;
  $("#sample").hidden = false;
  if (mine) URL.revokeObjectURL(mine);
  try {
    say("Opening your clip…");
    await open((mine = URL.createObjectURL(file)));
  } catch (e) {
    $("#read-it").disabled = true;
    return say(e.message);
  }
  corners = [[0.3, 0.35], [0.7, 0.35], [0.92, 0.8], [0.08, 0.8]];
  if (film.duration < LEAST / RATE) {
    $("#read-it").disabled = true;
    return say(`This clip is ${Math.round(film.duration)} seconds long. Lull needs at least 2 minutes and 8 seconds from a camera that doesn’t move.`);
  }
  say("Drag the four corners onto the sea so they mark a rectangle on the water. Put the bottom edge along the waterline, then type how big the rectangle really is.");
}

// ---- laying it flat and reading it ----
async function read() {
  if (busy) return;
  if (skewed()) return say("That rectangle can’t lie flat on the sea. Its far edge has to look shorter than the near one, or about the same.");
  if (!sound(corners)) return say("Those corners cross over. Put the top two out at sea and the bottom two at the waterline.");
  busy = true;
  result = paint = pointed = null;
  for (const q of CONTROLS) $(q).disabled = true;
  const { tall, wide } = size(),
    frames = Math.min(MOST, Math.floor((film.duration + 0.01) * RATE) & ~127),
    flat = new Uint8Array(tall * wide * frames),
    w = view.width,
    h = view.height,
    c = Object.assign(document.createElement("canvas"), { width: w, height: h }),
    x = c.getContext("2d", { willReadFrequently: true }),
    m = project(corners),
    spots = new Int32Array(tall * wide * 16); // sixteen looks into every 5 by 10 m of sea
  for (let i = 0, s = 0; i < tall; i++)
    for (let j = 0; j < wide; j++)
      for (let k = 0; k < 16; k++, s++) {
        const [a, b] = go(m, (j + ((k & 3) + 0.5) / 4) / wide, (i + ((k >> 2) + 0.5) / 4) / tall),
          px = Math.floor(a * w),
          py = Math.floor(b * h);
        spots[s] = px < 0 || py < 0 || px >= w || py >= h ? -1 : (py * w + px) * 4;
      }
  film.pause();
  try {
    for (let t = 0; t < frames; t++) {
      film.currentTime = Math.min(film.duration - 0.01, (t + 0.5) / RATE);
      await once("seeked");
      if (t === 9 && film.currentTime < 1) throw new Error("This browser can’t step through that file. Try an MP4.");
      x.drawImage(film, 0, 0, w, h);
      const { data } = x.getImageData(0, 0, w, h);
      for (let n = 0, s = 0; n < tall * wide; n++) {
        let sum = 0,
          count = 0;
        for (let k = 0; k < 16; k++, s++) {
          const o = spots[s];
          if (o < 0) continue;
          sum += 0.3 * data[o] + 0.59 * data[o + 1] + 0.11 * data[o + 2];
          count++;
        }
        flat[t * tall * wide + n] = count ? Math.max(1, Math.round(sum / count)) : 0;
      }
      if (t % 4 === 0) say(`Laying the film flat, ${Math.round((t / frames) * 100)}%`);
    }
    say("Reading the waves…");
    const got = await new Promise((yes, no) => {
      const k = new Worker(new URL("./tower-worker.js", import.meta.url), { type: "module" });
      k.onmessage = ({ data }) => (k.terminate(), data.error ? no(new Error(data.error)) : yes(data));
      k.onerror = () => no(new Error("The reader didn’t start. Reload the page and try again."));
      k.postMessage({ film: flat, tall, wide, frames }, [flat.buffer]);
    });
    if (got.rolling < 0.08)
      say(
        got.rolling < -0.08
          ? "The waves here run away from the bottom edge. Turn the rectangle round so its bottom edge is at the waterline."
          : "Lull can’t make out waves coming in here, so it won’t guess a depth. It needs a camera that doesn’t move, and swell you can see.",
      );
    else {
      result = { ...got, tall, wide, exact: truth && corners.every((p, i) => Math.hypot(p[0] - truth.exact[i][0], p[1] - truth.exact[i][1]) < 0.004) && truth.rows === tall && truth.cols === wide };
      draw3(result);
      shown = still ? 1 : 0;
      report();
    }
  } catch (e) {
    say(e.message);
  }
  film.play().catch(() => {});
  busy = false;
  for (const q of CONTROLS) $(q).disabled = false;
}
function report() {
  const { depth, tall, wide, exact } = result;
  if (exact) {
    let sum = 0,
      count = 0;
    truth.depth.forEach((z, n) => {
      if (z !== null && z > 0.5) (sum += Math.abs(depth[n] - z)), count++;
    });
    result.error = sum / count;
    return say(`<b>${Math.round(result.error * 100)} cm off</b> on average, against the survey made that day at ${count.toLocaleString("en-US")} points. Point at the water to compare.`);
  }
  if (truth) return say("<b>Read.</b> You’ve changed the rectangle, so the survey no longer lines up with it. Press <b>Back to the sample</b> to put it back and compare.");
  let deep = 0;
  for (let j = 0; j < wide; j++) deep = Math.max(deep, depth[j]);
  say(`<b>Read.</b> The far edge goes down to about ${Math.max(0, deep).toFixed(1)} m. Point at the water for a depth. We haven’t checked Lull on a camera like yours, so don’t swim or sail by it.`);
}
const at = (a, tall, wide, u, v) => {
  const i = clamp(v * tall - 0.5, 0, tall - 1.001),
    j = clamp(u * wide - 0.5, 0, wide - 1.001),
    n = (i | 0) * wide + (j | 0),
    p = i % 1,
    q = j % 1;
  return (a[n] * (1 - q) + a[n + 1] * q) * (1 - p) + (a[n + wide] * (1 - q) + a[n + wide + 1] * q) * p;
};
/** The depths as the camera would see them, with a contour line for each metre. */
function draw3({ depth, tall, wide }) {
  const w = view.width,
    h = view.height,
    inv = back(project(corners)),
    img = new ImageData(w, h),
    deep = new Float32Array(w * h).fill(NaN);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [u, v] = go(inv, (x + 0.5) / w, (y + 0.5) / h);
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) deep[y * w + x] = at(depth, tall, wide, u, v);
    }
  for (let n = 0; n < w * h; n++) {
    const d = deep[n];
    if (isNaN(d)) continue;
    const line = [deep[n - 1], deep[n + 1], deep[n - w], deep[n + w]].some((e) => Math.floor(Math.max(0.5, e)) !== Math.floor(Math.max(0.5, d)) && !isNaN(e));
    img.data.set(line ? [255, 255, 255, 225] : [...colour(d), 190], n * 4);
  }
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
  c.getContext("2d").putImageData(img, 0, 0);
  paint = c;
}

// ---- the picture ----
function draw() {
  const w = view.width,
    h = view.height,
    r = w / (view.clientWidth || w), // so that lines and handles keep their size on a phone
    px = corners.map(([x, y]) => [x * w, y * h]);
  if (film.readyState < 2) return;
  pen.drawImage(film, 0, 0, w, h);
  if (corners.length < 4) return;
  const m = project(corners),
    dot = (u, v) => {
      const [x, y] = go(m, u, v);
      return [x * w, y * h];
    },
    stroke = (from, to, colour, wide) => {
      pen.strokeStyle = colour;
      pen.lineWidth = wide * r;
      pen.beginPath();
      pen.moveTo(...from);
      pen.lineTo(...to);
      pen.stroke();
    };
  if (paint && shown > 0) {
    pen.save();
    pen.beginPath(); // the reading comes in from the sea to the shore
    const [a, b] = [dot(0, 0), dot(1, 0)],
      [c, d] = [dot(1, shown), dot(0, shown)];
    pen.moveTo(...a);
    pen.lineTo(...b);
    pen.lineTo(...c);
    pen.lineTo(...d);
    pen.clip();
    pen.drawImage(paint, 0, 0);
    pen.restore();
    if (shown < 1) stroke(d, c, "#ffc93c", 3);
  } else if (sound(corners)) {
    for (let k = 1; k < 8; k++) stroke(dot(k / 8, 0), dot(k / 8, 1), "rgb(255 255 255 / .45)", 1);
    for (let k = 1; k < 6; k++) stroke(dot(0, k / 6), dot(1, k / 6), "rgb(255 255 255 / .45)", 1);
  }
  px.forEach((p, i) => stroke(p, px[(i + 1) % 4], "#ffc93c", 2.5));
  if (!busy)
    for (const [i, p] of px.entries()) {
      const x = clamp(p[0], 9 * r, w - 9 * r),
        y = clamp(p[1], 9 * r, h - 9 * r);
      pen.fillStyle = i === held ? "#fff" : "#ffc93c";
      pen.strokeStyle = "#0a2630";
      pen.lineWidth = 2 * r;
      pen.beginPath();
      pen.arc(x, y, 8 * r, 0, 7);
      pen.fill();
      pen.stroke();
    }
  if (paint && pointed) label(r);
}
function label(r) {
  const [x, y] = pointed,
    [u, v] = go(back(project(corners)), x, y);
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return;
  const { depth, tall, wide, exact } = result,
    lines = [`Lull ${Math.max(0, at(depth, tall, wide, u, v)).toFixed(1)} m`];
  if (exact) {
    const real = truth.depth[Math.min(tall - 1, (v * tall) | 0) * wide + Math.min(wide - 1, (u * wide) | 0)];
    if (real !== null) lines.push(`Survey ${Math.max(0, real).toFixed(1)} m`);
  }
  pen.font = `600 ${15 * r}px Bricolage, sans-serif`;
  const wdt = Math.max(...lines.map((t) => pen.measureText(t).width)) + 20 * r,
    hgt = (lines.length * 20 + 10) * r,
    left = clamp(x * view.width + 14 * r, 0, view.width - wdt),
    top = clamp(y * view.height - hgt - 10 * r, 0, view.height - hgt);
  pen.fillStyle = "#0a2630";
  pen.beginPath();
  pen.roundRect(left, top, wdt, hgt, 5 * r);
  pen.fill();
  pen.fillStyle = "#fff";
  lines.forEach((t, k) => pen.fillText(t, left + 10 * r, top + (20 * k + 20) * r));
  pen.fillStyle = "#ffc93c";
  pen.beginPath();
  pen.arc(x * view.width, y * view.height, 4 * r, 0, 7);
  pen.fill();
}

// ---- hands ----
const where = (e) => {
  const b = view.getBoundingClientRect();
  return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
};
view.addEventListener("pointerdown", (e) => {
  if (busy || corners.length < 4) return;
  const [x, y] = where(e),
    b = view.getBoundingClientRect(),
    far = corners.map((p) => Math.hypot((clamp(p[0]) - x) * b.width, (clamp(p[1]) - y) * b.height)),
    k = far.indexOf(Math.min(...far));
  if (far[k] < 26) {
    held = k;
    view.setPointerCapture(e.pointerId);
    e.preventDefault();
  } else pointed = [x, y];
});
view.addEventListener("pointermove", (e) => {
  const p = where(e);
  if (held < 0) return void (pointed = p);
  corners[held] = p.map((v) => clamp(v));
  $("#sample").hidden = false;
  if (paint) {
    paint = result = null;
    say("Press <b>Read the seabed</b> to read the new rectangle.");
  }
});
for (const name of ["pointerup", "pointercancel"]) view.addEventListener(name, () => (held = -1));
view.addEventListener("pointerleave", () => (pointed = null));
for (const id of ["#out", "#along-it"])
  $(id).onchange = () => {
    const { tall, wide } = size();
    $("#out").value = tall * 5;
    $("#along-it").value = wide * 10;
    $("#sample").hidden = false;
    if (paint) paint = result = null, say("Press <b>Read the seabed</b> to read the new rectangle.");
  };
const fails = () => say("The sample didn’t load. Check the connection and try again.");
$("#sample").onclick = () => sample().catch(fails);
$("#file").onchange = (e) => !busy && own(e.target.files[0]);
$("#read-it").onclick = read;
const drop = $("#yours .drop");
for (const name of ["dragover", "drop"])
  drop.addEventListener(name, (e) => {
    e.preventDefault();
    if (name === "drop" && !busy) own(e.dataTransfer.files[0]);
  });
$("#yours .key i").style.background = `linear-gradient(90deg, ${RAMP.map(([d, c]) => `rgb(${c}) ${(d / 7) * 100}%`)})`;

// ---- loop, only while it can be seen ----
let prev = 0,
  turn = 0;
function frame(t) {
  turn = requestAnimationFrame(frame);
  shown = Math.min(1, shown + Math.min(0.1, (t - prev) / 1000) / 1.6);
  prev = t;
  draw();
}
new IntersectionObserver(([e]) => {
  if (e.isIntersecting === seen) return;
  seen = e.isIntersecting;
  cancelAnimationFrame(turn);
  if (!busy) seen ? film.src && film.play().catch(() => {}) : film.pause();
  if (seen) turn = requestAnimationFrame(frame);
}).observe(view);
sample().catch(fails);
window.yours = { get result() { return result; }, get corners() { return corners; }, film, draw, veil: () => (shown = -1), point: (x, y) => (pointed = [x, y]) }; // for tests and filming
