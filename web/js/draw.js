// The flat drawings on the stage: the film, one pixel's waves, two pixels compared, the network.
import { N, M, DX, SHORE, clamp, smooth, wavenumber } from "./beach.js";
import { ROWS, COLS, BANDS, FIRST, SEG, period, textbook } from "./read.js";

export const EDGE = 14; // rows where the simulation feeds waves in; left out of pictures and scores
export const SHOWN = ROWS - EDGE;
const P = ROWS * COLS,
  INK = "#f6f1e8",
  SOFT = "rgb(246 241 232 / .72)",
  LINE = "rgb(246 241 232 / .34)",
  YELLOW = "#ffc93c",
  TANK = "#04080a",
  TEAL = "#83d3da";

const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const SAND = [232, 176, 112],
  MID = [38, 104, 112],
  DEEP = [6, 22, 32];
const shades = Array.from({ length: 141 }, (_, n) => {
  const t = n / 120; // 5 cm a step
  return t < 0.4 ? mix(SAND, MID, smooth(0.05, 0.4, t)) : mix(MID, DEEP, smooth(0.4, 1, t));
});

/** Depth as colour, a line every metre, and outgoing current in red. Row 0 is out at sea. */
export function chart(el, depth, flow, rows, cols, wraps = true) {
  const w = (el.width = cols * 4),
    h = (el.height = rows * 4),
    c = el.getContext("2d"),
    img = c.createImageData(w, h);
  for (let r = 0, n = 0; r < h; r++) {
    const y = Math.min(r / 4, rows - 1.001),
      a = (y | 0) * cols,
      u = y % 1;
    for (let k = 0; k < w; k++, n += 4) {
      const x = wraps ? k / 4 : Math.min(k / 4, cols - 1.001),
        i = x | 0,
        j = (i + 1) % cols,
        v = x % 1;
      const at = (f) =>
        (f[a + i] * (1 - v) + f[a + j] * v) * (1 - u) + (f[a + cols + i] * (1 - v) + f[a + cols + j] * v) * u;
      const d = at(depth);
      if (d !== d) {
        img.data.set([16, 24, 27, 255], n);
        continue;
      }
      const q = d < 0.05 ? [120, 88, 58] : shades[Math.min(140, (d * 20) | 0)],
        o = flow && d > 0.3 ? smooth(0.1, 0.45, -at(flow)) * 0.9 : 0,
        line = d > 0.1 && Math.abs((d % 1) - 0.5) > 0.47 ? 34 : 0;
      img.data[n] = q[0] + (255 - q[0]) * o + line;
      img.data[n + 1] = q[1] + (70 - q[1]) * o + line;
      img.data[n + 2] = q[2] + (44 - q[2]) * o + line;
      img.data[n + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
}
const sheet = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });

/** One frame of the film at a time, on its own small canvas. */
export class Film {
  constructor() {
    this.el = sheet(COLS, SHOWN);
    this.c = this.el.getContext("2d");
    this.img = this.c.createImageData(COLS, SHOWN);
    this.img.data.fill(255);
    this.at = 0;
  }
  show(video, frame) {
    this.at = frame;
    const d = this.img.data,
      s = (frame * ROWS + EDGE) * COLS;
    for (let n = 0; n < COLS * SHOWN; n++) d[n * 4] = d[n * 4 + 1] = d[n * 4 + 2] = (video[s + n] - 51) * 1.7;
    this.c.putImageData(this.img, 0, 0);
  }
}

const type = (c, size, weight = 500) => (c.font = `${weight} ${size}px Bricolage, sans-serif`);
function words(c, text, x, y, colour = SOFT, align = "left") {
  c.fillStyle = colour;
  c.textAlign = align;
  c.fillText(text, x, y);
}
function picture(c, el, x, y, w, h) {
  c.imageSmoothingEnabled = false;
  c.drawImage(el, x, y, w, h);
}
function marker(c, box, i, j, colour) {
  const u = box.w / COLS,
    v = box.h / SHOWN;
  c.strokeStyle = colour;
  c.lineWidth = 2;
  c.strokeRect(box.x + j * u - 1.5, box.y + (i - EDGE) * v - 1.5, u + 3, v + 3);
}
/** Brightness of pixel n over the film, from its two frequencies in band b, or everything if b is null. */
export function trace(video, n, b = null) {
  const out = new Float32Array(SEG);
  let mean = 0;
  for (let t = 0; t < SEG; t++) mean += (out[t] = video[t * P + n]) / SEG;
  for (let t = 0; t < SEG; t++) out[t] -= mean;
  if (b === null) return out;
  const wave = new Float32Array(SEG);
  for (const k of [FIRST + 2 * b, FIRST + 2 * b + 1]) {
    const w = (2 * Math.PI * k) / SEG;
    let re = 0,
      im = 0;
    for (let t = 0; t < SEG; t++) {
      re += out[t] * Math.cos(w * t);
      im += out[t] * Math.sin(w * t);
    }
    for (let t = 0; t < SEG; t++) wave[t] += (2 / SEG) * (re * Math.cos(w * t) + im * Math.sin(w * t));
  }
  return wave;
}
/** The band whose waves tell pixel n most. */
export function best(feat, n) {
  let top = 0,
    weight = -1;
  for (let b = 0; b < BANDS; b++) {
    const t = textbook(feat, b, n);
    if (t.weight > weight) [top, weight] = [b, t.weight];
  }
  return top;
}
function curve(c, box, data, from, to, peak, colour, width = 2) {
  c.beginPath();
  for (let t = from; t <= to; t++)
    c.lineTo(
      box.x + ((t - from) / (to - from)) * box.w,
      box.y + box.h / 2 - (data[t] / peak) * box.h * 0.46,
    );
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.lineJoin = "round";
  c.stroke();
}
const highest = (...lists) => Math.max(1, ...lists.map((a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));

/** Where things go on a stage of w by h, with room for the row of names at the top. */
function plan(w, h) {
  const pad = Math.max(16, w * 0.055),
    top = h > 520 ? 84 : 46,
    small = Math.min((w - pad * 3) / 2, (h - top - 30) * 0.54);
  return {
    pad,
    w,
    top,
    small,
    text: w < 560 ? 12.5 : clamp(w / 52, 15, 20),
    left: { x: pad, y: top, w: small, h: small },
    right: { x: w - pad - small, y: top, w: small, h: small },
  };
}

/** Each scene draws itself once into `still`, then only the film and the moving marks change. */
export const scenes = {
  film: {
    layout(w, h) {
      const g = plan(w, h),
        s = Math.min(w - g.pad * 2, h - g.top - (h > 520 ? 104 : 50));
      return { ...g, film: { x: (w - s) / 2, y: g.top, w: s, h: s } };
    },
    still(c, g) {
      const { x, y, w, h } = g.film;
      type(c, g.text);
      words(c, "40 pixels across, one for every 10 m of beach", x, y + h + g.text + 9, INK);
      if (g.top > 60) words(c, "Two frames a second, shown 12 times faster", x, y + h + g.text * 2.5 + 9);
    },
    move() {},
  },
  waves: {
    pixels: 1,
    layout(w, h) {
      const g = plan(w, h);
      const y = g.top + g.small + g.text + 40;
      return { ...g, film: g.left, trace: { x: g.pad, y, w: w - g.pad * 2, h: h - y - g.text - 26 } };
    },
    prepare(r, n) {
      const line = trace(r.video, n);
      return { line, peak: highest(line), power: Array.from({ length: BANDS }, (_, b) => r.feat[b * P + n]) };
    },
    still(c, g, d) {
      const { trace: t, right: b, w } = g;
      type(c, g.text);
      curve(c, t, d.line, 0, SEG - 1, d.peak, SOFT, 1.5);
      words(c, "How bright this pixel is, for 128 seconds", t.x, t.y - 10, INK);
      const base = b.y + b.h - g.text * 2.4,
        tall = b.h - g.text * 5,
        step = b.w / BANDS,
        top = Math.max(...d.power);
      words(c, w < 560 ? "Sorted into waves" : "The same thing, sorted into waves", b.x, b.y + g.text, INK);
      d.power.forEach((v, k) => {
        const s = Math.max(2, (v / top) * tall);
        c.fillStyle = TEAL;
        c.fillRect(b.x + k * step, base - s, step * 0.72, s);
      });
      words(c, "18 s apart", b.x, base + g.text + 8);
      words(c, "5 s apart", b.x + b.w - step * 0.28, base + g.text + 8, SOFT, "right");
    },
    move(c, g, d, f) {
      const t = g.trace,
        x = t.x + (f / (SEG - 1)) * t.w,
        y = t.y + t.h / 2 - (d.line[f] / d.peak) * t.h * 0.46;
      c.fillStyle = LINE;
      c.fillRect(x - 0.75, t.y, 1.5, t.h);
      c.beginPath();
      c.arc(x, y, 5, 0, 7);
      c.fillStyle = INK;
      c.fill();
    },
  },
  // One column of the film against time. Each stripe is a wave, and it bends where the wave slows down.
  stripes: {
    column: 1,
    layout: (w, h) => scenes.waves.layout(w, h),
    prepare(r, n) {
      const j = n % COLS,
        el = sheet(SHOWN, SEG),
        c = el.getContext("2d"),
        img = c.createImageData(SHOWN, SEG);
      const mean = new Float32Array(SHOWN),
        at = (t, i) => r.video[(t * ROWS + i + EDGE) * COLS + j];
      for (let t = 0; t < SEG; t++) for (let i = 0; i < SHOWN; i++) mean[i] += at(t, i) / SEG;
      for (let t = 0, k = 0; t < SEG; t++)
        for (let i = 0; i < SHOWN; i++, k += 4) {
          const v = clamp(0.42 + (at(t, i) - mean[i]) / 62) ** 1.15;
          img.data.set([18 + v * 228, 40 + v * 201, 48 + v * 184, 255], k);
        }
      c.putImageData(img, 0, 0);
      // how long a wave should take to get to each pixel, from the real depth under it
      const w = (2 * Math.PI) / r.period,
        speed = [],
        late = [0];
      for (let i = 0; i < SHOWN; i++) {
        const d = Math.max(0.25, r.real[(i + EDGE) * COLS + j]);
        speed.push(w / wavenumber(w, d));
        late.push(late[i] + 10 / speed[i]); // half-second frames, 5 m pixels
      }
      let last = SHOWN - 1;
      while (last > 0 && r.real[(last + EDGE) * COLS + j] < 0.4) last--;
      // of every moment it could have set off, the one that follows a bright crest best
      let start = 0,
        most = -Infinity;
      for (let t = 0; t + late[last] < SEG - 1; t++) {
        let sum = 0;
        for (let i = 0; i < last; i++) sum += at(Math.round(t + late[i]), i) - mean[i];
        if (sum > most) [start, most] = [t, sum];
      }
      return { el, speed, late, last, start, j, sand: r.fine };
    },
    still(c, g, d) {
      const { trace: t, right: b, w } = g;
      type(c, g.text);
      c.imageSmoothingEnabled = true;
      c.drawImage(d.el, b.x, b.y, b.w, b.h);
      words(c, w < 560 ? "128 seconds of that column" : "That column of pixels, for 128 seconds", b.x, b.y + b.h + g.text + 8, INK);
      const X = (i) => b.x + ((i + 0.5) / SHOWN) * b.w,
        Y = (f) => b.y + (f / SEG) * b.h;
      c.beginPath();
      for (let i = 0; i <= d.last; i++) c.lineTo(X(i), Y(d.start + d.late[i]));
      c.strokeStyle = "rgb(255 201 60 / .85)";
      c.lineWidth = 2.5;
      c.lineJoin = "round";
      c.stroke();
      const y = t.y + t.h + g.text + 10;
      words(c, "The yellow line", t.x, y, YELLOW);
      words(c, w < 560 ? " is physics, from the real depth" : " is how a wave should cross this sand, by physics", t.x + c.measureText("The yellow line").width, y);
    },
    move(c, g, d, f, live) {
      const { right: b, trace: t, film } = g;
      if (film) {
        c.strokeStyle = INK;
        c.lineWidth = 2;
        c.strokeRect(film.x + (d.j / COLS) * film.w - 1.5, film.y, film.w / COLS + 3, film.h);
      }
      c.fillStyle = LINE;
      c.fillRect(b.x, b.y + (f / SEG) * b.h, b.w, 1.5);
      const gone = f - d.start;
      let i = 0;
      while (i < d.last && d.late[i + 1] < gone) i++;
      const on = gone >= 0 && i < d.last;
      // the same strip cut open: the sand, and the simulated water moving over it now
      const top = t.y + 18,
        tall = t.h - 18,
        X = (m) => t.x + ((m - EDGE * 5) / (SHOWN * 5)) * t.w,
        Y = (up) => top + tall * (0.2 - up * 0.105),
        col = d.j * 4;
      const line = (f, back) => {
        for (let q = EDGE * 2; q < N; q++) {
          const n = back ? N - 1 - q + EDGE * 2 : q;
          c.lineTo(X(n * DX), Y(f(n)));
        }
      };
      const sand = (n) => -d.sand[n * M + col],
        sea = (n) => {
          const up = live ? live(n, col) : 0,
            deep = up - sand(n);
          return deep < 0.03 ? sand(n) : up + 0.6 * up * clamp(deep); // drawn taller where there is water to draw
        };
      c.save();
      c.beginPath();
      c.rect(t.x, t.y - 4, t.w, t.h + 4);
      c.clip();
      c.beginPath();
      line(sea);
      line(sand, true);
      c.closePath();
      const blue = c.createLinearGradient(0, Y(1), 0, Y(-7));
      blue.addColorStop(0, "#5fb0b8");
      blue.addColorStop(0.25, "#256d78");
      blue.addColorStop(1, "#0b2a36");
      c.fillStyle = blue;
      c.fill();
      c.beginPath();
      line(sea);
      c.strokeStyle = "#dff3f2";
      c.lineWidth = 2;
      c.stroke();
      c.beginPath();
      line(sand);
      c.lineTo(X(N * DX), t.y + t.h + 9);
      c.lineTo(t.x, t.y + t.h + 9);
      c.closePath();
      c.fillStyle = "#b98a58";
      c.fill();
      c.restore();
      type(c, g.text * 0.92);
      const far = Math.min(d.last - 4, 14),
        near = Math.max(far + 8, Math.min(d.last - 3, d.speed.indexOf(Math.min(...d.speed.slice(20, d.last)))));
      for (const [k, side] of [
        [far, "center"],
        [near, "center"],
      ])
        words(c, `${d.speed[k].toFixed(1)} m a second`, X((k + EDGE) * 5), t.y + 6, k === near ? YELLOW : INK, side);
      if (!on) return;
      const u = i + clamp((gone - d.late[i]) / (d.late[i + 1] - d.late[i]));
      for (const [x, y] of [[b.x + ((u + 0.5) / SHOWN) * b.w, b.y + (f / SEG) * b.h]]) {
        c.beginPath();
        c.arc(x, y, 6, 0, 7);
        c.fillStyle = YELLOW;
        c.fill();
      }
    },
  },
  timing: {
    pixels: 2,
    layout: (w, h) => scenes.waves.layout(w, h),
    prepare(r, n) {
      const b = best(r.feat, n),
        a = trace(r.video, n, b),
        z = trace(r.video, n + COLS, b),
        span = Math.min(120, Math.round(period(b) * 7));
      let from = 0,
        most = -1;
      for (let s = 0; s + span < SEG; s += 8) {
        let e = 0;
        for (let t = s; t < s + span; t++) e += Math.abs(a[t] * z[t]);
        if (e > most) [from, most] = [s, e];
      }
      return { a, z, peak: highest(a, z), from, to: from + span, t: textbook(r.feat, b, n), chart: r.textbook };
    },
    still(c, g, d) {
      const { trace: t, right: b, w } = g,
        X = (s) => t.x + ((s - d.from) / (d.to - d.from)) * t.w;
      type(c, g.text);
      c.imageSmoothingEnabled = true;
      c.drawImage(d.chart, b.x, b.y, b.w, b.h);
      words(c, w < 560 ? "Formula alone" : "Depth from the formula alone", b.x, b.y + b.h + g.text + 8, INK);
      curve(c, t, d.a, d.from, d.to, d.peak, INK, 2.5);
      curve(c, t, d.z, d.from, d.to, d.peak, TEAL, 2.5);
      // mark one crest and the same crest at the next pixel
      if (d.t.delay > 0) {
        const mid = Math.round(d.from + (d.to - d.from) * 0.4);
        let s = mid;
        for (let k = mid - 20; k < mid + 20; k++) if (k > d.from && d.a[k] > d.a[s]) s = k;
        const x0 = X(s),
          x1 = X(s + d.t.delay * 2);
        c.fillStyle = "rgb(255 201 60 / .3)";
        c.fillRect(x0, t.y, Math.max(2, x1 - x0), t.h);
        const late = `${d.t.delay.toFixed(1)} s later`,
          half = c.measureText(late).width / 2 + 5;
        c.fillStyle = TANK;
        c.fillRect((x0 + x1) / 2 - half, t.y + t.h - g.text - 8, half * 2, g.text + 8);
        words(c, late, (x0 + x1) / 2, t.y + t.h - 5, YELLOW, "center");
      }
      const say = "The same waves at ";
      words(c, say, t.x, t.y + t.h + g.text + 10);
      const w1 = c.measureText(say).width;
      words(c, "this pixel", t.x + w1, t.y + t.h + g.text + 10, INK);
      const w2 = c.measureText("this pixel").width;
      words(c, " and ", t.x + w1 + w2, t.y + t.h + g.text + 10);
      words(c, "the next one in", t.x + w1 + w2 + c.measureText(" and ").width, t.y + t.h + g.text + 10, TEAL);
    },
    move(c, g, d, f) {
      const t = g.trace,
        k = d.from + (f / SEG) * (d.to - d.from),
        i = Math.min(SEG - 2, k | 0),
        x = t.x + (f / SEG) * t.w;
      for (const [line, colour] of [
        [d.a, INK],
        [d.z, TEAL],
      ]) {
        const v = line[i] + (line[i + 1] - line[i]) * (k - i);
        c.beginPath();
        c.arc(x, t.y + t.h / 2 - (v / d.peak) * t.h * 0.46, 5, 0, 7);
        c.fillStyle = colour;
        c.fill();
      }
    },
  },
  network: {
    layout(w, h) {
      const g = plan(w, h);
      return { ...g, w, h };
    },
    prepare(r) {
      if (r.tiles) return r.tiles; // made once, before anyone gets to this step
      const tile = (map, h, w, crop) => {
        const el = sheet(w, h - crop),
          c = el.getContext("2d"),
          img = c.createImageData(w, h - crop),
          part = map.subarray(crop * w),
          sorted = Float32Array.from(part).sort(),
          lo = sorted[(sorted.length * 0.03) | 0],
          hi = sorted[(sorted.length * 0.97) | 0];
        part.forEach((v, n) => {
          const t = clamp((v - lo) / (hi - lo + 1e-6));
          img.data.set([20 + t * 200, 38 + t * 190, 46 + t * 176, 255], n * 4);
        });
        c.putImageData(img, 0, 0);
        return el;
      };
      const ins = [];
      for (let k = 0; k < 52; k++) ins.push(tile(r.feat.subarray(k * P, (k + 1) * P), ROWS, COLS, EDGE));
      const levels = r.inside.map(({ h, w, maps }) =>
        [0, 1, 2, 3].map((k) => tile(maps.subarray(k * h * w, (k + 1) * h * w), h, w, Math.round((EDGE * h) / ROWS))),
      );
      const depth = sheet(1, 1),
        flow = sheet(1, 1);
      chart(depth, r.depth.subarray(EDGE * COLS), null, SHOWN, COLS);
      chart(flow, r.depth.subarray(EDGE * COLS), r.um.subarray(EDGE * COLS), SHOWN, COLS);
      return (r.tiles = { ins, levels, outs: [depth, flow, tile(r.vm, ROWS, COLS, EDGE), tile(r.spread, ROWS, COLS, EDGE)] });
    },
    /** The 52 maps leave the film and take their places, then the signal runs through to the answer. */
    still(c, g, d, t = 1, from) {
      const { w, h, pad, top, text } = g,
        room = h - top - (h > 520 ? 60 : 24),
        cell = Math.min((w * 0.27) / 5, room / 11.6),
        gap = cell * 0.12,
        part = (a, b) => smooth(a, b, t);
      type(c, text);
      const x0 = pad,
        tall = cell * 11,
        y0 = top + text + 12 + (room - text - 12 - tall) / 2;
      const xs = [0.375, 0.465, 0.555, 0.645, 0.735].map((f) => f * w),
        size = w * 0.07,
        drop = [0, 1, 2, 1, 0].map((k) => k * room * 0.085),
        y1 = y0 + (tall - size * 4.4 - drop[2]) / 2;
      const links = [];
      const link = (ax, ay, bx, by, a, b) => {
        links.push([ax, ay, bx, by]);
        c.globalAlpha = part(a, b);
        c.strokeStyle = LINE;
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(ax, ay);
        c.bezierCurveTo((ax + bx) / 2, ay, (ax + bx) / 2, by, bx, by);
        c.stroke();
        c.globalAlpha = 1;
      };
      const mid = (k) => y1 + drop[k] + size * 2.15;
      for (let k = -3; k < 4; k++)
        link(x0 + cell * 5, y0 + tall * (0.5 + k * 0.12), xs[0] - 4, mid(0) + k * size * 0.3, 0.42, 0.55);
      for (let k = 0; k < 4; k++) link(xs[k] + size, mid(k), xs[k + 1], mid(k + 1), 0.5 + k * 0.08, 0.6 + k * 0.08);
      const out = Math.min(w * 0.15, (tall - 3 * (text + 14)) / 4),
        x2 = w - pad - out,
        rise = (tall + 4) / 4;
      for (let k = 0; k < 4; k++) link(xs[4] + size, mid(4), x2 - 4, y0 + k * rise + out / 2, 0.82, 0.92);
      g.links = links;
      d.ins.forEach((el, k) => {
        const q = part((k / 52) * 0.25, (k / 52) * 0.25 + 0.28),
          x = x0 + (k % 5) * cell,
          y = y0 + ((k / 5) | 0) * cell,
          z = cell - gap;
        if (!q) return;
        if (q === 1 || !from) return picture(c, el, x, y, z, z);
        const s = from.w * 0.3 * (1 - q) + z * q;
        c.globalAlpha = Math.min(1, q * 2);
        picture(c, el, (from.x + from.w * 0.35) * (1 - q) + x * q, (from.y + from.h * 0.35) * (1 - q) + y * q, s, s);
        c.globalAlpha = 1;
      });
      c.globalAlpha = part(0.2, 0.5);
      words(c, "52 maps in", x0, y0 - 10, INK);
      d.levels.forEach((col, k) => {
        c.globalAlpha = part(0.48 + k * 0.08, 0.6 + k * 0.08);
        col.forEach((el, m) => picture(c, el, xs[k], y1 + drop[k] + m * size * 1.1, size, size));
      });
      c.globalAlpha = part(0.5, 0.7);
      words(c, "1,481,248 weights", (xs[0] + xs[4] + size) / 2, y0 - 10, INK, "center");
      ["Depth", "Current", "Sideways", "Doubt"].forEach((name, k) => {
        const y = y0 + k * rise;
        c.globalAlpha = part(0.84 + k * 0.03, 0.91 + k * 0.03);
        c.imageSmoothingEnabled = true;
        c.drawImage(d.outs[k], x2, y, out, out);
        c.fillStyle = TANK; // so the name can be read where a line crosses it
        c.fillRect(x2 + out - c.measureText(name).width - 6, y + out + 2, c.measureText(name).width + 6, text + 3);
        words(c, name, x2 + out, y + out + text + 1, k < 2 ? INK : SOFT, "right");
      });
      words(c, "4 out", x2 + out, y0 - 10, INK, "right");
      c.globalAlpha = 1;
    },
    /** Sparks that show which way the numbers flow. */
    move(c, g, d, f, live, now) {
      if (!now) return;
      c.fillStyle = YELLOW;
      g.links.forEach(([ax, ay, bx, by], k) => {
        const stage = k < 7 ? 0 : k < 11 ? k - 6 : 5,
          q = ((now / 2600) % 1) * 7 - stage;
        if (q < 0 || q > 1) return;
        const p = 1 - q,
          m = (ax + bx) / 2;
        c.beginPath();
        c.arc(
          p ** 3 * ax + 3 * p * p * q * m + 3 * p * q * q * m + q ** 3 * bx,
          p ** 3 * ay + 3 * p * p * q * ay + 3 * p * q * q * by + q ** 3 * by,
          3.2,
          0,
          7,
        );
        c.fill();
      });
    },
  },
};

export class Ink {
  constructor(el) {
    this.el = el;
    this.c = el.getContext("2d");
    this.back = sheet(1, 1);
    this.film = new Film();
  }
  size(w, h, ratio) {
    this.w = w;
    this.h = h;
    this.ratio = ratio;
    for (const e of [this.el, this.back]) {
      e.width = w * ratio;
      e.height = h * ratio;
    }
    this.key = "";
  }
  /**
   * Draws scene `name` for reading r, with pixel (i, j) picked, at film frame f. `live(row, column)` is the
   * height of the water at this moment, and `now` a clock in milliseconds, or 0 to hold everything still.
   */
  draw(name, r, i, j, f, live, now) {
    const s = scenes[name],
      key = `${name} ${s.pixels ? i * COLS + j : s.column ? j : ""} ${r.id}`;
    if (key !== this.key) {
      if (name !== this.name || !this.key) {
        this.from = now && this.name && this.name !== name ? this.box : null;
        this.born = now;
        this.name = name;
      }
      this.key = key;
      this.g = s.layout(this.w, this.h);
      this.data = s.prepare?.(r, i * COLS + j);
      const b = this.back.getContext("2d");
      b.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
      b.clearRect(0, 0, this.w, this.h);
      s.still(b, this.g, this.data);
    }
    const c = this.c,
      age = now ? now - this.born : 1e9,
      film = this.g.film,
      t = this.from ? smooth(0, 700, age) : 1,
      box = film && this.from && t < 1 ? Object.fromEntries("xywh".split("").map((k) => [k, this.from[k] + (film[k] - this.from[k]) * t])) : film;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.el.width, this.el.height);
    const opening = !film && now && age < 2600;
    if (!opening) {
      c.globalAlpha = film ? smooth(0.45, 1, t) : 1;
      c.drawImage(this.back, 0, 0);
    }
    c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    if (opening) {
      if (this.from && age < 500) {
        c.globalAlpha = 1 - age / 500;
        picture(c, this.film.el, this.from.x, this.from.y, this.from.w, this.from.h);
        c.globalAlpha = 1;
      }
      s.still(c, this.g, this.data, age / 2600, this.from);
      return;
    }
    if (film) {
      c.globalAlpha = 1;
      picture(c, this.film.el, box.x, box.y, box.w, box.h);
      this.box = box;
      if (t < 1 && this.from) {
        c.globalAlpha = smooth(0.7, 1, t);
        if (t < 0.7) return;
      }
      if (s.pixels > 1) marker(c, film, i + 1, j, TEAL);
      if (s.pixels) marker(c, film, i, j, INK);
    }
    s.move(c, this.g, this.data, f, live, now);
    c.globalAlpha = 1;
  }
  /** Which film pixel a point on the stage is over. */
  pixel(x, y) {
    const b = this.g?.film;
    if (!b || x < b.x || y < b.y || x >= b.x + b.w || y >= b.y + b.h) return null;
    return [
      Math.min(ROWS - 3, EDGE + (((y - b.y) / b.h) * SHOWN | 0)),
      (((x - b.x) / b.w) * COLS) | 0,
    ];
  }
}
