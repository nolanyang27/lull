// Steps through the video one frame at a time, using the page's own drawing code.
import { World } from "/web/js/world.js";
import { N, M, SHORE, makeSea, smooth } from "/web/js/beach.js";
import { Surf } from "/web/js/model.js";
import { features, Reader, ROWS, COLS, textbookMap, blend } from "/web/js/read.js";
import { Ink, Film, scenes as flat, chart, EDGE, SHOWN } from "/web/js/draw.js";
import { PLACES } from "/web/js/places.js";
import { openSea, openFilm, unzip } from "/web/js/pack.js";
import * as THREE from "/web/vendor/three.js";

const $ = (q) => document.querySelector(q),
  get = async (p, kind) => (await fetch(p))[kind]();
const words = await get("/tools/film/words.json", "json"),
  P = N * M;
$("#store").innerHTML = (await get("/web/index.html", "text")).match(/\n(<header>[\s\S]*)<noscript>/)[1].replace(/id="(stage|sea|ink)"/g, "");

const surf = await Surf.load(await get("/web/surf.wasm", "arrayBuffer"));
const reader = await Reader.load(
  await get("/web/net.wasm", "arrayBuffer"),
  await get("/web/data/net.bin", "arrayBuffer"),
  await get("/web/data/net.json", "json"),
);
const coarse = (a) => Float32Array.from({ length: ROWS * COLS }, (_, n) => a[((n / COLS) | 0) * 2 * M + (n % COLS) * 4]),
  field = (f) => surf.read(f, new Float32Array(P)),
  store = $("#store"),
  numbers = await get("/web/data/numbers.json", "json"),
  part = (a) => a.subarray(EDGE * COLS);
/** Everything about one beach: its sand, a sea in motion, two minutes of film, and Lull's reading of it. */
async function visit(id) {
  const at = `/web/data/${id === "practice" ? "" : id + "/"}`,
    { bed: sand, state: start, info } = openSea(await unzip(await get(at + "sea.bin", "arrayBuffer"))),
    video = openFilm(await unzip(await get(at + "film.bin", "arrayBuffer"))),
    feat = features({ video: Float32Array.from(video, (v) => v / 255), frames: 256 }),
    inside = [],
    sea = makeSea(PLACES[id].sea),
    read = { ...reader.run(feat, ROWS, COLS, inside), feat, inside, video, id, real: coarse(sand), fine: sand, period: PLACES[id].sea?.period ?? 10 };
  return { id, sand, start, info, sea, read };
}
for (const e of store.querySelectorAll("h2 [data-n]")) e.textContent = e.dataset.n.split(".").reduce((o, k) => o[k], numbers).toLocaleString("en-US");
const beaches = {};
for (const id of Object.keys(PLACES)) beaches[id] = await visit(id);
let here;
/** Puts the simulation on a beach and draws its two maps. */
function move(id) {
  here = beaches[id];
  surf.bed(here.sand, true);
  surf.waves(here.sea);
  surf.restore(here.start, here.info);
  surf.froth.fill(0);
  surf.linger(0);
  const { read } = here;
  chart(document.querySelector("#m-net"), part(read.depth), part(read.um), SHOWN, COLS);
  chart(document.querySelector("#m-true"), part(read.real), part(coarse(field("meanu"))), SHOWN, COLS);
}
move("practice");
const { read, sand: bed } = here,
  { feat, video: bytes } = read,
  formula = textbookMap(feat);
read.textbook = document.createElement("canvas");
chart(read.textbook, formula.subarray(EDGE * COLS), null, SHOWN, COLS);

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
  shore: [V(8, 50, 88), V(4, 0, -82), 0],
  tower: [V(0, 100, 146), V(0, 0, -62), 0],
};
// which picture each part of the video uses, and what goes beside it
const real = (await get("/web/data/real.json", "json")).scores,
  off_ = (place, what) => `${Math.round(real[place][what] * 100)} cm`;
const pick = (name, what) => `${Math.round(name[what] * 100)} cm`,
  duck = numbers.duck;
const PARTS = {
  top: { view: "glass", title: "#lull h2", maps: true, surface: 12, swim: [2, 11.5] },
  places: { view: "glass", title: "#lull h2", maps: true, visits: [[7.9, "pipeline", 1.8], [12.55, "duck", 1.2], [15.95, "sandmotor", 1.5]] },
  film: { flat: "film", from: "#film" },
  waves: { flat: "waves", from: "#waves" },
  stripes: { flat: "stripes", title: "#timing-step h2" },
  timing: { flat: "timing", title: "#compare-step h2", code: "#compare-step .code" },
  network: { flat: "network", from: "#network" },
  duck: { page: "results", title: "#proof h2", show: ["#tower", ".cut"], list: [[8.6, pick(duck.lull, "mae"), "Lull"], [11, pick(duck.cbathy, "mae"), "cBathy, the standard method"], [13.2, pick(duck["no video"], "mae"), "a guess with no video"]] },
  days: { heading: "A calm day and a rough one", show: [".days"], class: "both", list: [[2.6, `${numbers.flow.nov16.flagged} of ${numbers.flow.nov16.films}`, "two-minute stretches flagged on the calm day"], [5, `${numbers.flow.nov18.flagged} of ${numbers.flow.nov18.films}`, "flagged in rough surf"]] },
  yours: { page: "yours", title: "#yours h2", show: ["#yours"] },
  guard: { view: "tower", title: "#guard h2" },
  learn: { page: "learn", title: "#learn h2", show: ["#replay"] },
  wall: { page: "wall", heading: `${numbers.real.all.seabeds} pieces of real seabed`, show: ["#wall"], press: [[0, "[data-side=sand]"], [3.8, "[data-side=read]"], [7.4, "[data-sort=error]"]], list: [[7.6, off_("all", "error"), "average depth error"], [10, off_("all", "no_video"), "for a guess with no video"]] },
  moves: { page: "years", title: "#moves h2", show: ["#sand"], beside: ["#date"], coasts: [[0, "duck", 38]] },
  end: { view: "glass", title: "#lull h2", link: "lull-rips.vercel.app", late: 40 },
};
let part_ = null,
  t = 0,
  clock = surf.time - 0.125;
const rest = (ms) => new Promise((f) => setTimeout(f, ms));
async function open(name) {
  part_ = PARTS[name];
  part_.name = name;
  t = 0;
  const take = (q, to) => to.append(store.querySelector(q).cloneNode(true));
  if (part_.heading) $("#title").innerHTML = `<h2>${part_.heading}</h2>`;
  else if (part_.from) {
    take(part_.from + " h2", $("#title"));
    take(part_.from + " .code", $("#code"));
  } else take(part_.title, $("#title"));
  if (part_.code) take(part_.code, $("#code"));
  const h = $("#title h2");
  if (h) h.innerHTML = h.innerHTML.replace(/^\d\. /, ""); // the steps are numbered on the page only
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
  if (part_.visits) $("#code").innerHTML = "<dl></dl>";
  if (part_.show) {
    // the page's own section, moved onto the stage
    for (const q of part_.show) $("#extra").append(store.querySelector(q));
    $("#extra").className = part_.class || part_.page;
    for (const i of $("#extra").querySelectorAll("img")) await ((i.loading = "eager"), i.decode());
  }
  if (part_.page) {
    for (const q of part_.beside || []) $("#code").append(store.querySelector(q));
    await import(`/web/js/${part_.page}.js`);
    if (part_.coasts) for (const [, id] of [...part_.coasts].reverse()) await sandYears.choose(id);
    await rest(400); // let it notice that it can be seen
  }
  if (name === "duck") {
    // read all of it first, then show each reading when the words get there
    $("#store #more").click();
    while (reading.errors.length < 4) await rest(100);
    reading.blank();
  }
  if (name === "yours") {
    while ($("#read-it").disabled) await rest(100);
    $("#read-it").click();
    while (!yours.result) await rest(100);
    yours.film.pause();
    yours.veil();
    part_.corners = yours.corners.map((p) => p.slice());
    $("#yours-now").textContent = "";
  }
  if (name === "guard") {
    world.plant([222, 254]);
    world.setGuess(read);
  }
  if (part_.link) $("#code").innerHTML = `<p class="link">${part_.link}</p>`;
  if (part_.maps) $("#extra").append(store.querySelector("#maps")); // moved, so its canvases keep their pictures
  $("#ink").style.opacity = part_.flat ? 1 : 0;
  $("#sea").style.opacity = part_.view ? 1 : 0;
  world.showGuess(part_.view === "glass");
  world.setGuess(read);
  world.drop((surf.you = null));
  world.shown = part_.surface ? 0 : 1;
}
/** How far the camera has gone from the plain water down to the seabed. */
function sunk() {
  const last = part_.visits?.findLast(([at]) => t >= at);
  if (part_.surface) return smooth(part_.surface, part_.surface + 2.6, t);
  return last ? smooth(last[0] + last[2], last[0] + last[2] + 1.2, t) : 1;
}
/** Moves the sea on by one frame, eight times faster while someone is floating in it. */
function sail() {
  const [from, to] = part_.swim || [9e9, 0];
  if (!surf.you && t >= from && t < to) {
    surf.drop(SHORE - 52, 222);
    world.drop(surf.you);
  }
  if (surf.you && SHORE - surf.you.x > 112) part_.swim = [0, 0]; // sixty metres out, as on the page
  const swimming = surf.you && t < to && part_.swim[1];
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
/** Cuts to another beach: first the water and the weather for some seconds, then down to the seabed. */
function travel() {
  for (const [at, id, hold] of part_.visits) {
    if (here.id !== id && t >= at && t < at + 0.05) {
      move(id);
      world.setWaves(here.sea);
      world.setBed(here.sand);
      world.setGuess(here.read);
      world.dress(id, 0);
      world.shown = 0;
      world.times = [-1, -1];
      push();
      surf.step(1);
      push();
      clock = surf.time - 0.125;
      $("#title").innerHTML = "<h2>Real seabeds, simulated waves</h2>";
      const row = document.createElement("div");
      row.dataset.at = at + hold + 0.6;
      row.style.opacity = 0;
      row.innerHTML = `<dt>${off(here.read.depth, here.read.real)} cm</dt><dd>off at ${PLACES[id].name}</dd>`;
      $("#code dl").append(row);
    }
  }
  for (const row of $("#code dl").children) row.style.opacity = smooth(+row.dataset.at, +row.dataset.at + 0.4, t);
}
/** Your own clip: the corners slide into place, the reading comes in, and a finger goes over it. */
async function clip() {
  const { film, corners } = yours,
    k = 1 - smooth(1.2, 3.6, t),
    shift = [[60, 26], [-90, 20], [-120, 40], [110, 30]];
  corners.forEach((c, i) => ((c[0] = part_.corners[i][0] + (shift[i][0] / 1280) * k), (c[1] = part_.corners[i][1] + (shift[i][1] / 364) * k)));
  if (t < 6) yours.veil();
  yours.point(...(t > 8.4 ? [0.3 + 0.35 * smooth(8.4, 12.4, t), 0.5 + 0.1 * Math.sin(t)] : [-1, -1]));
  if (Math.abs(t - 8) < 0.02) $("#yours-now").innerHTML = `<b>${Math.round(yours.result.error * 100)} cm off</b> on average, against the survey made that day.`;
  film.pause();
  film.currentTime = (t * 6) % 126;
  await new Promise((f) => film.addEventListener("seeked", f, { once: true }));
}
let pressed = 0;
async function frame() {
  if (part_.name === "yours") await clip();
  tick(1000 / 30);
  if (part_.visits) travel();
  const f = ((t * 24) | 0) % 256,
    lines = words.filter((w) => w.part === part_.name);
  const line = lines.filter((w) => w.at <= t + 0.001).pop();
  $("#cap").textContent = line ? line.text : "";
  if (part_.flat) {
    ink.film.show(bytes, f);
    sail();
    world.between(clock);
    ink.draw(part_.flat, read, 58, 16, f, (i, j) => world.level(i * M + j), performance.now());
  }
  part_.list?.forEach(([at], k) => ($("#code dl").children[k].style.opacity = t >= at ? 1 : 0));
  if (part_.maps) {
    $("#extra").style.opacity = part_.surface ? smooth(part_.surface + 1, part_.surface + 2, t) : 1;
    const now = part_.visits?.findLast(([at]) => t >= at);
    if (now) $("#extra").style.opacity = smooth(now[0] + now[2] + 0.3, now[0] + now[2] + 0.9, t);
    reel.show(here.read.video, f);
    small.drawImage(reel.el, 0, 0);
  }
  for (const [at, q] of part_.press || []) if (t >= at && t < at + 1 / 30) store.querySelector(q).click();
  if (part_.coasts) {
    const n = part_.coasts.findLastIndex(([at]) => t >= at),
      [from, id, last] = part_.coasts[n],
      to = part_.coasts[n + 1]?.[0] ?? 18;
    if (sandYears.coast.id !== id) sandYears.choose(id);
    sandYears.set(last * smooth(from + 0.8, to - 1, t));
  }
  if (part_.name === "duck") {
    [6.4, 7.6, 8.8, 10].forEach((at, k) => t >= at && t < at + 1 / 30 && reading.again(k));
    reading.set(Math.round(15 + 70 * (0.5 - 0.5 * Math.cos(t * 0.35))));
  }
  if (part_.view) {
    sail();
    const [p, l, g] = VIEWS[part_.view],
      q = t + (part_.late || 0) + (part_.visits ? 9 : 0),
      swing = g ? Math.sin(q * 0.12) * 60 : t * 1.2;
    world.camera.position.set(p.x + swing, p.y, p.z - (g ? 0 : t * 0.6));
    V1.copy(l);
    const sink = sunk();
    if (sink < 1) {
      world.camera.position.lerpVectors(V0.copy(VIEWS.shore[0]).setX(8 + t), world.camera.position.clone(), sink);
      V1.lerpVectors(VIEWS.shore[1], l, sink);
      world.showGuess(sink > 0.5);
    } else world.showGuess(part_.view === "glass");
    world.camera.lookAt(V1);
    world.camera.updateMatrixWorld();
    world.glass = g * smooth(0.02, 0.98, sink);
    if (part_.name === "guard") world.u.uMark.value = smooth(1.6, 3.2, t);
    world.u.uNow.value = t;
    world.draw(clock, 1 / 30);
  }
  t += 1 / 30;
}
/** Moves on without drawing, to start in the middle. */
const skip = async (n) => {
  if (part_.view) {
    world.shown = 1;
    for (let k = 0; k < Math.min(n, 60); k++) world.moveCurrent(1 / 30);
    for (let k = 0; k < n; k++, t += 1 / 30) {
      if (part_.visits) travel();
      world.move(1 / 30);
      sail();
    }
    world.shown = sunk() > 0.5 ? 1 : 0;
  } else if (part_.show) for (let k = 0; k < n; k++) await frame();
  else t += n / 30;
};
const off = (g, real = read.real) => {
  let sum = 0,
    count = 0;
  for (let n = 16 * COLS; n < (ROWS - 1) * COLS; n++)
    if (real[n] >= 0.3 && g[n] === g[n]) {
      sum += Math.abs(g[n] - real[n]);
      count++;
    }
  return Math.round((100 * sum) / count);
};
await document.fonts.load("700 40px Bricolage");
await document.fonts.ready;
window.video = { open, frame, skip, where: () => surf.you && [SHORE - surf.you.x, surf.you.t], rips: () => [read.um, read.depth], facts: { formula: off(formula), blended: off(textbookMap(blend(feat))), net: off(read.depth) } };
