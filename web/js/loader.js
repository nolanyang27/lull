// The loading screen: a block of sea turns in the dark while a curtain of light crosses it, from open water to the
// beach, and uncovers the seabed as far as the downloads have got. Then a wave washes the whole screen away.
// It runs in its own thread, so it stays smooth while the page is being put together.
import { N, M, DX, WIDTH, SHORE, makeBeach, clamp, smooth, random } from "./beach.js";

const FIRST = 38, // the first row of sand the block shows, 95 m from the edge
  ROWS = 146,
  COLS = 41,
  TALL = 6, // depths and waves are drawn this much taller
  sand = makeBeach(),
  at = (r, c) => Math.min(N - 1, FIRST + r) * M + ((c * 4) % M),
  X = (c) => c * 4 * DX - WIDTH / 2,
  Z = (r) => (FIRST + r) * DX - SHORE;
const depth = Float32Array.from({ length: ROWS * COLS }, (_, n) => sand[at((n / COLS) | 0, n % COLS)]);
// Waves slow down over shallow sand, so their crests fall behind there and bunch up.
const swell = [
  [0.36, 10, 0],
  [0.2, 7.1, 2],
  [0.13, 5.2, -3],
].map(([high, period, slant]) => {
  const w = (2 * Math.PI) / period,
    lag = new Float32Array(ROWS * COLS);
  for (let c = 0; c < COLS; c++)
    for (let r = 0; r < ROWS; r++)
      lag[r * COLS + c] =
        (r ? lag[(r - 1) * COLS + c] : (slant * 2 * Math.PI * c) / (COLS - 1)) + (w * DX) / Math.sqrt(9.81 * Math.max(0.35, depth[r * COLS + c]));
  return { high, w, lag };
});
const r01 = random(3),
  drops = Array.from({ length: 260 }, () => [r01(), r01() ** 2, r01()]),
  drift = Array.from({ length: 110 }, () => [r01(), r01(), r01()]);
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k),
  rgb = (c) => `rgb(${c.map((v) => Math.min(255, Math.max(0, v)) | 0).join()})`;
/** How much light a slope catches, with the sun low on the left behind the block. */
const lit = (dx, dz) => (0.62 * dx + 0.42 * dz + 0.66) / Math.hypot(dx, dz, 1);
// the seabed never changes, so neither do its colours: sand in the shallows, then green, then blue
const ground = Array.from({ length: ROWS * COLS }, (_, n) => {
  const r = Math.min(ROWS - 2, (n / COLS) | 0),
    c = Math.min(COLS - 2, n % COLS),
    k = r * COLS + c,
    d = depth[k],
    l = lit((depth[k + 1] - depth[k]) * 0.75, (depth[k + COLS] - depth[k]) * 3);
  let hue = mix([238, 176, 104], [44, 126, 128], smooth(0.7, 2.6, d));
  hue = mix(hue, [14, 50, 78], smooth(2.4, 6, d));
  return rgb(hue.map((v) => v * (0.12 + 1.15 * Math.max(0, l) ** 1.7)));
});
// the water's colours, by how much light it catches and how much foam there is
const SHADES = 48,
  FOAM = 12,
  sea = Array.from({ length: SHADES * FOAM }, (_, n) => {
    const l = ((n / FOAM) | 0) / (SHADES - 1),
      f = (n % FOAM) / (FOAM - 1);
    let hue = mix([3, 20, 28], [16, 92, 102], smooth(0, 0.6, l));
    hue = mix(hue, [120, 214, 206], smooth(0.55, 1, l));
    return rgb(mix(hue, [250, 252, 248], f));
  });

/** Starts drawing on a canvas, and says when the first frame is up and when the last one is gone. Returns the function that tells it what is new: size, progress, still or go. */
export function play(canvas, say) {
  const g = canvas.getContext("2d"),
    next = globalThis.requestAnimationFrame || ((f) => setTimeout(() => f(performance.now()), 16)),
    px = new Float32Array(ROWS * COLS),
    py = new Float32Array(ROWS * COLS), // the water on the screen
    bx = new Float32Array(ROWS * COLS),
    by = new Float32Array(ROWS * COLS), // the seabed on the screen
    white = new Float32Array(ROWS * COLS),
    high = new Float32Array(ROWS * COLS),
    wx = [new Float32Array(ROWS), new Float32Array(COLS)],
    wy = [new Float32Array(ROWS), new Float32Array(COLS)]; // the foot of the two sides that face us
  let W = 1,
    H = 1,
    goal = 0,
    p = 0,
    t = 0,
    leaving = -1,
    still = false,
    last = 0,
    begun = "",
    held = 0; // how long since the last news of the downloads

  function look() {
    // the camera drops in close to the water, then backs away and keeps turning
    const k = still ? 1 : 1 - (1 - clamp(t / 1.9)) ** 3,
      turn = -1.15 + 0.5 * k + t * 0.03,
      far = 250 + 230 * k,
      up = 0.24 + 0.38 * k,
      wide = W > H * 1.15;
    const eye = [Math.sin(turn) * Math.cos(up) * far, Math.sin(up) * far, Math.cos(turn) * Math.cos(up) * far],
      mid = [0, -8, -158];
    const f = Math.hypot(...eye),
      F = eye.map((v) => -v / f),
      R = [-F[2], 0, F[0]].map((v) => v / Math.hypot(F[0], F[2])),
      U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]],
      size = wide ? Math.min(W * 0.8, H * 1.2) : Math.min(W * 1.02, H),
      cx = W * (wide ? 0.61 : 0.5),
      cy = H * (wide ? 0.46 : 0.4);
    return (x, y, z, i, ax, ay) => {
      const a = x - mid[0] - eye[0],
        b = y - mid[1] - eye[1],
        c = z - mid[2] - eye[2],
        d = Math.max(12, a * F[0] + b * F[1] + c * F[2]);
      ax[i] = cx + ((a * R[0] + c * R[2]) / d) * size;
      ay[i] = cy - ((a * U[0] + b * U[1] + c * U[2]) / d) * size;
    };
  }
  /** One line through a row (or a column) of points. */
  const along = (ax, ay, from, step, count) => {
    g.moveTo(ax[from], ay[from]);
    for (let k = 1; k < count; k++) g.lineTo(ax[from + k * step], ay[from + k * step]);
  };
  const stroke = (style, width, path) => {
    g.beginPath();
    path();
    g.strokeStyle = style;
    g.lineWidth = width;
    g.stroke();
  };

  function draw() {
    const see = look(),
      u = Math.max(1, Math.min(W, H) / 700), // a line's width
      rise = still ? 1 : smooth(0, 1.1, t); // the sea starts out flat
    g.globalCompositeOperation = "source-over";
    g.clearRect(0, 0, W, H);
    const back = g.createRadialGradient(W * 0.6, H * 0.42, 0, W * 0.6, H * 0.42, Math.max(W, H) * 0.7);
    back.addColorStop(0, "#0a2731");
    back.addColorStop(0.55, "#06141a");
    back.addColorStop(1, "#04080a");
    g.fillStyle = back;
    g.fillRect(0, 0, W, H);

    for (let r = 0, n = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++, n++) {
        const d = depth[n];
        let h = 0;
        for (const s of swell) {
          const q = Math.cos(s.lag[n] - s.w * t * 2.2);
          h += s.high * (0.5 + 0.5 * q) ** (d < 2.6 ? 2.4 : 1.4) * Math.min(1.7, (7.2 / Math.max(0.4, d)) ** 0.3);
        }
        const most = 0.62 * Math.max(0, d);
        white[n] = d > 0.12 ? smooth(0.55, 1.5, h / (most + 0.05)) * smooth(0.18, 0.5, h) * rise : 0;
        h = high[n] = Math.min(h, most + 0.12) * rise;
        see(X(c), Math.max(h * TALL * 1.25, d < 0 ? -d * TALL : 0), Z(r), n, px, py);
        see(X(c), -d * TALL, Z(r), n, bx, by);
      }

    for (let r = 0; r < ROWS; r++) see(X(0), -7.6 * TALL, Z(r), r, wx[0], wy[0]);
    for (let c = 0; c < COLS; c++) see(X(c), -7.6 * TALL, Z(ROWS - 1), c, wx[1], wy[1]);

    const front = p * (ROWS - 1),
      done = Math.floor(front);
    // one row at a time, from the far side to the near one: water ahead of the light, seabed behind it
    g.lineJoin = "round";
    for (let r = 0; r < ROWS - 1; r++) {
      const open = r < done,
        ax = open ? bx : px,
        ay = open ? by : py,
        a = r * COLS,
        z = a + COLS - 1,
        lx = ax[z] - ax[a],
        ly = ay[z] - ay[a],
        long = lx * lx + ly * ly,
        paint = g.createLinearGradient(ax[a], ay[a], ax[z], ay[z]);
      for (let n = a; n <= z; n++) {
        let tint = ground[n];
        if (!open && depth[n] > 0.02) {
          const m = n < z ? n : n - 1,
            l = lit((high[m] - high[m + 1]) * 1.5, (high[n] - high[n + COLS]) * 4.5) + high[n] * 0.14 - 0.4;
          tint = sea[((clamp(l * 1.2) * (SHADES - 1) + 0.5) | 0) * FOAM + ((clamp(white[n]) * (FOAM - 1) + 0.5) | 0)];
        }
        paint.addColorStop(clamp(((ax[n] - ax[a]) * lx + (ay[n] - ay[a]) * ly) / long), tint);
      }
      g.fillStyle = paint;
      g.beginPath();
      along(ax, ay, a, 1, COLS);
      for (let n = z; n >= a; n--) g.lineTo(ax[n + COLS], ay[n + COLS] + 0.8);
      g.fill();
    }
    // the cut sides of the block
    const side = (from, step, count, k, open) => {
      const tx = open ? bx : px,
        ty = open ? by : py,
        first = open ? 0 : done;
      const wash = g.createLinearGradient(0, ty[from], 0, wy[k][0] + (wy[k][count - 1] - wy[k][0]) * 0.5);
      g.beginPath();
      g.moveTo(tx[from + first * step], ty[from + first * step]);
      for (let i = first; i < (open ? done + 1 : count); i++) g.lineTo(tx[from + i * step], ty[from + i * step]);
      for (let i = (open ? done : count - 1); i >= first; i--) g.lineTo(wx[k][i], wy[k][i]);
      g.closePath();
      wash.addColorStop(0, open ? "#4a3319" : "#0d4650");
      wash.addColorStop(1, open ? "#0b0a09" : "#041016");
      g.fillStyle = wash;
      g.fill();
    };
    side(0, COLS, ROWS, 0, false);
    if (done) side(0, COLS, ROWS, 0, true);
    {
      const last = (ROWS - 1) * COLS;
      g.beginPath();
      along(bx, by, last, 1, COLS);
      for (let c = COLS - 1; c >= 0; c--) g.lineTo(wx[1][c], wy[1][c]);
      g.closePath();
      const ex = bx[last + COLS - 1] - bx[last],
        ey = by[last + COLS - 1] - by[last],
        k = ((wy[1][0] - by[last]) * ex) / (ex * ex + ey * ey),
        wash = g.createLinearGradient(bx[last], by[last], bx[last] - ey * k, by[last] + ex * k);
      wash.addColorStop(0, "#6b4a25");
      wash.addColorStop(1, "#0b0a09");
      g.fillStyle = wash;
      g.fill();
    }
    g.globalCompositeOperation = "lighter";
    // the net over the uncovered sand
    for (let r = 0; r <= done; r += 4) {
      const near = Math.exp(-(front - r) / 14);
      stroke(`rgba(255,201,60,${0.3 + 0.6 * near})`, u * (1 + near), () => along(bx, by, r * COLS, 1, COLS));
    }
    if (done)
      stroke("rgba(255,201,60,.3)", u, () => {
        for (let c = 0; c < COLS; c += 2) along(bx, by, c, COLS, done + 1);
      });
    // the rip, once its gap is uncovered
    const out = smooth(0.72, 0.95, p);
    if (out)
      for (const [a, b, c] of drift) {
        const s = (b + t * (0.3 + 0.25 * c)) % 1,
          z = -28 - s * 78,
          x = 34 + (a - 0.5) * 34 * (1 + s * 1.3) + 9 * s,
          r = clamp((z - Z(0)) / DX, 0, ROWS - 2) | 0,
          m = clamp(Math.round((x + WIDTH / 2) / 10), 0, COLS - 1),
          y = -depth[r * COLS + m] * TALL * 0.55;
        const qx = [0, 0],
          qy = [0, 0];
        see(x, y, z + 9, 0, qx, qy);
        see(x + 1, y, z, 1, qx, qy);
        stroke(`rgba(255,74,46,${out * Math.sin(Math.PI * s) * 0.95})`, u * 2.4, () => along(qx, qy, 0, 1, 2));
      }
    // the water over the uncovered sand, clear as glass
    for (let r = 0; r < done; r += 4) stroke("rgba(110,200,210,.13)", u, () => along(px, py, r * COLS, 1, COLS));
    stroke("rgba(235,246,244,.55)", u * 1.3, () => {
      for (let n = 0; n < done * COLS; n++) {
        if (n % COLS === COLS - 1 || white[n] < 0.5) continue;
        g.moveTo(px[n], py[n]);
        g.lineTo(px[n + 1], py[n + 1]);
      }
    });
    // the corners that hold the block together
    stroke("rgba(130,205,214,.4)", u, () => {
      along(px, py, 0, COLS, ROWS);
      for (const n of [0, COLS - 1]) {
        g.moveTo(px[n], py[n]);
        g.lineTo(bx[n], by[n]);
      }
    });
    // the curtain of light, from the surface down to the sand
    if (p > 0.002 && p < 0.999) {
      const r = Math.min(ROWS - 2, done),
        k = front - r,
        lx = [],
        ly = [],
        tx = [],
        ty = [];
      for (let c = 0; c < COLS; c++) {
        const a = r * COLS + c,
          b = a + COLS;
        lx.push(bx[a] + (bx[b] - bx[a]) * k);
        ly.push(by[a] + (by[b] - by[a]) * k);
        tx.push(px[a] + (px[b] - px[a]) * k);
        ty.push(py[a] + (py[b] - py[a]) * k);
      }
      const m = COLS >> 1,
        light = g.createLinearGradient(0, ty[m], 0, Math.max(ty[m] + 1, ly[m]));
      light.addColorStop(0, "rgba(255,214,110,.1)");
      light.addColorStop(1, "rgba(255,190,50,.62)");
      g.globalCompositeOperation = "source-over";
      g.beginPath();
      along(tx, ty, 0, 1, COLS);
      for (let c = COLS - 1; c >= 0; c--) g.lineTo(lx[c], ly[c]);
      g.closePath();
      g.fillStyle = light;
      g.fill();
      g.globalCompositeOperation = "lighter";
      for (const [w, a] of [[16, 0.07], [8, 0.16], [3, 1]]) stroke(`rgba(255,221,130,${a})`, u * w, () => along(lx, ly, 0, 1, COLS));
      for (const [w, a] of [[7, 0.1], [1.6, 0.8]]) stroke(`rgba(255,236,190,${a})`, u * w, () => along(tx, ty, 0, 1, COLS));
    }
    if (leaving >= 0) wash(u);
  }

  /** A wave runs down the screen. Above it the page is already there. */
  function wash(u) {
    const k = clamp(leaving / 0.95),
      y0 = -0.16 * H + (k * k * (3 - 2 * k)) * H * 1.42,
      edge = (x, lag) =>
        y0 -
        lag +
        H * (0.034 * Math.sin((x / W) * 5.2 + leaving * 4 + lag * 0.011) + 0.018 * Math.sin((x / W) * 12.7 - leaving * 6 + lag * 0.02) + 0.05 * Math.sin((x / W) * 2.1 + 1));
    const line = (lag) => {
      g.moveTo(-9, edge(-9, lag));
      for (let x = 0; x <= W + 16; x += 16) g.lineTo(x, edge(x, lag));
    };
    const above = (lag) => {
      g.beginPath();
      line(lag);
      g.lineTo(W + 16, -H);
      g.lineTo(-9, -H);
      g.closePath();
    };
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "#000";
    above(0);
    g.fill();
    // the thin sheet of water it leaves behind
    g.globalCompositeOperation = "source-over";
    const sheet = 0.2 * H;
    for (let i = 0; i < 16; i++) {
      const a = (sheet * i) / 16,
        b = (sheet * (i + 1)) / 16;
      g.beginPath();
      line(a);
      for (let x = W + 16; x >= -16; x -= 16) g.lineTo(x, edge(x, b));
      g.closePath();
      g.fillStyle = `rgba(38,128,134,${0.62 * (1 - i / 16) ** 1.6})`;
      g.fill();
    }
    for (const [lag, w, a] of [[0, 9, 0.95], [-5, 4, 0.5], [H * 0.022, 3.4, 0.7], [H * 0.05, 2.4, 0.42], [H * 0.095, 1.8, 0.25]])
      stroke(`rgba(244,250,247,${a})`, u * w, () => line(lag * (1 + 0.25 * Math.sin(leaving * 5))));
    g.fillStyle = "rgba(244,250,247,.85)";
    g.beginPath();
    for (const [a, b, c] of drops) {
      const x = a * W,
        y = edge(x, b * H * 0.13 - H * 0.012),
        s = u * (0.8 + 3.2 * c) * (1 - b * 0.7);
      g.moveTo(x + s, y);
      g.arc(x, y, s, 0, 7);
    }
    g.fill();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    t += still ? 0 : dt;
    held += dt;
    const aim = leaving < 0 ? Math.min(0.97, goal + 0.14 * (1 - Math.exp(-held / 3))) : 1; // it never quite stops
    p += (aim - p) * (1 - Math.exp(-dt * (leaving < 0 ? 3.2 : 14)));
    if (leaving >= 0) leaving += dt;
    draw();
    if (!begun) say((begun = "drawn"));
    if (leaving < 1) return next(frame);
    g.clearRect(0, 0, W, H);
    say("gone");
  }
  return (m) => {
    if (m.size) {
      const [w, h, ratio] = m.size,
        k = Math.min(ratio, 2, Math.sqrt(2.4e6 / (w * h)));
      W = canvas.width = Math.round(w * k);
      H = canvas.height = Math.round(h * k);
      if (!last) (last = 0.001), next(frame);
    }
    if ("still" in m) still = m.still;
    if (m.p) (goal = m.p), (held = 0);
    if (m.go) (goal = 1), (leaving = 0);
  };
}
if (typeof document === "undefined") {
  let tell;
  onmessage = ({ data }) => (data.canvas ? (tell = play(data.canvas, (m) => postMessage(m))) : 0, tell(data));
}
