// Draws the beach in 3D: sky, sand, sea, seabed and current.
import * as THREE from "../vendor/three.js";
import { N, M, DX, WIDTH, SHORE, random } from "./beach.js";
import { surfacePass, sea, bed, dome, skirt, water, ribbon, rain } from "./shaders.js";
import { LOOKS, uniform } from "./looks.js";

THREE.ColorManagement.enabled = false; // colours below are already the ones to show
const half = (() => {
  // fast float32 -> float16
  const f = new Float32Array(1),
    u = new Uint32Array(f.buffer);
  return (x) => {
    f[0] = x;
    const v = u[0],
      s = (v >>> 16) & 0x8000,
      e = ((v >>> 23) & 255) - 112;
    return e <= 0 ? s : e > 30 ? s | 0x7bff : s | (e << 10) | ((v >>> 13) & 1023);
  };
})();

/** Random values the shaders blend between, so they don't have to be worked out for every pixel. */
function speckle() {
  const n = 256,
    d = new Uint8Array(n * n * 4),
    r = random(5);
  for (let i = 0; i < n * n; i++) d[i * 4] = r() * 256;
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapNearestFilter;
  t.generateMipmaps = t.needsUpdate = true;
  return t;
}

function grid(rows, cols, z0, z1, x0, warp) {
  const pos = new Float32Array(rows * cols * 3),
    idx = new Uint32Array((rows - 1) * (cols - 1) * 6);
  for (let i = 0, n = 0; i < rows; i++)
    for (let j = 0; j < cols; j++, n += 3) {
      const t = (j / (cols - 1)) * 2 - 1;
      pos[n] = x0 * (warp ? Math.sign(t) * Math.abs(t) ** warp : t);
      pos[n + 2] = z0(i / (rows - 1), z1);
    }
  for (let i = 0, k = 0; i < rows - 1; i++)
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      idx[k++] = a;
      idx[k++] = a + cols;
      idx[k++] = a + 1;
      idx[k++] = a + 1;
      idx[k++] = a + cols;
      idx[k++] = a + cols + 1;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

const EDGE = 16; // rows over which the sand changes from one shape to the next
const SWELL = 1.25; // waves are drawn this much taller, here and in the sea shader

export class World {
  constructor(canvas, waves) {
    const r = (this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.autoClear = true;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 1, 9000);
    this.u = {
      uTime: { value: 0 }, // of the simulation, which can run fast
      uNow: { value: 0 }, // of the weather, which doesn't
      uGlass: { value: 0 },
      uLift: { value: 0 },
      uSun: { value: new THREE.Vector3() },
      uEye: { value: this.camera.position },
      uNoise: { value: speckle() },
      uSea: { value: null },
      uBed: { value: null },
      uFlow: { value: null },
      uSpan: { value: new THREE.Vector2(WIDTH, N * DX) },
      uShore: { value: SHORE },
      uMark: { value: 0 },
      uLine: { value: -9999 }, // the line that sweeps in when something changes, in metres from the shore
      uWave: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
      uAmp: { value: new Array(24).fill(0) },
    };
    for (const [k, v] of Object.entries(LOOKS.practice)) if (k !== "sun") this.u[uniform(k)] = { value: v.length ? new THREE.Vector3() : 0 };
    this.dress("practice", 0);
    this.setWaves(waves);
    const tex = () => {
      const t = new THREE.DataTexture(
        new Uint16Array(N * M * 4),
        M,
        N,
        THREE.RGBAFormat,
        THREE.HalfFloatType,
      );
      t.wrapS = THREE.RepeatWrapping;
      t.magFilter = t.minFilter = THREE.LinearFilter;
      return t;
    };
    this.frames = [tex(), tex()];
    this.bedTex = tex();
    this.flowTex = tex();
    this.u.uBed.value = this.bedTex;
    this.u.uFlow.value = this.flowTex;
    this.target = new THREE.WebGLRenderTarget(M * 4, N * 4, {
      type: THREE.HalfFloatType,
      wrapS: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
      anisotropy: 8,
    });
    this.u.uSea.value = this.target.texture;
    this.pass = new THREE.ShaderMaterial({
      vertexShader: surfacePass.vertex,
      fragmentShader: surfacePass.fragment,
      depthTest: false,
      uniforms: {
        uA: { value: this.frames[0] },
        uB: { value: this.frames[1] },
        uMix: { value: 0 },
        uSize: { value: new THREE.Vector2(M, N) },
        uDx: { value: DX },
      },
    });
    this.passScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.pass);
    quad.frustumCulled = false;
    this.passScene.add(quad);
    const mat = (s, o) =>
      new THREE.ShaderMaterial({
        vertexShader: s.vertex,
        fragmentShader: s.fragment,
        uniforms: this.u,
        ...o,
      });
    const add = (g, m, order) => {
      const x = new THREE.Mesh(g, m);
      x.frustumCulled = false;
      x.renderOrder = order;
      this.scene.add(x);
      return x;
    };
    this.dome = add(
      new THREE.BoxGeometry(10, 10, 10),
      mat(dome, { side: THREE.BackSide, depthWrite: false }),
      -2,
    );
    // rows bunch up near the beach, columns near the middle
    this.bedMesh = add(
      grid(
        240,
        240,
        (t) => (t < 0.8 ? -SHORE + (t / 0.8) * (SHORE + 24) : 24 + ((t - 0.8) / 0.2) ** 1.4 * 130),
        0,
        700,
        1.6,
      ),
      mat(bed),
      0,
    );
    this.sea = add(
      grid(
        300,
        260,
        (t) => (t > 0.3 ? -SHORE + ((t - 0.3) / 0.7) * (SHORE + 22) : -SHORE - ((0.3 - t) / 0.3) ** 3 * 5200),
        0,
        2600,
        2.6,
      ),
      mat(sea, { transparent: true }),
      2,
    );
    const wall = this.wall();
    add(wall, mat(skirt, { side: THREE.DoubleSide }), 0);
    this.slab = add(wall, mat(water, { side: THREE.DoubleSide, transparent: true, depthWrite: false }), 1);
    this.makeRain(mat);
    this.makeCurrent();
    this.makeSwimmer();
    this.makeFlags();
    this.makeNet();
    this.glass = 0;
    this.netStrength = 1;
    this.line = this.flow = this.guess = this.drawn = this.fresh = null;
  }

  /** Changes the weather, the light, the water and the sand to those of another beach, over some seconds. */
  dress(id, seconds = 1.1) {
    this.change = { from: this.look || LOOKS[id], to: LOOKS[id], seconds, t: 0 };
    if (!seconds) this.blend(0);
  }
  blend(dt) {
    const c = this.change;
    if (!c) return;
    c.t = c.seconds ? Math.min(1, c.t + dt / c.seconds) : 1;
    const k = c.t * c.t * (3 - 2 * c.t),
      mix = (a, b) => a + (b - a) * k;
    this.look = {};
    for (const key in c.to) {
      const a = c.from[key],
        b = c.to[key],
        v = (this.look[key] = b.length ? b.map((x, i) => mix(a[i], x)) : mix(a, b));
      if (key === "sun") this.u.uSun.value.set(...v).normalize();
      else if (v.length) this.u[uniform(key)].value.set(...v);
      else this.u[uniform(key)].value = v;
    }
    if (c.t === 1) this.change = null;
  }
  makeRain(mat) {
    const n = 1500,
      at = new Float32Array(n * 6),
      top = new Float32Array(n * 2),
      r = random(11);
    for (let i = 0; i < n; i++) {
      const p = [r(), r(), r()];
      at.set([...p, ...p], i * 6);
      top[i * 2] = 1;
    }
    const g = new THREE.BufferGeometry()
      .setAttribute("position", new THREE.BufferAttribute(at, 3))
      .setAttribute("aTop", new THREE.BufferAttribute(top, 1));
    this.rain = new THREE.LineSegments(g, mat(rain, { transparent: true, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 5;
    this.scene.add(this.rain);
  }

  setWaves(waves) {
    waves.forEach(([a, kx, ky, w, p], i) => {
      this.u.uWave.value[i].set(kx, ky, w, p);
      this.u.uAmp.value[i] = a;
    });
  }

  /**
   * Changes what the stage shows, one line at a time from the sea to the shore: the sand, if there is new sand, and
   * Lull's reading, if there is one. Ahead of the line everything stays as it was.
   */
  sweep({ bed, guess }, slow = 1.15) {
    if (this.line !== null && !bed) return void (this.after = guess); // the sand is still on its way
    this.after = null;
    this.settle();
    if (bed) this.fresh = { from: this.bed, to: bed };
    if (guess) this.guess = guess;
    this.line = 0;
    this.slow = slow;
  }
  /** Finishes whatever is still changing. */
  settle() {
    if (this.line === null) return;
    this.advance(N + EDGE);
    this.line = null;
    this.u.uLine.value = -9999;
  }
  move(dt) {
    if (this.line === null) return;
    const t = Math.min(1, this.line + dt / this.slow);
    this.line = t;
    const first = 95 / DX, // the part of the grid that the cut-out block shows
      row = first + (t * (2 - t) * 0.55 + t * 0.45) * (N + EDGE - first);
    this.advance(row);
    this.u.uLine.value = row * DX - SHORE;
    if (t < 1) return;
    this.settle();
    if (this.after) this.sweep({ guess: this.after });
  }
  /** Brings everything up to row `row` up to date. */
  advance(row) {
    const f = this.fresh,
      past = this.reached || 0;
    if (f) {
      if (!past) this.bed = f.from.slice();
      const a = Math.max(0, Math.floor(past - EDGE)),
        b = Math.min(N, Math.ceil(row));
      for (let i = a; i < b; i++) {
        const q = Math.min(1, Math.max(0, (row - i) / EDGE)),
          k = q * q * (3 - 2 * q);
        for (let n = i * M; n < i * M + M; n++) this.bed[n] = f.from[n] + (f.to[n] - f.from[n]) * k;
      }
      this.paintBed(Math.max(0, a - 1), Math.min(N, b + 1));
    }
    const g = this.guess;
    if (g && g !== this.drawn) this.paintGuess(g, past, row);
    this.reached = row;
    if (row < N + EDGE) return;
    if (f) this.bed = f.to;
    this.fresh = null;
    this.drawn = g;
    this.reached = 0;
  }

  setBed(d) {
    this.fresh = null;
    this.bed = d;
    this.paintBed(0, N);
  }
  paintBed(from, to) {
    const a = this.bedTex.image.data,
      d = this.bed;
    for (let i = from, n = from * M * 4; i < to; i++) {
      const row = i * M,
        up = Math.max(0, i - 1) * M,
        down = Math.min(N - 1, i + 1) * M;
      for (let j = 0; j < M; j++, n += 4) {
        a[n] = half(d[row + j]);
        a[n + 1] = half((d[row + (j ? j - 1 : M - 1)] - d[row + (j < M - 1 ? j + 1 : 0)]) / (2 * DX));
        a[n + 2] = half((d[up + j] - d[down + j]) / (2 * DX));
      }
    }
    this.bedTex.needsUpdate = true;
  }

  /** A new simulation frame: surface height and foam. */
  push(eta, foam, time) {
    this.frames.reverse();
    const t = this.frames[1],
      a = t.image.data;
    for (let c = 0, n = 0; c < N * M; c++, n += 4) {
      a[n] = half(eta[c]);
      a[n + 1] = half(foam[c]);
    }
    t.needsUpdate = true;
    this.before = this.eta || eta;
    this.eta = eta;
    this.pass.uniforms.uA.value = this.frames[0];
    this.pass.uniforms.uB.value = t;
    this.times = [this.times ? this.times[1] : time, time];
  }

  /** Vertical faces around the block that glass mode shows. */
  wall() {
    const x = WIDTH / 2 - 1,
      back = 95 - SHORE,
      front = 26,
      pts = [];
    const run = (x0, z0, x1, z1, n) => {
      for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
    };
    run(-x, back, -x, front, 200);
    run(-x, front, x, front, 160);
    run(x, front, x, back, 200);
    run(x, back, -x, back, 160);
    pts.push(pts[0]);
    const pos = [],
      top = [],
      idx = [];
    pts.forEach(([a, c], i) => {
      pos.push(a, 0, c, a, 0, c);
      top.push(1, 0);
      if (i) {
        const k = i * 2;
        idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
      }
    });
    return new THREE.BufferGeometry()
      .setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
      .setAttribute("aTop", new THREE.Float32BufferAttribute(top, 1))
      .setIndex(idx);
  }

  makeCurrent() {
    const n = (this.count = 1000),
      L = (this.tail = 13),
      v = n * L * 2,
      idx = [];
    this.parts = Array.from({ length: n }, () => ({ x: 0, y: 0, life: 0, hist: new Float32Array(L * 3) }));
    const g = new THREE.BufferGeometry(),
      side = new Float32Array(v);
    this.cpos = new Float32Array(v * 3);
    this.cnext = new Float32Array(v * 3);
    this.ccol = new Float32Array(v * 4);
    for (let i = 0; i < v; i++) side[i] = i % 2 ? 1 : -1;
    for (let p = 0; p < n; p++)
      for (let h = 0; h < L - 1; h++) {
        const a = (p * L + h) * 2;
        idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    g.setAttribute("position", new THREE.BufferAttribute(this.cpos, 3));
    g.setAttribute("aNext", new THREE.BufferAttribute(this.cnext, 3));
    g.setAttribute("aTint", new THREE.BufferAttribute(this.ccol, 4));
    g.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    this.px = { value: new THREE.Vector2(0.002, 0.002) };
    this.current = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        vertexShader: ribbon.vertex,
        fragmentShader: ribbon.fragment,
        uniforms: { uPx: this.px },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.current.frustumCulled = false;
    this.current.renderOrder = 3;
    this.scene.add(this.current);
  }

  /** You: a yellow head, a ring to find it by, and the path so far. */
  makeSwimmer() {
    const flat = (o) =>
      new THREE.MeshBasicMaterial({ color: 0xffc93c, transparent: true, opacity: o, depthTest: false, depthWrite: false });
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.4, 20, 12), flat(1)),
      ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.1, 40), flat(0.9)),
      path = new THREE.Mesh(new THREE.BufferGeometry(), flat(0.95));
    ring.rotation.x = -Math.PI / 2;
    head.position.y = 0.4;
    const g = new THREE.Group();
    g.add(head, ring);
    path.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(600 * 3), 3));
    path.geometry.setIndex(Array.from({ length: 299 * 6 }, (_, k) => ((k / 6) | 0) * 2 + [0, 1, 2, 2, 1, 3][k % 6]));
    path.material.side = THREE.DoubleSide;
    path.frustumCulled = false;
    path.renderOrder = 7;
    head.renderOrder = ring.renderOrder = 8;
    const all = new THREE.Group().add(g, path);
    this.scene.add(all);
    this.swimmer = { all, g, ring, path, n: 0, at: null, tile: 0, beat: 0 };
    this.drop(null);
  }
  /** Two red flags for the lifeguard's view, drawn larger than real ones. */
  makeFlags() {
    const all = (this.flags = new THREE.Group());
    for (let k = 0; k < 2; k++) {
      const g = new THREE.PlaneGeometry(4.6, 3, 12, 2),
        flag = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xe0301a, side: THREE.DoubleSide })),
        pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 8, 8), new THREE.MeshBasicMaterial({ color: 0xe9e2d4 })),
        one = new THREE.Group();
      flag.position.set(2.4, 6.3, 0);
      flag.userData.rest = g.attributes.position.array.slice();
      pole.position.y = 4;
      one.add(pole, flag);
      all.add(one);
    }
    all.visible = false;
    this.scene.add(all);
  }
  /** Plants the flags at the edge of the water, at two distances along the beach. */
  plant(ys) {
    this.staked = !!ys;
    if (!ys) return;
    const bed = this.fresh?.to || this.bed; // where the sand will be, if it's still on the move
    this.flags.children.forEach((f, k) => {
      const j = ((Math.round(ys[k] / DX) % M) + M) % M;
      let i = N - 1;
      while (i > 0 && bed[i * M + j] < -0.9) i--; // up the beach, where the waves don’t reach
      i = Math.min(N - 1, i + 1);
      f.position.set(j * DX - WIDTH / 2, -bed[i * M + j] - 0.3, i * DX - SHORE);
    });
  }
  wave(t) {
    this.flags.visible = !!this.staked && this.u.uMark.value > 0.02;
    if (!this.flags.visible) return;
    this.flags.children.forEach((f, k) => {
      const { geometry, userData } = f.children[1],
        a = geometry.attributes.position;
      for (let n = 0; n < a.count; n++) {
        const x = userData.rest[n * 3] + 2.3;
        a.setZ(n, Math.sin(x * 1.5 - t * 6 + k) * 0.16 * x);
      }
      a.needsUpdate = true;
      f.scale.y = this.u.uMark.value;
    });
  }
  /** Puts the swimmer down at once at `p`, in simulation metres, or takes them out of the water. */
  drop(p) {
    const s = this.swimmer;
    s.all.visible = !!p;
    s.n = 0;
    s.at = s.last = null;
    s.path.geometry.setDrawRange(0, 0);
    if (!p) return;
    s.tile = Math.floor(p.y / WIDTH) * WIDTH; // the sea repeats sideways, and they may be in a copy
    this.float(p);
    this.ride(s);
    s.g.position.copy(s.at);
    if ("high" in p) s.g.position.y = p.high; // exactly under the pointer, then it bobs
  }
  /** Moves them along to `p` and draws the path behind them. */
  float(p) {
    const s = this.swimmer,
      x = p.y - WIDTH / 2,
      z = p.x - SHORE;
    s.at = new THREE.Vector3(x, 0, z);
    const step = s.last && s.at.clone().sub(s.last);
    if (s.n > 298 || (step && step.length() < 1.5)) return;
    const a = s.path.geometry.attributes.position,
      side = step ? step.normalize().multiplyScalar(0.55) : new THREE.Vector3();
    a.setXYZ(s.n * 2, x - side.z, 0.7, z + side.x);
    a.setXYZ(s.n * 2 + 1, x + side.z, 0.7, z - side.x);
    a.needsUpdate = true;
    s.last = s.at.clone();
    s.path.geometry.setDrawRange(0, s.n * 6);
    s.n++;
  }
  /** Settles how far the drawn water is from one frame of the simulation to the next. */
  between(simTime) {
    const [a, b] = this.times || [0, 1];
    this.pass.uniforms.uMix.value = b > a ? Math.min(1, Math.max(0, (simTime - a) / (b - a))) : 1;
  }
  /** The height of the water in square n, between the last two frames. */
  level(n) {
    return this.eta ? this.before[n] + (this.eta[n] - this.before[n]) * this.pass.uniforms.uMix.value : 0;
  }
  /** How high the drawn water is at a point of the scene. */
  height(x, z) {
    if (!this.eta) return 0;
    const i = Math.min(N - 1, Math.max(0, Math.round((z + SHORE) / DX))),
      j = ((Math.round((x + WIDTH / 2) / DX) % M) + M) % M;
    return Math.max(this.eta[i * M + j], -this.bed[i * M + j]) * SWELL;
  }
  ride(s) {
    s.at.y = this.height(s.at.x, s.at.z);
  }
  /** What a point of the stage lands on: the first water or sand its line of sight meets, in simulation metres. */
  pick(nx, ny) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const { origin: o, direction: d } = ray.ray;
    if (d.y > -0.005) return null;
    let t = (3 - o.y) / d.y; // nothing stands higher than 3 m near the water
    const over = (t) => o.y + d.y * t - this.height(o.x + d.x * t, o.z + d.z * t);
    while (over(t) > 0) t += 0.5;
    let a = t - 0.5;
    for (let k = 0; k < 8; k++) {
      const m = (a + t) / 2;
      if (over(m) > 0) a = m;
      else t = m;
    }
    return { x: o.z + d.z * t + SHORE, y: o.x + d.x * t + WIDTH / 2, high: o.y + d.y * t };
  }

  moveCurrent(dt) {
    this.current.visible = this.glass > 0.02 && !!this.flow;
    if (!this.current.visible) return;
    const { um, vm } = this.flow,
      L = this.tail,
      lift = this.u.uLift.value;
    let k = 0,
      q = 0;
    const depth = (c) => -Math.max(0.2, 0.42 * this.bed[c] * (1 + lift));
    for (const p of this.parts) {
      const cell = () =>
        Math.min(N - 1, Math.max(0, (p.x / DX) | 0)) * M + Math.min(M - 1, Math.max(0, (p.y / DX) | 0));
      if (p.life <= 0) {
        p.x = SHORE - 6 - Math.random() ** 1.4 * 220;
        p.y = Math.random() * WIDTH;
        p.life = 1.5 + Math.random() * 4;
        p.age = 0;
        const y = depth(cell());
        for (let i = 0; i < L; i++) p.hist.set([p.y - WIDTH / 2, y, p.x - SHORE], i * 3);
      }
      const c = cell(),
        u = um[c],
        v = vm[c],
        sp = Math.hypot(u, v);
      p.x += u * dt * 34;
      p.y += v * dt * 34;
      p.life -= dt;
      p.age += dt;
      if (this.bed[c] < 0.25 || p.y < 2 || p.y > WIDTH - 2) p.life = 0;
      p.hist.copyWithin(3, 0, (L - 1) * 3);
      p.hist[0] = p.y - WIDTH / 2;
      p.hist[1] += (depth(c) - p.hist[1]) * 0.2;
      p.hist[2] = p.x - SHORE;
      const o = Math.min(1, Math.max(0, (-u - 0.08) / 0.35)),
        a =
          Math.min(1, sp / 0.3) * Math.min(1, p.age * 2) * Math.min(1, p.life) * this.glass * (0.5 + 0.5 * o);
      const cr = 0.45 + 0.55 * o,
        cg = 0.8 - 0.42 * o,
        cb = 0.85 - 0.6 * o;
      for (let h = 0; h < L; h++) {
        const b = h * 3,
          e = Math.min(L - 1, h + 1) * 3,
          d = Math.max(0, h - 1) * 3,
          f = a * (1 - h / (L - 1)) ** 1.5;
        for (let s = 0; s < 2; s++) {
          for (let m = 0; m < 3; m++) {
            this.cpos[k] = p.hist[b + m];
            this.cnext[k++] = p.hist[b + m] + p.hist[d + m] - p.hist[e + m];
          }
          this.ccol[q++] = cr;
          this.ccol[q++] = cg;
          this.ccol[q++] = cb;
          this.ccol[q++] = f;
        }
      }
    }
    for (const n of ["position", "aNext", "aTint"]) this.current.geometry.attributes[n].needsUpdate = true;
  }

  makeNet() {
    const g = new THREE.BufferGeometry(),
      idx = [];
    for (let i = 16; i < 88; i++)
      for (let j = 0; j < 40; j++) {
        const a = i * 40 + j;
        if (j < 39) idx.push(a, a + 1);
        if (i > 16) idx.push(a, a - 40);
      }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(96 * 40 * 3), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(96 * 40 * 4), 4));
    g.setIndex(idx);
    this.net = new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false }),
    );
    this.net.frustumCulled = false;
    this.net.renderOrder = 6;
    this.scene.add(this.net);
  }
  /** Draws rows `from` to `to` of what the network read: the seabed as a wire net, and the current in red on the sand. */
  paintGuess(r, from, to) {
    const p = this.net.geometry.attributes.position,
      c = this.net.geometry.attributes.color;
    for (let i = Math.floor(from / 2); i < Math.min(96, to / 2); i++)
      for (let j = 0, n = i * 40; j < 40; j++, n++) {
        const d = r.depth[n],
          o = Math.min(1, Math.max(0, (-r.um[n] - 0.12) / 0.3));
        p.setXYZ(n, j * 10 - WIDTH / 2, d > 0 ? -d * 6 : -d, i * 5 - SHORE);
        c.setXYZW(
          n,
          1,
          0.79 - 0.5 * o,
          0.24 - 0.06 * o,
          (d < 0.1 ? 0 : 1) * (0.4 + 0.6 * Math.exp((-1.2 * r.spread[n]) / (0.2 + 0.3 * Math.max(d, 0)))),
        );
      }
    p.needsUpdate = c.needsUpdate = true;
    // the current goes from the reading's 96 by 40 pixels to the finer grid
    const a = this.flowTex.image.data,
      { um, vm } = (this.flow ||= { um: new Float32Array(N * M), vm: new Float32Array(N * M) });
    for (let i = Math.floor(from), e = i * M; i < Math.min(N, to); i++)
      for (let j = 0; j < M; j++, e++) {
        const y = Math.min(94.999, i / 2),
          q = (y | 0) * 40,
          u = y % 1,
          k = (j / 4) | 0,
          s = (k + 1) % 40,
          v = (j / 4) % 1;
        const at = (f) => (f[q + k] * (1 - v) + f[q + s] * v) * (1 - u) + (f[q + 40 + k] * (1 - v) + f[q + 40 + s] * v) * u;
        a[e * 4] = half((vm[e] = at(r.vm)));
        a[e * 4 + 1] = half((um[e] = at(r.um)));
      }
    this.flowTex.needsUpdate = true;
  }
  /** Takes the last reading off the stage. */
  forget() {
    this.after = null;
    this.settle();
    this.guess = this.drawn = this.flow = null;
    this.net.geometry.attributes.color.array.fill(0);
    this.net.geometry.attributes.color.needsUpdate = true;
    this.flowTex.image.data.fill(0);
    this.flowTex.needsUpdate = true;
  }
  /** Shows a reading at once. */
  setGuess(r) {
    this.forget();
    if (!r) return;
    this.sweep({ guess: r });
    this.settle();
  }
  showGuess(on) {
    this.guessOn = on;
  }

  resize(w, h, ratio) {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.px.value.set(1.6 / w, 1.6 / h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Draws everything there is once, so that nothing has to be prepared the first time someone sees it. */
  warm() {
    const { glass, guessOn } = this;
    this.glass = 0.6;
    this.shown = 1;
    this.guess ||= {};
    this.flow ||= { um: new Float32Array(N * M), vm: new Float32Array(N * M) };
    this.flags.children.forEach((f) => f.position.set(0, 4, 0));
    this.flags.visible = this.staked = true;
    this.u.uMark.value = 0.1;
    this.swimmer.all.visible = true;
    this.guessOn = true;
    this.draw(this.times[1], 0, true);
    Object.assign(this, { glass, guessOn, shown: 0, guess: null, flow: null, staked: false });
    this.u.uMark.value = 0;
    this.swimmer.all.visible = false;
  }

  draw(simTime, dt, all) {
    this.move(dt);
    this.blend(dt);
    this.u.uNow.value += this.calm ? 0 : dt;
    this.rain.visible = all || (this.look.rain > 0.01 && this.glass < 0.98 && !this.calm);
    this.between(simTime);
    this.u.uTime.value = simTime;
    this.u.uGlass.value = this.glass;
    this.u.uLift.value = this.glass * 5;
    this.sea.material.depthWrite = this.glass < 0.5;
    this.shown = Math.min(1, Math.max(0, (this.shown || 0) + (this.guessOn ? dt : -dt) * 3));
    this.net.visible = this.shown > 0 && !!this.guess;
    this.net.material.opacity = this.shown * this.netStrength; // the lines crowd together on a small stage
    this.wave(simTime);
    this.slab.visible = this.glass > 0.02;
    this.moveCurrent(dt);
    const s = this.swimmer;
    if (s.at) {
      const k = (s.beat = (s.beat + dt / 1.4) % 1);
      this.ride(s);
      s.g.position.lerp(s.at, 1 - Math.exp(-dt * 12));
      s.ring.scale.setScalar(1 + k);
      s.ring.material.opacity = 1 - k;
      s.all.position.x = -s.tile * this.glass; // the block of seabed shows only one copy
    }
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.passScene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }
}
