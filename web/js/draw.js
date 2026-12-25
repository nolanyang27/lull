// The flat drawings on the stage: the film, one pixel's waves, two pixels compared, the network.
import { clamp, smooth } from "./beach.js";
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
    still(c, g, d) {
      const { w, h, pad, top, text } = g,
        room = h - top - (h > 520 ? 60 : 24),
        cell = Math.min((w * 0.27) / 5, room / 11.6),
        gap = cell * 0.12;
      type(c, text);
      // 52 maps in
      const x0 = pad,
        tall = cell * 11,
        y0 = top + text + 12 + (room - text - 12 - tall) / 2;
      d.ins.forEach((el, k) =>
        picture(c, el, x0 + (k % 5) * cell, y0 + ((k / 5) | 0) * cell, cell - gap, cell - gap),
      );
      words(c, "52 maps in", x0, y0 - 10, INK);
      // down to a coarse view and back up
      const xs = [0.375, 0.465, 0.555, 0.645, 0.735].map((f) => f * w),
        size = w * 0.07,
        drop = [0, 1, 2, 1, 0].map((k) => k * room * 0.085),
        y1 = y0 + (tall - size * 4.4 - drop[2]) / 2;
      c.strokeStyle = LINE;
      c.lineWidth = 1.5;
      const link = (ax, ay, bx, by) => {
        c.beginPath();
        c.moveTo(ax, ay);
        c.bezierCurveTo((ax + bx) / 2, ay, (ax + bx) / 2, by, bx, by);
        c.stroke();
      };
      const mid = (k) => y1 + drop[k] + size * 2.15;
      for (let k = -3; k < 4; k++) link(x0 + cell * 5, y0 + tall * (0.5 + k * 0.12), xs[0] - 4, mid(0) + k * size * 0.3);
      for (let k = 0; k < 4; k++) link(xs[k] + size, mid(k), xs[k + 1], mid(k + 1));
      d.levels.forEach((col, k) =>
        col.forEach((el, m) => picture(c, el, xs[k], y1 + drop[k] + m * size * 1.1, size, size)),
      );
      words(c, "659,372 weights", (xs[0] + xs[4] + size) / 2, y0 - 10, INK, "center");
      // four maps out
      const out = Math.min(w * 0.15, (tall - 3 * (text + 14)) / 4),
        x2 = w - pad - out,
        rise = (tall + 4) / 4;
      ["Depth", "Current", "Sideways", "Doubt"].forEach((name, k) => {
        const y = y0 + k * rise;
        link(xs[4] + size, mid(4), x2 - 4, y + out / 2);
        c.imageSmoothingEnabled = true;
        c.drawImage(d.outs[k], x2, y, out, out);
        c.fillStyle = TANK; // so the name can be read where a line crosses it
        c.fillRect(x2 + out - c.measureText(name).width - 6, y + out + 2, c.measureText(name).width + 6, text + 3);
        words(c, name, x2 + out, y + out + text + 1, k < 2 ? INK : SOFT, "right");
      });
      words(c, "4 out", x2 + out, y0 - 10, INK, "right");
    },
    move() {},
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
  /** Draws scene `name` for reading r, with pixel (i, j) picked, at film frame f. */
  draw(name, r, i, j, f) {
    const s = scenes[name],
      key = `${name} ${s.pixels ? i * COLS + j : ""} ${r.id}`;
    if (key !== this.key) {
      this.key = key;
      this.g = s.layout(this.w, this.h);
      this.data = s.prepare?.(r, i * COLS + j);
      const b = this.back.getContext("2d");
      b.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
      b.clearRect(0, 0, this.w, this.h);
      s.still(b, this.g, this.data);
    } else if (!this.g.film) return; // nothing on this one moves
    const c = this.c;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.el.width, this.el.height);
    c.drawImage(this.back, 0, 0);
    c.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    if (this.g.film) {
      const { x, y, w, h } = this.g.film;
      picture(c, this.film.el, x, y, w, h);
      if (s.pixels > 1) marker(c, this.g.film, i + 1, j, TEAL);
      if (s.pixels) marker(c, this.g.film, i, j, INK);
    }
    s.move(c, this.g, this.data, f);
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
