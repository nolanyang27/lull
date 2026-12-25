// Steps through the video one frame at a time, using the page's own drawing code.
import { World } from "/web/js/world.js";
import { N, M, makeBeach, makeSea, smooth } from "/web/js/beach.js";
import { Surf } from "/web/js/model.js";
import { features, Reader, ROWS, COLS, textbookMap } from "/web/js/read.js";
import { Ink, Film, scenes as flat, chart, EDGE, SHOWN } from "/web/js/draw.js";
import * as THREE from "/web/vendor/three.js";

const $ = (q) => document.querySelector(q),
  get = async (p, kind) => (await fetch(p))[kind]();
const words = await get("/tools/film/words.json", "json"),
  bed = makeBeach(),
  P = N * M;
$("#store").innerHTML = (await get("/web/index.html", "text")).match(/<body>([\s\S]*)<noscript>/)[1].replace(/id="(stage|sea|ink)"/g, "");
await import("/web/js/results.js");

const surf = await Surf.load(await get("/web/surf.wasm", "arrayBuffer"));
surf.bed(bed, true);
surf.waves(makeSea());
surf.restore(await get("/web/data/start.bin", "arrayBuffer"), await get("/web/data/start.json", "json"));
surf.linger(0);
const bytes = new Uint8Array(await get("/web/data/clip.bin", "arrayBuffer")),
  clip = { video: Float32Array.from(bytes, (v) => v / 255), frames: 256 };
const reader = await Reader.load(
  await get("/web/net.wasm", "arrayBuffer"),
  await get("/web/data/net.bin", "arrayBuffer"),
  await get("/web/data/net.json", "json"),
);
const feat = features(clip),
  inside = [],
  read = { ...reader.run(feat, ROWS, COLS, inside), feat, inside, video: bytes, id: 1 };
const coarse = (a) => Float32Array.from({ length: ROWS * COLS }, (_, n) => a[((n / COLS) | 0) * 2 * M + (n % COLS) * 4]),
  field = (f) => surf.read(f, new Float32Array(P));
read.real = coarse(bed);
const formula = textbookMap(feat);
read.textbook = document.createElement("canvas");
chart(read.textbook, formula.subarray(EDGE * COLS), null, SHOWN, COLS);
const store = $("#store"),
  part = (a) => a.subarray(EDGE * COLS);
chart(store.querySelector("#m-net"), part(read.depth), part(read.um), SHOWN, COLS);
chart(store.querySelector("#m-true"), part(read.real), part(coarse(field("meanu"))), SHOWN, COLS);

const world = new World($("#sea"), makeSea()),
  ink = new Ink($("#ink")),
  reel = new Film(),
  small = store.querySelector("#m-film").getContext("2d");
world.setBed(bed);
world.setGuess(read);
world.resize(1060, 1080, 1);
ink.size(1060, 1080, 1);
const push = () => world.push(field("eta"), surf.froth, field("meanu"), field("meanv"), surf.time);
push();
surf.step(1);
push();

const V = (...a) => new THREE.Vector3(...a);
const VIEWS = {
  glass: [V(-222, 262, 236), V(-6, -78, -112), 1],
  shore: [V(8, 62, 92), V(4, 0, -52), 0],
};
// which picture each part of the video uses, and which step's title and code go beside it
const PARTS = {
  top: { view: "glass", title: "#top h1", maps: true },
  sea: { view: "shore", from: "#sea-step" },
  film: { flat: "film", from: "#film" },
  waves: { flat: "waves", from: "#waves" },
  timing: { flat: "timing", from: "#timing-step" },
  network: { flat: "network", from: "#network" },
  answer: { view: "glass", title: "#answer h2", maps: true },
  learn: { extra: "#unseen", title: "#learn h2" },
  duck: { extra: ".duck", title: "#proof h2" },
  end: { view: "shore", title: "#limits h2", link: "lull-rips.vercel.app" },
};
let part_ = null,
  t = 0,
  clock = surf.time - 0.125;
const borrowed = [];
function open(name) {
  part_ = PARTS[name];
  part_.name = name;
  t = 0;
  const take = (q, to) => to.append(store.querySelector(q).cloneNode(true));
  if (part_.from) {
    take(part_.from + " h2", $("#title"));
    take(part_.from + " .code", $("#code"));
  } else take(part_.title, $("#title"));
  if (part_.link) $("#code").innerHTML = `<p class="link">${part_.link}</p>`;
  if (part_.maps || part_.extra) $("#extra").append(store.querySelector(part_.maps ? "#maps" : part_.extra)); // moved, so its canvases keep their pictures
  $("#ink").style.opacity = part_.flat ? 1 : 0;
  $("#sea").style.opacity = part_.view ? 1 : 0;
  world.showGuess(part_.view === "glass");
}
function frame() {
  const f = ((t * 24) | 0) % 256,
    lines = words.filter((w) => w.part === part_.name);
  const line = lines.filter((w) => w.at <= t + 0.001).pop();
  $("#cap").textContent = line ? line.text : "";
  if (part_.flat) {
    ink.film.show(bytes, f);
    ink.draw(part_.flat, read, 58, 16, f);
  }
  if (part_.maps) {
    reel.show(bytes, f);
    small.drawImage(reel.el, 0, 0);
  }
  if (part_.name === "duck") {
    const s = $("#extra #along");
    s.value = 15 + 70 * (0.5 - 0.5 * Math.cos(t * 0.35));
    s.oninput({ target: s });
  }
  if (part_.view) {
    clock += 1 / 30;
    while (world.times[1] < clock) {
      surf.step(1);
      push();
    }
    const [p, l, g] = VIEWS[part_.view],
      q = t + (part_.name === "answer" ? 30 : 0),
      swing = g ? Math.sin(q * 0.12) * 60 : t * 1.2;
    world.camera.position.set(p.x + swing, p.y, p.z - (g ? 0 : t * 0.6));
    world.camera.lookAt(l);
    world.camera.updateMatrixWorld();
    world.glass = g;
    world.draw(clock, 1 / 30);
  }
  t += 1 / 30;
}
/** Moves on without drawing, to start in the middle. */
const skip = (n) => {
  t += n / 30;
  if (part_.view) {
    world.grow = 1;
    clock += n / 30;
    for (let k = 0; k < Math.min(n, 60); k++) world.moveCurrent(1 / 30);
    while (world.times[1] < clock) {
      surf.step(1);
      push();
    }
  }
};
const off = (g) => {
  let sum = 0,
    count = 0;
  for (let n = 16 * COLS; n < (ROWS - 1) * COLS; n++)
    if (read.real[n] >= 0.3 && g[n] === g[n]) {
      sum += Math.abs(g[n] - read.real[n]);
      count++;
    }
  return Math.round((100 * sum) / count);
};
await document.fonts.load("700 40px Bricolage");
await document.fonts.ready;
window.video = { open, frame, skip, facts: { formula: off(formula), net: off(read.depth) } };
