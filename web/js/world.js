// Draws the beach in 3D: sky, sand, sea, seabed and current.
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
    this.glass = 0;
    this.netStrength = 1;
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

  /** The current as the network read it, spread from its 96 by 40 pixels to the finer grid. */
  setFlow(r) {
    const a = this.flowTex.image.data.fill(0);
    this.flow = null;
    if (r) {
      const um = new Float32Array(N * M),
        vm = new Float32Array(N * M);
      for (let i = 0, c = 0; i < N; i++)
        for (let j = 0; j < M; j++, c++) {
          const y = Math.min(94.999, i / 2),
            p = (y | 0) * 40,
            u = y % 1,
            q = (j / 4) | 0,
            s = (q + 1) % 40,
            v = (j / 4) % 1;
          const at = (f) => (f[p + q] * (1 - v) + f[p + s] * v) * (1 - u) + (f[p + 40 + q] * (1 - v) + f[p + 40 + s] * v) * u;
          a[c * 4] = half((vm[c] = at(r.vm)));
          a[c * 4 + 1] = half((um[c] = at(r.um)));
        }
      this.flow = { um, vm };
    }
    this.flowTex.needsUpdate = true;
  }

  /** The network's idea of the seabed, drawn as a wire net over the real one. */
  setGuess(r) {
    this.setFlow(r);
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

  resize(w, h, ratio) {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.px.value.set(1.6 / w, 1.6 / h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  draw(simTime, dt) {
    const [a, b] = this.times || [0, 1];
    this.pass.uniforms.uMix.value = b > a ? Math.min(1, Math.max(0, (simTime - a) / (b - a))) : 1;
    this.u.uTime.value = simTime;
    this.u.uGlass.value = this.glass;
    this.u.uLift.value = this.glass * 5;
    this.sea.material.depthWrite = this.glass < 0.5;
    if (this.net) {
      this.net.visible = !!this.guess && !!this.guessOn;
      this.grow = Math.min(1, (this.grow || 0) + dt);
      this.net.material.opacity = this.grow * this.netStrength; // the lines crowd together on a small stage
    }
    this.slab.visible = this.glass > 0.02;
    this.moveCurrent(dt);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.passScene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }
}
