// The beach and the sea on the page: seabed shape, and the waves that arrive.
export const N = 192,
  M = 160,
  DX = 2.5; // rows from offshore to sand, columns along the beach
export const WIDTH = M * DX,
  SHORE = 440; // the waterline sits 440 m from the first row
const G = 9.81,
  B = 1 / 15;

const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const around = (y, c) => {
  let d = (y - c) % WIDTH;
  if (d > WIDTH / 2) d -= WIDTH;
  if (d < -WIDTH / 2) d += WIDTH;
  return d;
};

/** A sandbar 105 m out, cut by channels. Depth is in metres, negative on dry sand. */
export function makeBeach({
  bar = 1.65,
  channels = [{ y: 235, wide: 32, deep: 1.6, skew: 0.12 }],
  out = 74,
  tide = 0,
} = {}) {
  const d = new Float32Array(N * M);
  for (let i = 0; i < N; i++)
    for (let j = 0; j < M; j++) {
      const y = j * DX,
        w = (2 * Math.PI) / WIDTH;
      const s = SHORE + 5 * Math.sin(w * y + 1) + 3 * Math.sin(2 * w * y + 4) - i * DX;
      let h = s < 0 ? s * 0.07 : 1.35 * (1 - Math.exp((-s * 0.075) / 1.35)) + 0.0145 * s;
      const centre = out + 7 * Math.sin(w * y * 2 + 0.6) + 4 * Math.sin(w * y * 3 + 2);
      let crest = 1 + 0.06 * Math.sin(3 * w * y + 1);
      for (const c of channels)
        crest *= 1 - c.deep * Math.exp(-((around(y, c.y + c.skew * (s - out)) / c.wide) ** 2));
      if (s > 0) h -= bar * crest * Math.exp(-(((s - centre) / (s > centre ? 30 : 20)) ** 2));
      if (s > 0) h += 0.35 * Math.exp(-(((s - centre + 48) / 22) ** 2));
      if (s > 12) h = Math.max(h, 0.3);
      h = clamp(h + (s > -8 ? tide : 0), -1.5, 7.2);
      d[i * M + j] = lerp(7.2, h, smooth(60, 95, i * DX));
    }
  return d;
}

export function wavenumber(w, d) {
  let k = w / Math.sqrt(G * d);
  for (let n = 0; n < 60; n++) {
    const q = (k * d) ** 2;
    k = 0.5 * k + (0.5 * w) / Math.sqrt((G * d * (1 + B * q)) / (1 + (B + 1 / 3) * q));
  }
  return k;
}

/** Random directional waves from a JONSWAP spectrum, as [amplitude, kx, ky, frequency, phase]. */
export function makeSea({ height = 1.05, period = 10, angle = 2, spread = 9, count = 24, seed = 7 } = {}) {
  const r = random(seed),
    normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const fp = 1 / period,
    f = Array.from({ length: count }, () => lerp(0.65, 2.2, r()) * fp)
      .sort((a, b) => a - b)
      .map((x) => Math.min(x, 0.32));
  const amp = f.map((x, i) => {
    const s = x < fp ? 0.07 : 0.09;
    const e =
      x ** -5 * Math.exp(-1.25 * (fp / x) ** 4) * 3.3 ** Math.exp(-((x - fp) ** 2) / (2 * s * s * fp * fp));
    const df = (f[Math.min(i + 1, count - 1)] - f[Math.max(i - 1, 0)]) / (i && i < count - 1 ? 2 : 1);
    return Math.sqrt(e * Math.max(df, 1e-5));
  });
  const total = Math.sqrt(amp.reduce((a, x) => a + x * x, 0) / 2);
  return f.map((x, i) => {
    const w = 2 * Math.PI * x,
      k = wavenumber(w, 7.2),
      th = ((angle + spread * normal()) * Math.PI) / 180;
    let ky = (Math.round((k * Math.sin(th) * WIDTH) / (2 * Math.PI)) * 2 * Math.PI) / WIDTH;
    if (Math.abs(ky) > 0.6 * k) ky = 0;
    return [(amp[i] * height) / 4 / total, Math.sqrt(k * k - ky * ky), ky, w, r() * 2 * Math.PI];
  });
}
