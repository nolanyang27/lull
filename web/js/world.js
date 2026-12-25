// Draws the beach: sky, sand, sea, seabed, current and people.
import * as THREE from "../vendor/three.js";
import { N, M, DX, WIDTH, SHORE, random } from "./beach.js";
import { surfacePass, sea, bed, dome, skirt, water, ribbon } from "./shaders.js";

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
  t.minFilter = THREE.LinearMipmapLinearFilter;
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

/** Simulation metres (offshore row distance, alongshore) to world position. */
export const place = (x, y) =>
  new THREE.Vector3(((((y / WIDTH) % 1) + 1) % 1) * WIDTH - WIDTH / 2, 0, x - SHORE);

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
      uTime: { value: 0 },
      uGlass: { value: 0 },
      uLift: { value: 0 },
      uSun: { value: new THREE.Vector3(-0.7, 0.22, -0.68).normalize() },
      uEye: { value: this.camera.position },
      uNoise: { value: speckle() },
      uSea: { value: null },
      uBed: { value: null },
      uFlow: { value: null },
      uSpan: { value: new THREE.Vector2(WIDTH, N * DX) },
      uShore: { value: SHORE },
      uWave: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
      uAmp: { value: new Array(24).fill(0) },
    };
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
    this.makeCurrent();
    this.makePeople();
    this.glass = 0;
    this.flow = null;
  }

  setWaves(waves) {
    waves.forEach(([a, kx, ky, w, p], i) => {
      this.u.uWave.value[i].set(kx, ky, w, p);
      this.u.uAmp.value[i] = a;
    });
  }

  setBed(d) {
    const a = this.bedTex.image.data;
    this.bed = d;
    for (let i = 0, n = 0; i < N; i++)
      for (let j = 0; j < M; j++, n += 4) {
        const at = (p, q) => d[Math.min(N - 1, Math.max(0, p)) * M + ((q + M) % M)];
        a[n] = half(d[i * M + j]);
        a[n + 1] = half(-(at(i, j + 1) - at(i, j - 1)) / (2 * DX));
        a[n + 2] = half(-(at(i + 1, j) - at(i - 1, j)) / (2 * DX));
        a[n + 3] = 0;
      }
    this.bedTex.needsUpdate = true;
  }

  /** A new simulation frame: surface height and foam, mean current onshore and alongshore. */
  push(eta, foam, um, vm, time) {
    this.frames.reverse();
    const t = this.frames[1],
      a = t.image.data,
      b = this.flowTex.image.data;
    for (let c = 0, n = 0; c < N * M; c++, n += 4) {
      a[n] = half(eta[c]);
      a[n + 1] = half(foam[c]);
      b[n] = half(vm[c]);
      b[n + 1] = half(um[c]);
    }
    t.needsUpdate = this.flowTex.needsUpdate = true;
    this.pass.uniforms.uA.value = this.frames[0];
    this.pass.uniforms.uB.value = t;
    this.eta = eta;
    this.flow = { um, vm };
    this.times = [this.times ? this.times[1] : time, time];
  }

  height(p) {
    if (!this.eta) return 0;
    const i = Math.min(N - 1, Math.max(0, Math.round((p.z + SHORE) / DX))),
      j = ((Math.round((p.x + WIDTH / 2) / DX) % M) + M) % M;
    return Math.max(this.eta[i * M + j], -this.bed[i * M + j]) * 1.25;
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
    const n = (this.count = 1500),
      L = (this.tail = 16),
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

  /** The network's idea of the seabed, drawn as a wire net over the real one. */
  setGuess(r) {
    if (!this.net) {
      const g = new THREE.BufferGeometry(),
        idx = [];
      for (let i = 16; i < 88; i++)
        for (let j = 0; j < 40; j++) {
          const a = i * 40 + j;
          if (j < 39) idx.push(a, a + 1);
          if (i < 87) idx.push(a, a + 40);
        }
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(96 * 40 * 3), 3));
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(96 * 40 * 4), 4));
      g.setIndex(idx);
      this.net = new THREE.LineSegments(
        g,
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          depthWrite: false,
          depthTest: false,
        }),
      );
      this.net.frustumCulled = false;
      this.net.renderOrder = 6;
      this.scene.add(this.net);
    }
    this.guess = r;
    this.grow = 0;
    if (!r) return;
    const p = this.net.geometry.attributes.position,
      c = this.net.geometry.attributes.color;
    for (let i = 0, n = 0; i < 96; i++)
      for (let j = 0; j < 40; j++, n++) {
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
  }
  showGuess(on) {
    this.guessOn = on;
  }

  makePeople() {
    this.people = [];
    this.newPerson = (color, small = false) => {
      const c = new THREE.Color(color),
        g = new THREE.Group(),
        flat = (o) =>
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: o,
            depthTest: false,
            depthWrite: false,
          });
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 24, 16),
        new THREE.MeshBasicMaterial({ color }),
      );
      head.position.y = 0.7;
      head.renderOrder = 8;
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.45, 48), flat(0.9));
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 7;
      g.add(head, ring);
      this.scene.add(g);
      if (small) {
        head.scale.setScalar(1.15);
        ring.visible = false;
      }
      const n = small ? 160 : 700,
        geo = new THREE.BufferGeometry(),
        side = new Float32Array(n * 2),
        idx = [],
        tint = new Float32Array(n * 8);
      for (let i = 0; i < n; i++) {
        side[2 * i] = -1;
        side[2 * i + 1] = 1;
        if (i < n - 1) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
        for (let k = 0; k < 2; k++) tint.set([c.r, c.g, c.b, 1], (2 * i + k) * 4);
      }
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 6), 3));
      geo.setAttribute("aNext", new THREE.BufferAttribute(new Float32Array(n * 6), 3));
      geo.setAttribute("aTint", new THREE.BufferAttribute(tint, 4));
      geo.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
      geo.setIndex(idx);
      const trail = new THREE.Mesh(
        geo,
        new THREE.ShaderMaterial({
          vertexShader: ribbon.vertex,
          fragmentShader: ribbon.fragment,
          uniforms: { uPx: this.px },
          transparent: true,
          depthTest: false,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      if (small) for (let i = 3; i < tint.length; i += 4) tint[i] = 0.3;
      trail.frustumCulled = false;
      trail.renderOrder = 6;
      geo.setDrawRange(0, 0);
      this.scene.add(trail);
      const p = { g, ring, trail, small, max: n, n: 0, last: null, pos: g.position };
      this.people.push(p);
      return p;
    };
  }
  clearPeople() {
    for (const p of this.people) this.scene.remove(p.g, p.trail);
    this.people = [];
  }
  movePerson(p, x, y) {
    const w = place(x, y);
    w.y = this.height(w);
    p.g.position.lerp(w, p.n ? 0.35 : 1);
    if (p.g.position.distanceTo(w) > 40) p.g.position.copy(w);
    if (!p.last || (p.last.distanceTo(w) > (p.small ? 5 : 1.2) && p.n < p.max)) {
      const { position: q, aNext: x } = p.trail.geometry.attributes,
        set = (a, i, v) => {
          a.setXYZ(2 * i, v.x, 0.6, v.z);
          a.setXYZ(2 * i + 1, v.x, 0.6, v.z);
        };
      set(q, p.n, w);
      set(x, p.n, p.last ? w.clone().multiplyScalar(2).sub(p.last) : w);
      if (p.last) set(x, p.n - 1, w);
      p.last = w;
      p.n++;
      q.needsUpdate = x.needsUpdate = true;
      p.trail.geometry.setDrawRange(0, Math.max(0, p.n - 1) * 6);
    }
  }

  resize(w, h, ratio) {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.px.value.set(1.6 / w, 1.6 / h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Where on the water a screen point lands, in simulation metres. */
  pick(nx, ny) {
    const r = new THREE.Raycaster();
    r.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const { origin: o, direction: d } = r.ray;
    if (d.y > -0.005) return null;
    const t = -o.y / d.y;
    return { x: o.z + d.z * t + SHORE, y: o.x + d.x * t + WIDTH / 2 };
  }
  project(v) {
    const p = v.clone().project(this.camera);
    return { x: (p.x + 1) / 2, y: (1 - p.y) / 2, front: p.z < 1 };
  }

  draw(simTime, dt) {
    const [a, b] = this.times || [0, 1];
    this.pass.uniforms.uMix.value = b > a ? Math.min(1, Math.max(0, (simTime - a) / (b - a))) : 1;
    this.u.uTime.value = simTime;
    this.u.uGlass.value = this.glass;
    this.u.uLift.value = this.glass * 5;
    this.sea.material.depthWrite = this.glass < 0.5;
    for (const p of this.people) {
      const k = (performance.now() / 1400) % 1;
      p.ring.scale.setScalar(0.6 + k * 1.5);
      p.ring.material.opacity = 0.9 * (1 - k);
    }
    if (this.net) {
      this.net.visible = !!this.guess && !!this.guessOn;
      this.net.material.opacity = this.grow = Math.min(1, (this.grow || 0) + dt);
    }
    this.slab.visible = this.glass > 0.02;
    this.moveCurrent(dt);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.passScene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }
}
