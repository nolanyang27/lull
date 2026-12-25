// Thin wrapper around surf.wasm.
import { N, M, DX, SHORE, clamp, smooth } from "./beach.js";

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
    this.froth = new Float32Array(N * M);
    this.now = new Float32Array(N * M);
    this.often = new Float32Array(N * M);
    this.you = null; // someone floating, and where they have got to
  }
  /** Puts one person in the water. They only float: the simulated current moves them. */
  drop(x, y, id) {
    this.you = { x, y, id, t: 0 };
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
   * wherever waves have kept breaking, as it does on a real sandbar. Foam that has
   * drifted to where waves seldom break is drawn faint. For the picture only.
   */
  linger(seconds) {
    const keep = Math.exp(-seconds / 15),
      f = this.read("foam", this.now),
      often = this.read("breaking", this.often),
      s = this.froth;
    for (let n = 0; n < s.length; n++) {
      const g = smooth(0.1, 0.3, often[n]);
      s[n] = Math.max(f[n] * (0.12 + 0.88 * g), s[n] * keep, 0.7 * g);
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
      const p = this.you;
      if (!p) continue;
      const u = this.at("velx", p.x, p.y),
        v = this.at("vely", p.x, p.y);
      p.x = clamp(p.x + u * DT, 5, SHORE + 20);
      p.y += v * DT;
      p.t += DT;
    }
  }
}
