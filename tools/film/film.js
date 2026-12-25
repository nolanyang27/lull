// Steps through the video one frame at a time, using the page's own drawing code.
import { World } from "/web/js/world.js";
import { N, M, SHORE, makeBeach, makeSea, smooth } from "/web/js/beach.js";
import { Surf } from "/web/js/model.js";
import { features, Reader, ROWS, COLS, textbookMap, blend } from "/web/js/read.js";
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
const push = () => world.push(field("eta"), surf.froth, surf.time);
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
  top: { view: "glass", title: "#lull h2", maps: true, surface: 12, swim: [2, 11.5] },
  sea: { view: "shore", from: "#sea-step" },
  film: { flat: "film", from: "#film" },
  waves: { flat: "waves", from: "#waves" },
  timing: { flat: "timing", from: "#timing-step" },
  network: { flat: "network", from: "#network" },
  answer: { view: "glass", title: "#answer h2", maps: true, list: [[0.4, "75 cm", "off, using the formula alone"], [3.2, "41 cm", "with neighbors averaged"], [5.6, "8 cm", "with the network"]] },
  learn: { extra: "#unseen", title: "#learn h2", list: [[0.4, "2,260", "beaches to learn from"], [5.4, "260", "kept back as a test"], [8.6, "17 cm", "off on average in the test"]] },
  duck: { extra: ".duck", title: "#proof h2", list: [[9.0, "30 cm", "Lull"], [11.4, "27 cm", "cBathy, the standard method"], [11.6, "56 cm", "a guess with no video"], [13.6, "63 cm", "Lull on a second recording"]] },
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
  const code = $("#code pre");
  if (code) {
    // big enough to read in a small player: no comments, and only the marked line if the rest is long
    let rows = [...code.querySelectorAll("span")].map((e) => [e.textContent.replace(/ *\/\/.*/, ""), !!e.closest("mark")]);
    if (Math.max(...rows.map(([s]) => s.length)) > 50) rows = rows.filter(([, key]) => key).map(([s, key]) => [s.trim(), key]);
    code.replaceChildren(
      ...rows.map(([s, key]) => Object.assign(document.createElement(key && rows.length > 1 ? "mark" : "span"), { textContent: s })),
    );
    code.style.fontSize = Math.min(38, 660 / 0.602 / Math.max(...rows.map(([s]) => s.length))) + "px";
  }
  if (part_.list)
    $("#code").innerHTML = `<dl>${part_.list.map(([, a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join("")}</dl>`;
  if (part_.link) $("#code").innerHTML = `<p class="link">${part_.link}</p>`;
  if (part_.maps || part_.extra) $("#extra").append(store.querySelector(part_.maps ? "#maps" : part_.extra)); // moved, so its canvases keep their pictures
  $("#ink").style.opacity = part_.flat ? 1 : 0;
  $("#sea").style.opacity = part_.view ? 1 : 0;
  world.showGuess(part_.view === "glass");
  world.drop((surf.you = null));
  if (part_.surface) world.grow = 0;
}
/** Moves the sea on by one frame, eight times faster while someone is floating in it. */
function sail() {
  const [from, to] = part_.swim || [9e9, 0];
  if (!surf.you && t >= from && t < to) {
    surf.drop(SHORE - 52, 222);
    world.drop(surf.you);
  }
  const swimming = surf.you && t < to;
  clock += (swimming ? 8 : 1) / 30;
  const { x, y } = surf.you || {};
  while (world.times[1] < clock) {
    surf.step(1);
    push();
  }
  if (surf.you && !swimming) Object.assign(surf.you, { x, y }); // the ride is over
  if (swimming) world.float(surf.you);
}
const V0 = V(),
  V1 = V();
function frame() {
  const f = ((t * 24) | 0) % 256,
    lines = words.filter((w) => w.part === part_.name);
  const line = lines.filter((w) => w.at <= t + 0.001).pop();
  $("#cap").textContent = line ? line.text : "";
  if (part_.flat) {
    ink.film.show(bytes, f);
    ink.draw(part_.flat, read, 58, 16, f);
  }
  part_.list?.forEach(([at], k) => ($("#code dl").children[k].style.opacity = t >= at ? 1 : 0));
  if (part_.maps) {
    $("#extra").style.opacity = part_.surface ? smooth(part_.surface + 1, part_.surface + 2, t) : 1;
    reel.show(bytes, f);
    small.drawImage(reel.el, 0, 0);
  }
  if (part_.name === "duck") {
    const s = $("#extra #along");
    s.value = 15 + 70 * (0.5 - 0.5 * Math.cos(t * 0.35));
    s.oninput({ target: s });
  }
  if (part_.view) {
    sail();
    const [p, l, g] = VIEWS[part_.view],
      q = t + (part_.name === "answer" ? 30 : 0),
      swing = g ? Math.sin(q * 0.12) * 60 : t * 1.2;
    world.camera.position.set(p.x + swing, p.y, p.z - (g ? 0 : t * 0.6));
    V1.copy(l);
    const sink = part_.surface ? smooth(part_.surface, part_.surface + 2.6, t) : 1; // the video opens on plain water
    if (sink < 1) {
      world.camera.position.lerpVectors(V0.copy(VIEWS.shore[0]).setX(8 + t), world.camera.position.clone(), sink);
      V1.lerpVectors(VIEWS.shore[1], l, sink);
      world.showGuess(sink > 0.5);
      if (sink < 0.5) world.grow = 0;
    }
    world.camera.lookAt(V1);
    world.camera.updateMatrixWorld();
    world.glass = g * smooth(0.02, 0.98, sink);
    world.draw(clock, 1 / 30);
  }
  t += 1 / 30;
}
/** Moves on without drawing, to start in the middle. */
const skip = (n) => {
  if (part_.view) {
    world.grow = 1;
    for (let k = 0; k < Math.min(n, 60); k++) world.moveCurrent(1 / 30);
    for (let k = 0; k < n; k++, t += 1 / 30) sail();
  } else t += n / 30;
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
window.video = { open, frame, skip, where: () => surf.you && [SHORE - surf.you.x, surf.you.t], facts: { formula: off(formula), blended: off(textbookMap(blend(feat))), net: off(read.depth) } };
