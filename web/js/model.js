// Thin wrapper around surf.wasm, plus the swimmers that ride on it.
import { N, M, DX, WIDTH, SHORE, clamp, random, smooth } from "./beach.js";

export const DT = 0.125;
export const STATE = ["eta", "fluxx", "fluxy", "foam", "meanu", "meanv", "breaking"];
const FIELDS = [
  "depth",
  "eta",
  "fluxx",
  "fluxy",
  "velx",
  "vely",
  "foam",
  "breaking",
  "meanu",
  "meanv",
  "meaneta",
];

export class Surf {
  static async load(bytes) {
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return new Surf(instance.exports);
  }
  constructor(x) {
    this.x = x;
    x.init(N, M, DX, DT, 0.003, 90);
    this.S = x.stride();
    this.O = x.origin();
    const heap = new Float32Array(x.memory.buffer);
    for (const f of FIELDS) this[f] = heap.subarray(x[f]() >> 2);
    this.sea = ["waves", "wavekx", "waveky", "wavew", "wavephase"].map((f) =>
      heap.subarray(x[f]() >> 2, (x[f]() >> 2) + 64),
    );
    this.swimmers = [];
    this.froth = new Float32Array(N * M);
    this.now = new Float32Array(N * M);
    this.often = new Float32Array(N * M);
    this.out = new Float32Array(N * M);
  }
  bed(d, fresh) {
    for (let i = 0; i < N; i++) this.depth.set(d.subarray(i * M, i * M + M), this.O + i * this.S);
    this.x.bed();
    if (fresh) this.x.still();
  }
  waves(list) {
    list.forEach((w, n) => w.forEach((v, k) => (this.sea[k][n] = v)));
    this.x.setwaves(list.length);
  }
  restore(bin, { time, scale }) {
    const a = new Int16Array(bin);
    STATE.forEach((f, k) => {
      for (let i = 0; i < N; i++)
        for (let j = 0; j < M; j++) this[f][this.O + i * this.S + j] = a[(k * N + i) * M + j] * scale[k];
    });
    this.x.setclock(time);
  }
  get time() {
    return this.x.clock();
  }
  read(f, out) {
    for (let i = 0; i < N; i++)
      out.set(this[f].subarray(this.O + i * this.S, this.O + i * this.S + M), i * M);
    return out;
  }
  /**
   * Foam to draw. Fresh foam fades over fifteen seconds or so, and a thin lace stays
   * wherever waves have kept breaking, as it does on a real sandbar. For the picture only,
   * foam is thinned in the outgoing current so that the gap can be seen.
   */
  linger(seconds) {
    const keep = Math.exp(-seconds / 15),
      f = this.read("foam", this.now),
      often = this.read("breaking", this.often),
      out = this.read("meanu", this.out),
      s = this.froth;
    for (let n = 0; n < s.length; n++) {
      const g = smooth(0.13, 0.36, often[n]),
        thin = 1 - 0.9 * smooth(0.12, 0.4, -out[n]);
      s[n] = Math.max(f[n] * (0.2 + 0.8 * g) * thin, s[n] * keep * Math.sqrt(thin), 0.7 * g * thin);
    }
    return s;
  }
  at(f, x, y) {
    const a = clamp(x / DX, 0, N - 1.001),
      b = (((y / DX) % M) + M) % M,
      i = a | 0,
      j = b | 0,
      u = a - i,
      v = b - j,
      k = (j + 1) % M;
    const p = this[f],
      r = this.O + i * this.S,
      s = r + this.S;
    return (p[r + j] * (1 - v) + p[r + k] * v) * (1 - u) + (p[s + j] * (1 - v) + p[s + k] * v) * u;
  }
  step(n) {
    for (; n > 0; n--) {
      this.x.step(1);
      if (Math.round(this.time / DT) % 4 === 0) this.linger(4 * DT);
      for (const s of this.swimmers) if (!s.done) swim(this, s);
    }
  }
}

/** Moves one person for one time step. Below waist depth they can stand and walk in. */
export function swim(surf, s) {
  const h = surf.at("eta", s.x, s.y) + surf.at("depth", s.x, s.y);
  let u = surf.at("velx", s.x, s.y),
    v = surf.at("vely", s.x, s.y);
  s.t += DT;
  if (h < 0.9 && s.plan !== "drift" && s.t > 2) {
    u = u * 0.3 + 0.5;
    v *= 0.3;
  } else if (s.plan === "in") u += s.speed;
  else if (s.plan === "along") {
    // sideways until the outward current has faded or 50 m are behind them, then in at an angle
    const across = Math.abs(s.y - s.y0);
    if (!s.turned && across > 20 && (across > 50 || surf.at("meanu", s.x, s.y) > -0.1)) s.turned = true;
    if (s.turned) {
      u += s.speed * 0.8;
      v += s.speed * s.side * (across < 130 ? 0.6 : 0);
    } else v += s.speed * s.side;
  }
  s.x = clamp(s.x + u * DT, 5, SHORE + 20);
  s.y += v * DT;
  s.far = Math.max(s.far, SHORE - s.x);
  s.path += Math.hypot(u, v) * DT;
  if (h < 0.55 && s.t > 3 && s.plan !== "drift") s.done = "ashore";
}
/** The same crowd for each plan, scattered over the gap. Whether someone turns left or right is a coin toss. */
export function crowd(gap, each = 24, speed = 0.5, seed = 12) {
  const r = random(seed),
    list = [];
  for (let k = 0; k < each; k++) {
    const x = SHORE - 58 - r() * 26,
      y = gap - 18 + r() * 32,
      side = r() < 0.5 ? -1 : 1;
    for (const plan of ["in", "along", "drift"]) list.push({ x, y, plan, side, speed });
  }
  return list;
}
export const person = (x, y, plan = "drift", side = 1, speed = 0.5) => ({
  x,
  y,
  y0: y,
  x0: x,
  plan,
  side,
  speed,
  t: 0,
  far: SHORE - x,
  path: 0,
  turned: false,
  done: "",
});
