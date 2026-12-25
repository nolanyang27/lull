// Reads the seabed from the surface: a virtual camera, wave features, and the network.
import { unzip } from "./pack.js";
import { N, M, DX } from "./beach.js";

export const ROWS = N / 2,
  COLS = M / 4; // one camera pixel covers 5 m by 10 m
export const SEG = 256,
  FIRST = 7,
  BANDS = 10,
  P = ROWS * COLS;
export const CHANNELS = 5 * BANDS + 2;

/** Films the water twice a second, the way a camera on the dune would see it. */
export class Camera {
  constructor(seed = 1) {
    this.video = new Float32Array(512 * P);
    this.clear();
    const cx = 480,
      cy = 200;
    this.gx = new Float32Array(P);
    this.gy = new Float32Array(P);
    for (let i = 0, n = 0; i < ROWS; i++)
      for (let j = 0; j < COLS; j++, n++) {
        const x = i * 5 - cx,
          y = j * 10 - cy,
          r = Math.hypot(x, y) + 1;
        this.gx[n] = x / r;
        this.gy[n] = y / r;
      }
    this.s = seed;
  }
  clear() {
    this.count = 0;
  }
  noise() {
    let t = 0;
    for (let k = 0; k < 4; k++) {
      this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
      t += this.s / 4294967296;
    }
    return (t - 2) * 1.732;
  }
  shoot(eta, foam, bed) {
    const f = this.video.subarray((this.count % 512) * P, ((this.count % 512) + 1) * P);
    this.count++;
    for (let i = 0, n = 0; i < ROWS; i++)
      for (let j = 0; j < COLS; j++, n++) {
        const r = i * 2,
          c = j * 4,
          k = r * M + c,
          wet = eta[k] + bed[k] > 0.05;
        const sx = wet && r > 1 && r < N - 1 ? (eta[k + M] - eta[k - M]) / (2 * DX) : 0;
        const sy = wet ? (eta[r * M + ((c + 1) % M)] - eta[r * M + ((c + M - 1) % M)]) / (2 * DX) : 0;
        const v =
          0.36 +
          1.1 * (sx * this.gx[n] + sy * this.gy[n]) +
          0.3 * Math.sqrt(Math.max(0, foam[k])) * (0.9 + 0.1 * this.noise()) +
          0.008 * this.noise();
        f[n] = Math.min(1, Math.max(0, v));
      }
    return f;
  }
  /** Frames in time order, or null while there are too few. */
  clip() {
    const n = Math.min(512, this.count) & ~127;
    if (n < SEG) return null;
    const out = new Float32Array(n * P);
    for (let t = 0; t < n; t++) {
      const s = ((this.count - n + t) % 512) * P;
      out.set(this.video.subarray(s, s + P), t * P);
    }
    return { video: out, frames: n };
  }
}

const cosT = new Float64Array(SEG),
  sinT = new Float64Array(SEG),
  hann = new Float64Array(SEG),
  rev = new Uint16Array(SEG);
for (let k = 0; k < SEG; k++) {
  cosT[k] = Math.cos((2 * Math.PI * k) / SEG);
  sinT[k] = -Math.sin((2 * Math.PI * k) / SEG);
  hann[k] = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / SEG);
  let r = 0;
  for (let b = 0; b < 8; b++) if (k & (1 << b)) r |= 128 >> b;
  rev[k] = r;
}
function fft(re, im) {
  for (let i = 0; i < SEG; i++) {
    const j = rev[i];
    if (j > i) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= SEG; len <<= 1)
    for (let i = 0, h = len >> 1, st = SEG / len; i < SEG; i += len)
      for (let j = 0; j < h; j++) {
        const c = cosT[j * st],
          s = sinT[j * st],
          a = i + j,
          b = a + h,
          x = re[b] * c - im[b] * s,
          y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
}
const percentile = (a, q) => {
  const s = Float32Array.from(a).sort(),
    k = (q / 100) * (s.length - 1),
    i = Math.floor(k);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (k - i);
};

/** The same features as sim/features.py: how each wave frequency travels between pixels. */
export function features({ video, frames }, rows = ROWS, cols = COLS) {
  const p = rows * cols,
    out = new Float32Array(CHANNELS * p),
    K = 2 * BANDS;
  const re = new Float64Array(SEG),
    im = new Float64Array(SEG),
    fr = new Float64Array(p * K),
    fi = new Float64Array(p * K),
    vary = new Float64Array(p).fill(1e-9);
  const acc = Array.from({ length: 5 }, () => new Float64Array(BANDS * p));
  for (let s = 0; s + SEG <= frames; s += SEG / 2) {
    for (let n = 0; n < p; n++) {
      let mean = 0;
      for (let t = 0; t < SEG; t++) mean += video[(s + t) * p + n];
      mean /= SEG;
      for (let t = 0; t < SEG; t++) {
        re[t] = (video[(s + t) * p + n] - mean) * hann[t];
        im[t] = 0;
      }
      fft(re, im);
      for (let k = 3; k < 65; k++) vary[n] += re[k] * re[k] + im[k] * im[k];
      for (let k = 0; k < K; k++) {
        fr[n * K + k] = re[FIRST + k];
        fi[n * K + k] = im[FIRST + k];
      }
    }
    for (let i = 0, n = 0; i < rows; i++)
      for (let j = 0; j < cols; j++, n++)
        for (let k = 0; k < K; k++) {
          const a = n * K + k,
            o = (k >> 1) * p + n,
            ar = fr[a],
            ai = fi[a];
          acc[0][o] += ar * ar + ai * ai;
          if (i < rows - 1) {
            const b = a + cols * K;
            acc[1][o] += ar * fr[b] + ai * fi[b];
            acc[2][o] += ar * fi[b] - ai * fr[b];
          }
          if (j < cols - 1) {
            const b = a + K;
            acc[3][o] += ar * fr[b] + ai * fi[b];
            acc[4][o] += ar * fi[b] - ai * fr[b];
          }
        }
  }
  for (let i = 0, n = 0; i < rows; i++)
    for (let j = 0; j < cols; j++, n++) {
      const vx = i < rows - 1 ? Math.sqrt(vary[n] * vary[n + cols]) : 1,
        vy = j < cols - 1 ? Math.sqrt(vary[n] * vary[n + 1]) : 1;
      for (let b = 0; b < BANDS; b++) {
        const o = b * p + n;
        [vary[n], vx, vx, vy, vy].forEach((v, c) => (out[c * BANDS * p + o] = (4 * acc[c][o]) / v));
      }
    }
  const mean = new Float32Array(p),
    sd = new Float32Array(p);
  for (let n = 0; n < p; n++) {
    let a = 0,
      b = 0;
    for (let t = 0; t < frames; t++) {
      const v = video[t * p + n];
      a += v;
      b += v * v;
    }
    a /= frames;
    mean[n] = a;
    sd[n] = Math.sqrt(Math.max(0, b / frames - a * a));
  }
  const lo = percentile(mean, 10),
    hi = percentile(mean, 98),
    top = percentile(sd, 95) + 1e-3;
  for (let n = 0; n < p; n++) {
    out[5 * BANDS * p + n] = (mean[n] - lo) / (hi - lo + 0.03);
    out[(5 * BANDS + 1) * p + n] = sd[n] / top;
  }
  return out;
}

/** The wave period in the middle of band b, in seconds. */
export const period = (b) => SEG / 2 / (FIRST + 2 * b + 0.5);

/**
 * What the textbook says, with no network: how deep is the water between pixel n and
 * the next one toward the beach, judging by one band of waves?
 */
export function textbook(feat, b, n, p = ROWS * COLS) {
  const re = feat[(BANDS + b) * p + n],
    im = feat[(2 * BANDS + b) * p + n],
    w = (2 * Math.PI) / period(b);
  const turn = -Math.atan2(im, re), // the delay, as an angle
    delay = turn / w, // in seconds
    speed = 5 / delay, // m/s: the pixels are 5 m apart
    k = w / speed, // how tightly packed the waves are
    depth = Math.atanh((w * w) / (9.81 * k)) / k;
  return { delay, speed, depth, weight: Math.hypot(re, im) };
}
/** The textbook answer for every pixel: the middle one of the ten bands, counting strong waves more. */
export function textbookMap(feat) {
  const out = new Float32Array(P).fill(NaN);
  for (let n = 0; n < P - COLS; n++) {
    const all = [];
    for (let b = 0; b < BANDS; b++) {
      const t = textbook(feat, b, n);
      if (t.delay > 0 && t.depth > 0) all.push(t);
    }
    all.sort((x, y) => x.depth - y.depth);
    let half = all.reduce((a, t) => a + t.weight, 0) / 2;
    for (const t of all) if ((half -= t.weight) <= 0) {
      out[n] = Math.min(t.depth, 9);
      break;
    }
  }
  return out;
}

/** The wave timings averaged with those of the eight pixels around, which calms the noise. */
export function blend(feat) {
  const out = feat.slice();
  for (let c = BANDS; c < 3 * BANDS; c++)
    for (let i = 0; i < ROWS - 1; i++)
      for (let j = 0; j < COLS; j++) {
        let sum = 0,
          count = 0;
        for (let r = Math.max(0, i - 1); r <= Math.min(ROWS - 2, i + 1); r++)
          for (let k = Math.max(0, j - 1); k <= Math.min(COLS - 1, j + 1); k++, count++) sum += feat[(c * ROWS + r) * COLS + k];
        out[(c * ROWS + i) * COLS + j] = sum / count;
      }
  return out;
}

/** Runs the trained network. `spec` lists the tensors in the weight file, which sim/export.py packs. */
export class Reader {
  static async load(wasm, packed, spec) {
    const [{ instance }, bytes] = await Promise.all([WebAssembly.instantiate(wasm, {}), unzip(packed)]),
      count = bytes.length / 2;
    const r = new Reader();
    r.x = instance.exports;
    r.spec = spec;
    r.room(count * 4 + 1e6);
    r.top = r.x.base();
    r.at = {};
    const f = new Float32Array(r.x.memory.buffer),
      q = Int16Array.from({ length: count }, (_, k) => bytes[k] | (bytes[count + k] << 8));
    for (const { name, start, size, scale } of spec.tensors) {
      const p = r.alloc(size);
      for (let k = 0; k < size; k++)
        f[(p >> 2) + k] = q[start + k] * scale[Math.floor((k * scale.length) / size)];
      r.at[name] = p;
    }
    r.mark = r.top;
    return r;
  }
  room(bytes) {
    const m = this.x.memory,
      more = bytes - m.buffer.byteLength;
    if (more > 0) m.grow(Math.ceil(more / 65536));
  }
  alloc(n) {
    const p = this.top;
    this.top += (n * 4 + 63) & ~63;
    return p;
  }
  mix(name, x, ci, co, n) {
    const y = this.alloc(co * n);
    this.x.conv1(x, y, this.at[name + ".weight"], this.at[name + ".bias"], ci, co, n);
    return y;
  }
  block(name, x, c, h, w) {
    const a = this.scratch,
      b = a + ((c * h * w * 4 + 63) & ~63),
      pad = b + ((c * h * w * 4 + 63) & ~63);
    this.x.conv3(x, a, this.at[name + ".a.weight"], this.at[name + ".a.bias"], pad, c, h, w);
    this.x.conv3(a, b, this.at[name + ".b.weight"], this.at[name + ".b.bias"], pad, c, h, w);
    this.x.add(x, b, c * h * w);
  }
  /** `peek`, if given, collects a few of the maps inside the network, for the page to show. */
  run(feat, h = ROWS, w = COLS, peek) {
    this.top = this.mark;
    const [A, B, C] = this.spec.widths;
    this.room(this.mark + 40 * C * (h + 2) * (w + 2));
    const n = h * w,
      X = this.x;
    this.scratch = this.alloc(C * n * 3 + 3 * C * (h + 2) * (w + 2));
    const heap = () => new Float32Array(X.memory.buffer),
      inp = this.alloc(feat.length),
      save = (x, h, w) => peek?.push({ h, w, maps: heap().slice(x >> 2, (x >> 2) + 4 * h * w) });
    heap().set(feat, inp >> 2);
    const a = this.mix("stem", inp, CHANNELS, A, n);
    this.block("d0.0", a, A, h, w);
    this.block("d0.1", a, A, h, w);
    save(a, h, w);
    let t = this.alloc((A * n) / 4);
    X.halve(a, t, A, h, w);
    const b = this.mix("t1", t, A, B, n / 4);
    this.block("d1.0", b, B, h / 2, w / 2);
    this.block("d1.1", b, B, h / 2, w / 2);
    save(b, h / 2, w / 2);
    t = this.alloc((B * n) / 16);
    X.halve(b, t, B, h / 2, w / 2);
    const c = this.mix("t2", t, B, C, n / 16);
    for (const k of [0, 1, 2]) this.block("d2." + k, c, C, h / 4, w / 4);
    save(c, h / 4, w / 4);
    t = this.alloc((C * n) / 4);
    X.twice(c, t, C, h / 4, w / 4);
    X.add(b, this.mix("u1", t, C, B, n / 4), (B * n) / 4);
    this.block("e1", b, B, h / 2, w / 2);
    save(b, h / 2, w / 2);
    t = this.alloc(B * n);
    X.twice(b, t, B, h / 2, w / 2);
    X.add(a, this.mix("u0", t, B, A, n), A * n);
    this.block("e0", a, A, h, w);
    save(a, h, w);
    X.relu(a, A * n);
    const o = this.mix("out", a, A, 4, n) >> 2,
      f = heap(),
      { scale, shift } = this.spec;
    const get = (k) => f.slice(o + k * n, o + (k + 1) * n).map((v) => v * scale[k] + shift[k]);
    return {
      depth: get(0),
      spread: get(1).map((v) => Math.exp(Math.min(3, Math.max(-6, v)))),
      um: get(2),
      vm: get(3),
    };
  }
}
