// Real sand on the move: survey after survey of two beaches, one flowing into the next as you scroll.
import * as THREE from "../vendor/three.js";
import { clamp, smooth } from "./beach.js";

const $ = (q) => document.querySelector(q),
  still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const info = await (await fetch("data/years.json")).json();
const COASTS = {
  duck: { file: "duck-years.bin", tall: 14, eye: [-0.72, 0.62, 0.86], reach: 1.2, sea: 0.29 },
  sandmotor: { file: "sandmotor-years.bin", tall: 34, eye: [-0.5, 0.72, 0.94], reach: 1.16, sea: 0 },
};
const section = $("#moves"),
  canvas = $("#sand"),
  slider = $("#when");

const common = /* glsl */ `
precision highp float;
uniform sampler2D uA, uB; uniform float uMix, uTall, uLevel; uniform vec2 uCells, uSize;
float pick(vec2 u, sampler2D t){ return texture2D(t, u).r; }
float cubic(sampler2D t, vec2 u){
  vec2 p = u*uCells - .5, i = floor(p), f = p - i, a = f*f, b = a*f;
  vec2 w0 = (1.-3.*f+3.*a-b)/6., w1 = (4.-6.*a+3.*b)/6., w2 = (1.+3.*f+3.*a-3.*b)/6., w3 = b/6.;
  vec2 g0 = w0+w1, g1 = w2+w3, h0 = (i - .5 + w1/g0)/uCells, h1 = (i + 1.5 + w3/g1)/uCells;
  return g0.y*(g0.x*pick(vec2(h0.x,h0.y),t) + g1.x*pick(vec2(h1.x,h0.y),t)) + g1.y*(g0.x*pick(vec2(h0.x,h1.y),t) + g1.x*pick(vec2(h1.x,h1.y),t));
}
float height(vec2 u){ return mix(cubic(uA, u), cubic(uB, u), uMix); }
`;
const sandShader = {
  vertexShader:
    common +
    /* glsl */ `
varying vec2 vUv; varying float vSide; varying vec3 vPos;
void main(){
  vUv = clamp(uv, .004, .996); vSide = position.y; vec3 p = position;
  float h = height(vUv);
  p.y = mix(h*uTall, -11.*uTall, vSide); vPos = p;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`,
  fragmentShader:
    common +
    /* glsl */ `
varying vec2 vUv; varying float vSide; varying vec3 vPos; uniform vec3 uEye; uniform float uChange;
void main(){
  float h = height(vUv), d = uLevel - h; vec2 e = 1.2/uCells;
  vec2 g = vec2(height(vUv+vec2(e.x,0.)) - height(vUv-vec2(e.x,0.)), height(vUv+vec2(0.,e.y)) - height(vUv-vec2(0.,e.y))) / (2.*e*uSize) * uTall;
  vec3 n = normalize(vec3(-g.x, 1., -g.y)), view = normalize(uEye - vPos);
  vec3 dry = vec3(.80,.62,.41), low = vec3(.86,.62,.36), mid = vec3(.10,.33,.37), deep = vec3(.02,.08,.12);
  vec3 c = d < 0. ? mix(low, dry, smoothstep(0., 3., -d)) : mix(mix(low, mid, smoothstep(.2, 2.6, d)), deep, smoothstep(2.6, 7.5, d));
  float key = max(dot(n, normalize(vec3(-.55,.5,.5))), 0.), fill = max(dot(n, normalize(vec3(.7,.5,-.3))), 0.);
  c *= .16 + 1.2*key*key + .28*fill;
  float w = max(fwidth(d), .006), line = 1. - smoothstep(.7, 1.6, abs(fract(d - .5) - .5)/w), shore = 1. - smoothstep(1., 2.4, abs(d)/w);
  c += vec3(.75,.93,.95)*line*.17*smoothstep(-.2,.3,d); c = mix(c, vec3(.96,.98,.97), shore*.9);
  float gain = cubic(uB, vUv) - cubic(uA, vUv), much = smoothstep(.12, 1.1, abs(gain))*uChange;
  c = mix(c, (gain > 0. ? vec3(1.,.79,.24) : vec3(1.,.30,.18))*(.35+.8*key), much*.62);
  if (vSide > .001) c = mix(vec3(.42,.30,.19), vec3(.05,.045,.04), smoothstep(0., 9.*uTall, h*uTall - vPos.y)) * (.75 + .25*step(.5, fract((h*uTall - vPos.y)/uTall*.5)));
  gl_FragColor = vec4(pow(clamp(c,0.,1.), vec3(1./1.35)), 1.);
}`,
};
const seaShader = {
  vertexShader: `varying vec3 vPos; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader:
    common +
    /* glsl */ `
varying vec3 vPos; varying vec2 vUv; uniform vec3 uEye; uniform float uTime;
void main(){
  float d = uLevel - height(clamp(vUv,.004,.996)); if (d < .02) discard;
  vec3 view = normalize(uEye - vPos); vec2 p = vPos.xz*.045;
  vec2 r = vec2(sin(p.x*1.7 + uTime*.6) + sin(p.y*2.3 - uTime*.5), cos(p.x*2.1 - uTime*.4) + sin(p.y*1.4 + uTime*.7))*.035;
  float f = pow(1. - max(dot(normalize(vec3(r.x,1.,r.y)), view), 0.), 3.);
  float wash = smoothstep(.55, .0, d + .22*sin(vPos.z*.09 + uTime*.8) ) * .5;
  gl_FragColor = vec4(mix(vec3(.10,.34,.40), vec3(.75,.90,.92), f*.6 + wash), .16 + f*.5 + wash*.6);
}`,
};

/** The cut faces of the water, from the sand up to the surface. */
const wallShader = {
  vertexShader:
    common +
    /* glsl */ `
varying float vUp, vDeep;
void main(){
  float h = min(height(clamp(uv, .004, .996)), uLevel); vUp = position.y; vDeep = uLevel - h;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, mix(h, uLevel, vUp)*uTall, position.z, 1.);
}`,
  fragmentShader: /* glsl */ `
varying float vUp, vDeep;
void main(){
  float down = (1. - vUp)*vDeep, w = fwidth(down);
  gl_FragColor = vec4(mix(vec3(.24,.60,.66), vec3(.05,.22,.29), smoothstep(0., 7., down)) + vec3(.6,.7,.7)*(1. - smoothstep(w, 2.5*w, down)), .34 * smoothstep(0., .15, vDeep));
}`,
};

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(30, 1, 10, 30000),
  uniforms = {
    uA: { value: null },
    uB: { value: null },
    uMix: { value: 0 },
    uTall: { value: 1 },
    uLevel: { value: 0 },
    uCells: { value: new THREE.Vector2() },
    uSize: { value: new THREE.Vector2() },
    uEye: { value: camera.position },
    uTime: { value: 0 },
    uChange: { value: 0 },
  };
const material = (s, o) => new THREE.ShaderMaterial({ ...s, uniforms, side: THREE.DoubleSide, ...o });

/** A sheet with its rim folded down, so the sand looks cut out of the coast. */
function block(w, h, a, b) {
  const pos = [],
    uv = [],
    idx = [];
  for (let i = -1; i <= b + 1; i++)
    for (let j = -1; j <= a + 1; j++) {
      const u = clamp(j / a),
        v = clamp(i / b),
        rim = i < 0 || j < 0 || i > b || j > a;
      pos.push((u - 0.5) * w, rim ? 1 : 0, (0.5 - v) * -h);
      uv.push(u, v);
    }
  const row = a + 3;
  for (let i = 0; i < b + 2; i++)
    for (let j = 0; j < a + 2; j++) {
      const n = i * row + j;
      idx.push(n, n + row, n + 1, n + 1, n + row, n + row + 1);
    }
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    .setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
    .setIndex(idx);
}

function walls(w, h, n = 200) {
  const pos = [],
    uv = [],
    idx = [];
  for (const [u0, v0, u1, v1] of [[0, 0, 1, 0], [1, 0, 1, 1], [1, 1, 0, 1], [0, 1, 0, 0]])
    for (let i = 0; i <= n; i++) {
      const u = u0 + ((u1 - u0) * i) / n,
        v = v0 + ((v1 - v0) * i) / n,
        k = pos.length / 3;
      for (const top of [0, 1]) {
        pos.push((u - 0.5) * w, top, (v - 0.5) * h);
        uv.push(u, v);
      }
      if (i < n) idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    .setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
    .setIndex(idx);
}

let coast = null,
  sand = null,
  water = null;
const loaded = {};
async function load(id) {
  if (loaded[id]) return loaded[id];
  const m = info[id],
    raw = new Uint8Array(await (await fetch(`data/${COASTS[id].file}`)).arrayBuffer()),
    size = m.rows * m.cols;
  const maps = m.days.map((_, k) => {
    // stored with the beach first; drawn with the sea at the back, like the stage
    const f = new Float32Array(size * 4);
    for (let r = 0; r < m.rows; r++)
      for (let c = 0; c < m.cols; c++) f[((m.rows - 1 - r) * m.cols + c) * 4] = info.low + info.step * raw[k * size + r * m.cols + c];
    const half = new Uint16Array(f.length);
    for (let n = 0; n < f.length; n += 4) half[n] = THREE.DataUtils.toHalfFloat(f[n]);
    const t = new THREE.DataTexture(half, m.cols, m.rows, THREE.RGBAFormat, THREE.HalfFloatType);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  });
  return (loaded[id] = { ...m, ...COASTS[id], id, maps, wide: (m.cols - 1) * m.dy, long: (m.rows - 1) * m.dx });
}
async function choose(id) {
  const c = await load(id);
  coast = c;
  at = Math.min(at, c.days.length - 1);
  want = Math.min(want, c.days.length - 1);
  scene.clear();
  const across = Math.min(260, c.cols * 5),
    down = Math.min(260, c.rows * 5);
  sand = new THREE.Mesh(block(c.wide, c.long, across, down), material(sandShader));
  water = new THREE.Mesh(new THREE.PlaneGeometry(c.wide, c.long).rotateX(-Math.PI / 2).translate(0, c.sea * c.tall, 0), material(seaShader, { transparent: true, depthWrite: false }));
  // the plane's rows run the other way
  const uv = water.geometry.attributes.uv;
  for (let n = 0; n < uv.count; n++) uv.setY(n, 1 - uv.getY(n));
  sand.frustumCulled = water.frustumCulled = false;
  water.renderOrder = 2;
  const sides = new THREE.Mesh(walls(c.wide, c.long), material(wallShader, { transparent: true, depthWrite: false }));
  sides.frustumCulled = false;
  sides.renderOrder = 1;
  scene.add(sand, sides, water);
  uniforms.uTall.value = c.tall;
  uniforms.uLevel.value = c.sea;
  uniforms.uCells.value.set(c.cols, c.rows);
  uniforms.uSize.value.set(c.wide, c.long);
  for (const b of document.querySelectorAll("[data-coast]")) b.setAttribute("aria-pressed", b.dataset.coast === id);
  document.querySelectorAll("[data-about]").forEach((e) => (e.hidden = e.dataset.about !== id));
  slider.max = c.days.length - 1;
  shown = -1;
}

// ---- where we are in time: the scroll sets it, and so can the slider or a drag ----
let want = 0,
  at = 0,
  held = null, // where the page was when the slider last set the time; scrolling on takes over again
  shown = -1,
  turn = 0,
  W = 0,
  H = 0;
const date = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
function scroll() {
  const b = section.querySelector(".scrub").getBoundingClientRect(),
    room = b.height - innerHeight;
  if (held !== null && Math.abs(scrollY - held) < innerHeight) return;
  held = null;
  if (room > 0 && coast) want = clamp((-b.top - innerHeight * 0.05) / (room * 0.9)) * (coast.days.length - 1);
}
slider.oninput = () => {
  want = +slider.value;
  held = scrollY;
};
for (const b of document.querySelectorAll("[data-coast]")) b.onclick = () => choose(b.dataset.coast).then(scroll);
addEventListener("scroll", scroll, { passive: true });
canvas.addEventListener("pointermove", (e) => (turn = (e.clientX / innerWidth - 0.5) * 0.5));

function size() {
  W = canvas.clientWidth;
  H = canvas.clientHeight;
  if (!W) return;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2, Math.sqrt(1.8e6 / (W * H))));
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
}
let prev = 0,
  spin = 0,
  next = 0;
function draw(now) {
  next = requestAnimationFrame(draw);
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  if (!coast || !W) return;
  const last = coast.days.length - 1;
  at += clamp(want - at, -dt * 14, dt * 14) * (still ? 1 : 1 - Math.exp(-dt * 7));
  if (still) at = Math.round(want);
  const k = Math.min(last - 1, Math.floor(at)),
    f = at - k;
  uniforms.uA.value = coast.maps[k];
  uniforms.uB.value = coast.maps[k + 1];
  uniforms.uMix.value = smooth(0, 1, f);
  uniforms.uChange.value = Math.sin(Math.PI * clamp(f)) ** 0.5;
  uniforms.uTime.value = still ? 0 : now / 1000;
  spin += (turn - spin) * (1 - Math.exp(-dt * 3));
  // stand far enough back that the whole block fits, whatever the window's shape
  const [x, y, z] = coast.eye,
    side = W > 900 && canvas.closest(".hold") ? (W > 1240 ? 0.2 : 0.23) : 0, // make room for the words
    fit = Math.max(coast.wide * 1.16, coast.long * 1.35 * camera.aspect) * (side || W < 900 ? coast.reach : 1.12) * (W > 900 && W <= 1240 ? 1.18 : 1),
    dist = fit / 2 / Math.tan((15 * Math.PI) / 180) / Math.min(camera.aspect, 1.9),
    a = Math.atan2(x, z) + spin + (still ? 0 : Math.sin(now / 9000) * 0.05),
    flat = Math.hypot(x, z),
    n = Math.hypot(flat, y);
  camera.position.set((Math.sin(a) * flat * dist) / n, (y * dist) / n, (Math.cos(a) * flat * dist) / n);
  camera.lookAt(0, -coast.tall * 3, 0);
  camera.setViewOffset(W, H, -W * side, W > 900 ? 0 : H * -0.02, W, H);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  renderer.render(scene, camera);
  const day = Math.round(at);
  if (day !== shown) {
    shown = day;
    slider.value = day;
    $("#date").textContent = date.format(new Date(coast.days[day] + "T00:00Z"));
    $("#nth").textContent = `Survey ${day + 1} of ${coast.days.length}`;
    if (coast.id === "sandmotor") $("#tip").textContent = `${coast.tip[0] - coast.tip[day]} m`;
  }
}
new ResizeObserver(size).observe(canvas);
new IntersectionObserver(([e]) => {
  cancelAnimationFrame(next);
  if (!e.isIntersecting) return;
  prev = performance.now();
  next = requestAnimationFrame(draw);
}).observe(canvas);
await choose("duck");
size();
scroll();
at = want;

// ---- how quickly a survey goes out of date ----
const chart = $("#stale");
let grown = still ? 1 : 0;
function plot(t) {
  const p = Math.min(2, devicePixelRatio || 1),
    w = chart.clientWidth,
    h = chart.clientHeight;
  if (!w) return;
  if (chart.width !== Math.round(w * p)) [chart.width, chart.height] = [Math.round(w * p), Math.round(h * p)];
  const c = chart.getContext("2d");
  c.setTransform(p, 0, 0, p, 0, 0);
  c.clearRect(0, 0, w, h);
  const small = w < 560,
    L = 46,
    B = 40,
    most = 200,
    X = (d) => L + (d / most) * (w - L - 12),
    Y = (v) => h - B - (v / 1.05) * (h - B - 26);
  c.font = `${small ? 13 : 15}px Bricolage, sans-serif`;
  c.fillStyle = "rgb(246 241 232 / .75)";
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    c.fillText(v ? `${Math.round(v * 100)} cm` : "0", 0, Y(v) + 5);
    c.fillStyle = "rgb(246 241 232 / .13)";
    c.fillRect(L, Y(v), w - L - 12, 1);
    c.fillStyle = "rgb(246 241 232 / .75)";
  }
  c.textAlign = "center";
  for (const d of small ? [0, 100] : [0, 50, 100, 150]) c.fillText(d ? `${d} days` : "same day", Math.max(L + 26, X(d)), h - 14);
  c.textAlign = "left";
  const pts = info.duck.points.filter(([d]) => d <= most);
  for (const [d, v] of pts) {
    const q = smooth(0, 0.35, t - (d / most) * 0.65);
    if (!q) continue;
    c.globalAlpha = 0.78 * q;
    c.fillStyle = "#e0a566";
    c.beginPath();
    c.arc(X(d), Y(v * q), small ? 3.2 : 4.5, 0, 7);
    c.fill();
  }
  c.globalAlpha = smooth(0.7, 1, t);
  const y = Y(info.duck.lull);
  c.fillStyle = "#ffc93c";
  c.fillRect(L, y - 1.5, (w - L - 12) * smooth(0.5, 1, t), 3);
  c.font = `700 ${small ? 14 : 17}px Bricolage, sans-serif`;
  const say = `Lull, from the video that day: ${Math.round(info.duck.lull * 100)} cm`,
    tw = c.measureText(say).width;
  c.fillStyle = "#04080a";
  c.globalAlpha *= 0.82;
  c.fillRect(w - 16 - tw - 6, y + 7, tw + 10, 24);
  c.globalAlpha = smooth(0.7, 1, t);
  c.fillStyle = "#ffc93c";
  c.fillText(say, w - 16 - tw, y + 25);
  c.globalAlpha = 1;
}
new ResizeObserver(() => plot(grown)).observe(chart);
new IntersectionObserver(
  ([e], o) => {
    if (!e.isIntersecting || grown) return;
    o.disconnect();
    const from = performance.now(),
      step = (now) => {
        plot((grown = Math.min(1, (now - from) / 2200)));
        if (grown < 1) requestAnimationFrame(step);
      };
    requestAnimationFrame(step);
  },
  { threshold: 0.4 },
).observe(chart);
document.fonts.ready.then(() => plot(grown));
window.sandYears = { choose, set: (v) => ((want = at = v), (held = scrollY)), get coast() { return coast; } }; // for tests and filming
