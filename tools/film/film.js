// Renders the video one frame at a time. shoot.cjs asks for frame after frame and saves them.
import * as THREE from "../../web/vendor/three.js";
import { World } from "../../web/js/world.js";
import { Surf, crowd, person } from "../../web/js/model.js";
import { Camera, Reader, features, ROWS, COLS } from "../../web/js/read.js";
import { N, M, SHORE, WIDTH, makeBeach, makeSea, clamp, smooth, random } from "../../web/js/beach.js";

const FPS = 30, W = 1920, H = 1080, INK = "#f6f1e8", SOFT = "rgb(246 241 232 / .72)", RED = "#ff4a2e", YELLOW = "#ffc93c", SAND = "#efb679";
let now = 0;
performance.now = () => now * 1000;
Math.random = random(5);

const out = document.querySelector("#out"), x = out.getContext("2d");
const web = "../../web/", get = async (p, kind) => (await fetch(web + p))[kind]();
const json = await get("data/results.json", "json"), duck = json.duck;
const gl = document.createElement("canvas"), world = new World(gl, makeSea());
world.resize(W, H, 1);
const image = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
await document.fonts.load("700 80px Bricolage");

// ---- the sea ----
const surf = await Surf.load(await get("surf.wasm", "arrayBuffer")), bed = makeBeach();
surf.bed(bed, true);
surf.waves(makeSea());
surf.restore(await get("data/start.bin", "arrayBuffer"), await get("data/start.json", "json"));
world.setBed(bed);
surf.linger(0);
const field = (f) => surf.read(f, new Float32Array(N * M));
let owed = 0, cam = null;
function flow(seconds) {
  owed += seconds;
  let moved = false;
  while (owed >= 0.125 - 1e-9) {
    surf.step(1);
    owed -= 0.125;
    moved = true;
    if (cam && Math.round(surf.time / 0.125) % 4 === 0) cam.last = cam.shoot(field("eta"), field("foam"), bed).slice();
  }
  if (moved || !world.times) world.push(field("eta"), surf.froth, field("meanu"), field("meanv"), surf.time);
  for (const p of people) world.movePerson(p.body, p.s.x, p.s.y);
}
let people = [];
function drop(list, small) {
  world.clearPeople();
  surf.swimmers = list.map((p) => person(p.x, p.y, p.plan, p.side, p.speed));
  people = surf.swimmers.map((s, i) => ({ s, body: world.newPerson(list[i].color, small) }));
}

// ---- camera and lettering ----
const V = (...a) => new THREE.Vector3(...a);
function shot(keys, t) {
  let k = 0;
  while (k < keys.length - 2 && t > keys[k + 1][0]) k++;
  const [a, p, l, g] = keys[k], [b, q, m, h] = keys[k + 1], u = smooth(a, b, t);
  world.camera.position.copy(p).lerp(q, u);
  world.camera.position.x += Math.sin(t * 0.5) * 0.8;
  world.camera.lookAt(l.clone().lerp(m, u));
  world.camera.updateMatrixWorld();
  world.glass = g + (h - g) * u;
}
let drawing = true;
function sea(t) {
  if (!drawing) return;
  world.draw(surf.time + owed - 0.125, 1 / FPS);
  x.drawImage(gl, 0, 0);
}
const fade = (t, a, b, d = 0.5) => smooth(a, a + d, t) * (1 - smooth(b - d, b, t));
function type(text, px, py, size, { a = 1, color = INK, weight = 700, stretch = "semi-condensed", align = "left", gap = 0.98 } = {}) {
  if (a <= 0.003) return;
  x.globalAlpha = a;
  x.fillStyle = color;
  x.textAlign = align;
  x.fontStretch = size > 60 ? stretch : "normal";
  x.letterSpacing = size > 60 ? `${-0.032 * size}px` : "0px";
  x.font = `${weight} ${size}px Bricolage`;
  text.split("\n").forEach((line, i) => x.fillText(line, px, py + i * size * gap));
  x.globalAlpha = 1;
}
function shade(a, side = "bottom") {
  const g = side === "bottom" ? x.createLinearGradient(0, H, 0, H * 0.45) : x.createLinearGradient(0, 0, W * 0.56, 0);
  g.addColorStop(0, `rgb(4 8 10 / ${a})`);
  g.addColorStop(1, "rgb(4 8 10 / 0)");
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
}
function box(img, px, py, w, h, a = 1, r = 16) {
  x.save();
  x.globalAlpha = a;
  x.beginPath();
  x.roundRect(px, py, w, h, r);
  x.clip();
  x.imageSmoothingQuality = "high";
  const s = Math.max(w / img.width, h / img.height), iw = img.width * s, ih = img.height * s;
  x.drawImage(img, px + (w - iw) / 2, py + (h - ih) / 2, iw, ih);
  x.restore();
}
const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const tint = (d) => (d < 0.05 ? [120, 88, 58] : d < 2.4 ? mix([232, 176, 112], [38, 104, 112], smooth(0.05, 2.4, d)) : mix([38, 104, 112], [6, 22, 32], smooth(2.4, 6, d)));
function chart(rows, cols, depth, onshore, scale) {
  const c = canvas(cols * scale, rows * scale), g = c.getContext("2d"), im = g.createImageData(c.width, c.height);
  for (let r = 0; r < c.height; r++)
    for (let k = 0; k < c.width; k++) {
      const i = clamp((r + 0.5) / scale - 0.5, 0, rows - 1.001), j = clamp((k + 0.5) / scale - 0.5, 0, cols - 1.001), a = i | 0, b = j | 0, u = i - a, v = j - b;
      const at = (f) => (f(a, b) * (1 - v) + f(a, b + 1) * v) * (1 - u) + (f(a + 1, b) * (1 - v) + f(a + 1, b + 1) * v) * u;
      const d = at(depth), o = onshore && d > 0.3 ? smooth(0.1, 0.45, -at(onshore)) * 0.9 : 0, line = d > 0.2 && Math.abs((((d % 1) + 1) % 1) - 0.5) > 0.47 ? 30 : 0;
      im.data.set([...mix(tint(d), [255, 70, 44], o).map((q) => q + line), 255], (r * c.width + k) * 4);
    }
  g.putImageData(im, 0, 0);
  return c;
}
function gray(rows, cols, v) {
  const c = canvas(cols, rows), g = c.getContext("2d"), im = g.createImageData(cols, rows);
  for (let n = 0; n < rows * cols; n++) im.data.set([v(n), v(n), v(n), 255], n * 4);
  g.putImageData(im, 0, 0);
  return c;
}

// ---- scenes ----
const HERO = [V(8, 68, 86), V(8, 0, -61)], UNDER = [V(-205, 170, 165), V(-62, -30, -92)];
const scenes = {
  hero: {
    length: 11,
    frame(t) {
      flow(1 / FPS);
      shot([[0, V(-2, 54, 98), V(5, 0, -65), 0], [11, ...HERO, 0]], t);
      sea(t);
      shade(0.6);
      type("Where would\nyou swim?", 96, 800, 168, { a: fade(t, 5.2, 11.5, 0.7) });
    },
  },
  drop: {
    length: 15,
    start() {
      drop([{ x: SHORE - 52, y: 222, plan: "drift", color: 0xffc93c }]);
    },
    frame(t) {
      const fast = 1 + 11 * smooth(1.5, 4, t) - 11 * smooth(12.5, 14, t);
      flow(fast / FPS);
      const p = people[0], z = p.s.x - SHORE, q = p.body.pos, far = clamp(-z / 160);
      const eye = HERO[0].clone().lerp(V(q.x * 0.6, 40 + far * 22, 62 - far * 50), smooth(0, 4, t)), look = HERO[1].clone().lerp(V(q.x, 0, q.z), 0.55 * smooth(0, 4, t));
      this.eye = this.eye ? this.eye.lerp(eye, 0.05) : eye;
      this.look = this.look ? this.look.lerp(look, 0.05) : look;
      shot([[0, this.eye, this.look, 0], [1, this.eye, this.look, 0]], 0);
      sea(t);
      shade(0.6);
      type(`${Math.round(-z)} m out`, 96, 890, 200, { a: fade(t, 0.8, 15.5) });
      type(`${Math.floor(p.s.t / 60)}:${String(Math.floor(p.s.t % 60)).padStart(2, "0")} of floating`, 106, 970, 48, { a: fade(t, 0.8, 15.5), weight: 600, color: YELLOW });
    },
  },
  under: {
    length: 22,
    frame(t) {
      flow(1 / FPS);
      shot([[0, ...HERO, 0], [1, ...HERO, 0], [7, ...UNDER, 1], [22, V(-150, 150, 170), V(-20, -30, -88), 1]], t);
      sea(t);
      shade(0.85 * smooth(3, 6, t), "left");
      type("The calm strip\nis the current.", 96, 200, 104, { a: fade(t, 5, 22.5) });
      type("Waves break on the sandbar", 100, 420, 44, { a: fade(t, 8, 22.5), color: SAND, weight: 600 });
      type("Water piles up at the beach", 100, 492, 44, { a: fade(t, 11, 22.5), weight: 600 });
      type("It drains out through the gap", 100, 564, 44, { a: fade(t, 13.5, 22.5), color: "#ff7a63", weight: 600 });
    },
  },
  facts: {
    length: 12,
    frame(t) {
      flow(1 / FPS);
      shot([[0, V(60, 30, 66), V(20, 0, -70), 0], [13, V(40, 34, 68), V(20, 0, -72), 0]], t);
      sea(t);
      x.fillStyle = "rgb(4 8 10 / .62)";
      x.fillRect(0, 0, W, H);
      const a = fade(t, 0.4, 6), b = fade(t, 6.1, 12.4);
      type("22%", 96, 470, 330, { a });
      type("of 132 people on a New Zealand beach could find\nthe rip in front of them.", 106, 590, 50, { a, weight: 500, gap: 1.3 });
      type("Pitman et al., 2021", 106, 740, 30, { a, weight: 400, color: SOFT });
      type("100+", 96, 470, 330, { a: b });
      type("people are thought to drown in rips every year\nin the United States.", 106, 590, 50, { a: b, weight: 500, gap: 1.3 });
      type("Brewster et al., 2019", 106, 740, 30, { a: b, weight: 400, color: SOFT });
    },
  },
  out: {
    length: 19,
    start() {
      const colors = { in: 0xff4a2e, along: 0xffc93c, drift: 0xffffff };
      const list = crowd(235).map((p) => ({ ...p, color: colors[p.plan] }));
      drop(list, true);
    },
    frame(t) {
      const run = smooth(2.5, 4, t);
      if (people[0].s.t < 300) flow(t < 2.5 ? 0.125 / FPS : (1 + 31 * run) / FPS);
      else flow(1 / FPS);
      const T = Math.min(300, people[0].s.t);
      this.done = this.done || {};
      const count = (plan) => people.filter((p) => p.s.plan === plan && p.s.done).length;
      if (people[0].s.t <= 300) this.count = { in: count("in"), along: count("along"), drift: count("drift") };
      shot([[0, V(-60, 150, 118), V(-18, -20, -104), 0.82], [20, V(-20, 160, 120), V(0, -20, -110), 0.82]], t);
      sea(t);
      shade(0.88, "left");
      type("So how do\nyou get out?", 96, 190, 104, { a: fade(t, 0.2, 20.5) });
      [["in", RED, "Straight for the sand"], ["along", YELLOW, "Sideways first, then in"], ["drift", "#ffffff", "Float"]].forEach(([plan, color, name], i) => {
        const a = fade(t, 1 + i * 0.5, 20.5), y = 440 + i * 150;
        x.globalAlpha = a;
        x.fillStyle = color;
        x.beginPath();
        x.arc(116, y - 16, 15, 0, 7);
        x.fill();
        type(name, 160, y, 46, { a, weight: 650 });
        type(`${this.count[plan]} of 24 back on the sand`, 160, y + 50, 34, { a, weight: 400, color: SOFT });
      });
      type(`${Math.floor(T / 60)}:${String(Math.floor(T % 60)).padStart(2, "0")} of 5:00`, 100, 930, 60, { a: fade(t, 2.4, 20.5), weight: 600 });
    },
  },
  read: {
    length: 32,
    async start() {
      this.reader = await Reader.load(await get("net.wasm", "arrayBuffer"), await get("data/net.bin", "arrayBuffer"), await get("data/net.json", "json"));
      cam = new Camera();
      cam.clear();
      this.next = 256;
      world.showGuess(true);
      flow(0.5);
      flow(0.5);
    },
    frame(t) {
      // 256 s of waves pass in the middle of the scene
      const fast = 1 + 13 * smooth(6, 8, t) - 13 * smooth(25, 27, t);
      if (cam.count < 512) flow(fast / FPS);
      else flow(1 / FPS);
      if (cam.count >= this.next && this.next <= 512) {
        const clip = cam.clip(), g = this.reader.run(features(clip));
        world.setGuess(g);
        this.next += 64;
        this.guess = chart(ROWS - 14, COLS, (i, j) => g.depth[(i + 14) * COLS + j], (i, j) => g.um[(i + 14) * COLS + j], 8);
        const um = field("meanu");
        let e = 0, n = 0;
        for (let i = 16; i < ROWS; i++) for (let j = 0; j < COLS; j++) { const d = bed[i * 2 * M + j * 4]; if (d >= 0.3) { e += Math.abs(g.depth[i * COLS + j] - d); n++; } }
        this.err = Math.round((e / n) * 100);
        this.true = chart(ROWS - 14, COLS, (i, j) => bed[(i + 14) * 2 * M + j * 4], (i, j) => um[(i + 14) * 2 * M + j * 4], 8);
      }
      shot([[0, V(-60, 90, 150), V(-20, -10, -100), 0], [6, V(-90, 120, 160), V(-40, -10, -100), 0], [15, V(-250, 235, 150), V(-92, -40, -128), 1], [32, V(-190, 215, 175), V(-70, -40, -120), 1]], t);
      sea(t);
      shade(0.9 * smooth(1, 3, t), "left");
      type("Can you read it\nfrom the surface?", 96, 190, 96, { a: fade(t, 1, 32.5) });
      const w = 262, h = (w * (ROWS - 14)) / COLS / 1.25, y = 420;
      if (cam.last) box(gray(ROWS - 14, COLS, (n) => clamp((cam.last[n + 14 * COLS] - 0.2) * 1.7) * 255), 100, y, w, h, fade(t, 3, 32.5));
      type("The camera sees", 100, y + h + 44, 32, { a: fade(t, 3, 32.5), weight: 500 });
      if (this.guess) {
        this.seen ??= t;
        const a = fade(t, this.seen, 32.5);
        box(this.guess, 392, y, w, h, a);
        type("Lull reads", 392, y + h + 44, 32, { a, weight: 500, color: YELLOW });
        box(this.true, 684, y, w, h, a);
        type("Really there", 684, y + h + 44, 32, { a, weight: 500 });
        type(`Off by ${this.err} cm on average`, 100, y + h + 130, 48, { a, weight: 650 });
      } else type(`${Math.floor(cam.count / 2)} of 128 seconds watched`, 380, y + 40, 34, { a: fade(t, 4, 32.5), weight: 500, color: SOFT });
    },
  },
  school: {
    length: 15,
    async start() {
      const b = new Uint8Array(await (await fetch("beaches.bin")).arrayBuffer());
      this.b = b.subarray(8);
      [this.n, this.t, this.r, this.c] = new Uint16Array(b.buffer, 0, 4);
    },
    frame(t) {
      x.fillStyle = "#04080a";
      x.fillRect(0, 0, W, H);
      const across = 8, w = W / across, h = (w * this.r) / this.c, zoom = 2.6 - 1.6 * smooth(0, 7, t), f = Math.floor((t * 15) % this.t), size = this.r * this.c;
      x.save();
      x.translate(W / 2, H / 2);
      x.scale(zoom, zoom);
      x.translate(-W / 2, -H / 2);
      for (let k = 0; k < this.n; k++) {
        const g = this.b.subarray((k * this.t + f) * size, (k * this.t + f + 1) * size);
        box(gray(this.r, this.c, (n) => g[n]), (k % across) * w + 4, Math.floor(k / across) * h + 4 - 40, w - 8, h - 8, 1, 6);
      }
      x.restore();
      x.fillStyle = `rgb(4 8 10 / ${0.74 * smooth(6, 8, t)})`;
      x.fillRect(0, 0, W, H);
      const a = fade(t, 7, 17.5);
      type(json.sim.trainbeaches.toLocaleString("en-US"), 96, 480, 330, { a });
      type("simulated beaches to learn from. None of them exist.", 106, 580, 50, { a, weight: 500 });
      type("The same wave physics runs live in your browser, with no server.", 106, 670, 38, { a: fade(t, 10.5, 17.5), weight: 400, color: SOFT });
    },
  },
  duck: {
    length: 26,
    async start() {
      this.photo = await image(web + "data/duck.jpg");
      const { rows: R, cols: C } = duck, v = (k) => (i, j) => (duck[k][i * C + j] === -9999 ? -1 : duck[k][i * C + j] / 100);
      this.over = gray(R, C, (n) => duck.frame[n]);
      this.lull = chart(R, C, v("lull"), null, 6);
      this.survey = chart(R, C, v("survey"), null, 6);
    },
    frame(t) {
      x.fillStyle = "#04080a";
      x.fillRect(0, 0, W, H);
      const a = 1 - smooth(6, 7, t), z = 1 + t * 0.012;
      if (a > 0) {
        x.save();
        x.globalAlpha = a;
        x.translate(W / 2, H / 2);
        x.scale(z, z);
        const s = Math.max(W / this.photo.width, H / this.photo.height);
        x.drawImage(this.photo, (-this.photo.width * s) / 2, (-this.photo.height * s) / 2, this.photo.width * s, this.photo.height * s);
        x.restore();
        shade(0.7 * a);
        type("Now a real one.", 96, 850, 150, { a: fade(t, 0.5, 6.6) });
        type("Duck, North Carolina. 16 November 2015.", 104, 925, 44, { a: fade(t, 1.2, 6.6), weight: 500 });
      }
      if (t < 6.4) return;
      const b = fade(t, 6.6, 27.5), w = 830, h = w * 0.425, L = 100, at = Math.round((duck.cols - 1) * (0.12 + 0.74 * smooth(13, 25, t)));
      const wipe = smooth(9, 11.5, t);
      box(this.over, L, 90, w, h, b);
      if (wipe > 0) {
        x.save();
        x.beginPath();
        x.rect(L, 90, w * wipe, h);
        x.clip();
        box(this.lull, L, 90, w, h, b);
        x.restore();
      }
      type(wipe < 0.5 ? "The video, seen from above" : "The seabed Lull read from the video", L, 90 + h + 42, 30, { a: b, weight: 500, color: wipe < 0.5 ? INK : YELLOW });
      const c = fade(t, 11.5, 27.5);
      box(this.survey, W - L - w, 90, w, h, c);
      type("The seabed the Army Corps measured", W - L - w, 90 + h + 42, 30, { a: c, weight: 500, color: SAND });
      const d = fade(t, 12.5, 27.5);
      x.globalAlpha = d;
      x.fillStyle = YELLOW;
      for (const l of [L, W - L - w]) x.fillRect(l + ((at + 0.5) / duck.cols) * w - 2, 90, 4, h);
      this.slice(at, 100, 570, 1160, 370, d);
      const s = json.duck.score, e = fade(t, 16, 27.5);
      type(`${Math.round(s.lull.mae * 100)} cm`, 1340, 700, 130, { a: e, color: YELLOW });
      type("average error", 1346, 750, 36, { a: e, weight: 500 });
      type("Not a blind test: early scores here helped us fix the simulator.", 1346, 914, 20, { a: fade(t, 18, 27.5), weight: 400, color: SOFT });
      type(`The standard method: ${Math.round(s.cbathy.mae * 100)} cm`, 1346, 830, 28, { a: fade(t, 18, 27.5), weight: 400, color: SOFT });
      type(`Guessing without the video: ${Math.round(s["no video"].mae * 100)} cm`, 1346, 872, 28, { a: fade(t, 18, 27.5), weight: 400, color: SOFT });
    },
    slice(at, px, py, w, h, a) {
      const { rows: R, cols: C } = duck, X = (i) => px + ((R - 1 - i) / (R - 1)) * w, Y = (v) => py + ((v + 0.8) / 7.6) * h;
      const path = (k) => { x.beginPath(); let on = false; for (let i = 0; i < R; i++) { const v = duck[k][i * C + at]; if (v === -9999) { on = false; continue; } x[on ? "lineTo" : "moveTo"](X(i), Y(v / 100)); on = true; } };
      x.save();
      x.globalAlpha = a;
      x.beginPath();
      x.roundRect(px, py, w, h, 16);
      x.clip();
      x.fillStyle = "#0b1a1d";
      x.fillRect(px, Y(0), w, h);
      path("survey");
      x.lineTo(X(R - 1), py + h);
      x.lineTo(X(0), py + h);
      x.closePath();
      x.fillStyle = "#c79460";
      x.fill();
      x.lineWidth = 6;
      x.lineJoin = "round";
      x.strokeStyle = YELLOW;
      path("lull");
      x.stroke();
      x.restore();
    },
  },
  end: {
    length: 13,
    frame(t) {
      flow(1 / FPS);
      shot([[0, ...HERO, 0], [15, V(8, 80, 112), V(8, 0, -64), 0]], t);
      sea(t);
      shade(0.6);
      x.fillStyle = `rgb(4 8 10 / ${0.35 * smooth(8, 10, t)})`;
      x.fillRect(0, 0, W, H);
      type("Swim near a lifeguard.", 96, 880, 130, { a: fade(t, 1, 8.5) });
      type("Lull", 96, 860, 300, { a: smooth(9, 10, t) });
      type("Where would you swim?", 112, 940, 48, { a: smooth(9.6, 10.6, t), weight: 500 });
    },
  },
};
let scene = null, count = 0;
window.film = {
  scenes: Object.fromEntries(Object.entries(scenes).map(([k, s]) => [k, s.length])),
  async open(name, warm = 0) {
    scene = scenes[name];
    surf.step(Math.round(warm * 8));
    world.push(field("eta"), surf.froth, field("meanu"), field("meanv"), surf.time);
    if (scene.start) await scene.start.call(scene);
    count = 0;
  },
  frame(draw = true) {
    now += 1 / FPS;
    drawing = draw;
    x.globalAlpha = 1;
    scene.frame(count++ / FPS);
    return draw ? out.toDataURL("image/jpeg", 0.92) : null;
  },
};
