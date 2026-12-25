// Ties it together: the worker's sea and readings, the stage, and the steps beside it.
import { World } from "./world.js";
import { N, M, DX, WIDTH, SHORE, makeBeach, makeSea, clamp, smooth } from "./beach.js";
import { ROWS, COLS, SEG, textbookMap, textbook, blend, period } from "./read.js";
import { Ink, scenes, chart, best, EDGE, SHOWN } from "./draw.js";
import { PLACES } from "./places.js";
import * as THREE from "../vendor/three.js";

const $ = (q) => document.querySelector(q),
  still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const stage = $("#stage"),
  world = new World($("#sea"), makeSea()),
  ink = new Ink($("#ink")),
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const beach = { channels: [{ y: 235, wide: 32, deep: 1.6, skew: 0.12 }] };
let bed = makeBeach(beach);
world.setBed(bed);
let place = "practice",
  visit = 0,
  xray = 0, // how long the water stays see-through while the sand changes, in seconds
  landed = true, // whether the sea of the beach we moved to has arrived
  leaving = false, // until its sand is here too
  early = null; // a reading that came before the sand

// ---- what comes back from the worker ----
const queue = [];
let clock = 0,
  latest = null,
  read = null,
  waiting = true; // for the first reading, or one of new sand
let speed = 1,
  ride = null; // the swim at the top of the page, while it lasts
const setSpeed = (s) => {
  if (s !== speed) worker.postMessage({ speed: (speed = s) });
};
worker.onmessage = ({ data: m }) => {
  if ((m.frame || m.read) && (m.frame || m.read).visit !== visit) return; // about a beach we have left
  if (m.frame) {
    landed = true;
    queue.push(m.frame);
    latest = m.frame;
  }
  if (m.seconds && waiting) say(`Filming the new sand. ${Math.floor(m.seconds)} of 128 seconds, sped up.`);
  if (m.read) leaving ? (early = m.read) : arrive(m.read);
  if (m.error) {
    console.error(m.error);
    say("The network didn’t load. Reload the page to try again.");
  }
};
const say = (text) => document.querySelectorAll("[data-score]").forEach((e) => (e.textContent = text));
const coarse = (a) => {
  const out = new Float32Array(ROWS * COLS);
  for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) out[i * COLS + j] = a[i * 2 * M + j * 4];
  return out;
};
/** Average distance from the real depth, where the water is deeper than 30 cm. */
function error(guess, real) {
  let sum = 0,
    count = 0;
  for (let n = 16 * COLS; n < (ROWS - 1) * COLS; n++) {
    if (real[n] < 0.3 || guess[n] !== guess[n]) continue;
    sum += Math.abs(guess[n] - real[n]);
    count++;
  }
  return sum / count;
}
const cm = (v) => `${Math.round(v * 100)} cm`;
let count = 0;
function arrive(r) {
  const formula = textbookMap(r.feat),
    blended = textbookMap(blend(r.feat));
  read = {
    ...r,
    id: ++count,
    real: coarse(bed),
    fine: bed,
    period: PLACES[place].sea?.period ?? 10,
    flow: coarse(latest.um),
    textbook: document.createElement("canvas"),
  };
  chart(read.textbook, formula.subarray(EDGE * COLS), null, SHOWN, COLS);
  chart($("#m-net"), r.depth.subarray(EDGE * COLS), r.um.subarray(EDGE * COLS), SHOWN, COLS);
  chart($("#m-true"), read.real.subarray(EDGE * COLS), read.flow.subarray(EDGE * COLS), SHOWN, COLS);
  world.setGuess(r);
  waiting = false;
  $("#wait").hidden = true;
  stage.classList.remove("waiting");
  tempo();
  const mine = error(r.depth, read.real);
  plan();
  say("");
  $("#formula-error").textContent = cm(error(formula, read.real));
  $("#formula-again").textContent = $("#formula-error").textContent;
  $("#blend-again").textContent = $("#blend-error").textContent = cm(error(blended, read.real));
  $("#net-error").textContent = $("[data-mine]").textContent = cm(mine);
  $("#ms").textContent = Math.round(r.ms);
  compare();
  setTimeout(() => read && scenes.network.prepare(read), 300);
}
// ---- the lifeguard's view: where Lull reads the strongest current out to sea ----
let ripAt = null;
/** The strongest outflow in a map of the current, averaged over 25 by 30 m, in water deeper than half a meter. */
function strongest(um, depth) {
  const wrap = (j) => ((j % COLS) + COLS) % COLS;
  let rip = { v: 0 };
  for (let j = 0; j < COLS; j++)
    for (let i = 54; i < ROWS - 3; i++) {
      if (depth[i * COLS + j] < 0.5) continue;
      let v = 0;
      for (let a = -2; a <= 2; a++) for (let b = -1; b <= 1; b++) v -= um[(i + a) * COLS + wrap(j + b)] / 15;
      if (v > rip.v) rip = { v, i, j };
    }
  return rip;
}
/** Works out from the reading alone what to say, and where the red flags go. */
function plan() {
  const rip = strongest(read.um, read.depth),
    there = strongest(read.flow, read.real),
    side = rip.j * 10 - WIDTH / 2,
    seen = rip.v >= 0.15;
  world.plant(seen ? [rip.j * 10 - 16, rip.j * 10 + 16] : null);
  ripAt = seen ? new THREE.Vector3(side, 2, rip.i * 5 - SHORE) : null;
  $("#tag-rip").textContent = "Rip";
  $("#guard-now").innerHTML = seen
    ? `In this two-minute film the strongest is ${Math.abs(side) < 15 ? "straight ahead" : `${Math.round(Math.abs(side) / 10) * 10} m to the ${side < 0 ? "left" : "right"}`}, and Lull reads it at <b>${rip.v.toFixed(1)} m a second</b>. In the simulation itself, the strongest outflow is ${there.v.toFixed(1)}.`
    : `In this two-minute film Lull reads no rip. In the simulation itself, the strongest outflow is ${there.v.toFixed(1)} m a second.`;
}
/** Keeps the label over the rip. */
function label() {
  const e = $("#tag-rip"),
    on = step === "guard" && world.u.uMark.value > 0.6 && !!ripAt;
  e.hidden = !on;
  if (!on) return;
  const q = ripAt.clone().project(world.camera),
    half = e.offsetWidth / 2 + 8;
  e.style.transform = `translate(-50%, -100%) translate(${clamp(((q.x + 1) / 2) * W, half, W - half).toFixed(1)}px, ${(((1 - q.y) / 2) * H).toFixed(1)}px)`;
}
const fastest = () => latest.um.reduce((m, u) => Math.min(m, u), 0);
function forget() {
  read = null;
  world.setGuess(null);
  waiting = true;
  stage.classList.add("waiting");
  ripAt = null;
  $("#guard-now").textContent = "Lull is reading this beach now.";
  for (const q of ["#net-error", "#formula-error", "#formula-again", "#blend-error", "#blend-again", "[data-mine]"]) $(q).textContent = "–";
}

// ---- moving to another beach ----
const load = async (f) => {
  const r = await fetch(f);
  if (!r.ok) throw new Error(f);
  return r.arrayBuffer();
};
/** The water clears, the sand reshapes itself, and the new sea comes in over it. */
async function go(id) {
  if (id === place) return;
  place = id;
  const p = PLACES[id],
    mine = ++visit;
  mark();
  out();
  forget();
  say("");
  xray = still ? 0.1 : 2.3;
  landed = false;
  leaving = $("#gap").disabled = true;
  early = null;
  beach.channels[0].y = $("#gap").value = 235;
  let sand;
  try {
    sand = id === "practice" ? makeBeach(beach) : Float32Array.from(new Int16Array(await load(`data/${id}/bed.bin`)), (v) => v / 1000);
    await Promise.all(["start.bin", "start.json", "clip.bin"].map((f) => load(`data/${id === "practice" ? "" : id + "/"}${f}`)));
  } catch {
    if (mine !== visit) return;
    place = "";
    await go("practice");
    return tell(`${p.name} didn’t load. Check the connection and pick it again.`);
  }
  if (mine !== visit) return;
  worker.postMessage({ place: id, sea: p.sea, visit });
  if (mine !== visit) return;
  await new Promise((f) => setTimeout(f, still || world.glass > 0.9 ? 0 : 500));
  if (mine !== visit) return;
  bed = sand;
  queue.length = 0;
  clock = 0;
  world.setWaves(makeSea(p.sea));
  still ? world.setBed(bed) : world.morph(bed);
  chart($("#m-true"), coarse(bed).subarray(EDGE * COLS), null, SHOWN, COLS);
  tell(p.hello);
  leaving = $("#gap").disabled = false;
  if (early) arrive(early);
}
/** Shows which beach this is, everywhere that says so. */
function mark() {
  const p = PLACES[place];
  document.querySelectorAll("[data-place]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.place === place));
  document.querySelectorAll("[data-where]").forEach((e) => (e.textContent = p.name));
  $("#where").innerHTML = `<b>${p.name}</b> ${p.when}`;
  $("#about").textContent = p.about;
  $("#cause").textContent = p.cause;
  [$("#calm").textContent, $("#white").textContent] = p.spots;
  document.body.classList.toggle("real", place !== "practice");
}
for (const box of document.querySelectorAll(".places"))
  for (const [id, p] of Object.entries(PLACES)) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.place = id;
    b.innerHTML = `<img src="data/${id}.webp" alt="" width="80" height="82"><span><b>${p.name}</b>${p.short}</span>`;
    b.onclick = () => go(id);
    b.onpointerenter = () => id === "practice" || fetch(`data/${id}/start.bin`, { priority: "low" });
    box.append(b);
  }

// ---- the picked pixel ----
let pi = 58,
  pj = 16;
/** Puts the numbers for the picked pixel into the text. */
function compare() {
  if (!read) return;
  const n = pi * COLS + pj,
    b = best(read.feat, n),
    t = textbook(read.feat, b, n),
    real = (read.real[n] + read.real[n + COLS]) / 2;
  $("#timing").innerHTML =
    t.delay > 0 && t.depth > 0
      ? `At this pixel, waves ${period(b).toFixed(0)} seconds apart take <b>${t.delay.toFixed(1)} s</b> to cross 5 m. That’s ${t.speed.toFixed(1)} m a second, so the water should be about <b>${t.depth.toFixed(1)} m</b> deep. It’s really ${Math.max(0, real).toFixed(1)} m.`
      : `At this pixel the formula has no answer, because the waves don’t move the way it expects. The water is really ${Math.max(0, real).toFixed(1)} m deep.`;
}
const over = (e) => {
  const b = stage.getBoundingClientRect(),
    p = (scenes[step]?.pixels || scenes[step]?.column) && ink.pixel(e.clientX - b.left, e.clientY - b.top);
  $("#ink").style.cursor = p ? "crosshair" : "";
  if (!p) return;
  [pi, pj] = p;
  compare();
};
$("#ink").addEventListener("pointermove", (e) => e.pointerType === "mouse" && over(e));
$("#ink").addEventListener("pointerdown", (e) => e.pointerType !== "touch" && over(e));
$("#ink").addEventListener("click", over);

// ---- moving the gap: the sand follows the slider, and the water is asked to catch up on release ----
let moving = 0;
$("#gap").oninput = (e) => {
  beach.channels[0].y = +e.target.value;
  owing = true;
  moving ||= requestAnimationFrame(() => {
    moving = 0;
    bed = makeBeach(beach);
    world.setBed(bed);
    chart($("#m-true"), coarse(bed).subarray(EDGE * COLS), null, SHOWN, COLS);
    if (!read) return;
    forget();
    out();
  });
};
let owing = false; // whether the water has yet to hear that the sand moved
const settle = () => {
  if (!owing) return;
  owing = false;
  $("#wait").hidden = false;
  say("The sand has moved. Letting the waves settle, sped up.");
  worker.postMessage({ beach });
  tempo();
};
for (const e of ["change", "pointerup", "blur"]) $("#gap").addEventListener(e, () => requestAnimationFrame(settle));

// ---- the swim ----
const tell = (text) => ($("#say").textContent = text);
let swims = 0;
/** Puts you in the water straight away; the simulation hears about it afterwards. */
function drop(x, y, high = 0) {
  if (!landed || leaving) return tell("The new sea is still coming in. Try again in a moment.");
  ride = { id: ++swims, from: SHORE - x, out: SHORE - x };
  world.drop({ x, y, high });
  worker.postMessage({ drop: [x, y, ride.id] });
  tell("You’re floating. Don’t swim, just watch.");
  tempo();
}
function out() {
  ride = null;
  world.drop(null);
  worker.postMessage({ drop: null });
}
const other = () => PLACES[place].spots[0].replace(/^./, (c) => c.toLowerCase());
function drift({ x, y, t }) {
  world.float({ x, y });
  const now = SHORE - x,
    moved = now - ride.from,
    m = Math.max(0, Math.round(now));
  if (m !== ride.out) tell(`You’re floating, ${(ride.out = m)} m from the beach.`);
  if (moved < 60 && t < 100 && now > 8) return;
  const trip = `You started ${Math.round(ride.from)} m out. ${Math.round(t)} seconds later you’re ${m} m out`;
  tell(
    moved > 25
      ? `${trip}, and you didn’t swim a stroke.`
      : moved < -8
        ? `${trip}. The breaking waves pushed you in, though surf that rough isn’t safe either. Now try ${other()}.`
        : `${trip}. Not much happened here. Try ${other()}.`,
  );
  if (moved > 25) {
    $("#next").textContent = "See what’s under you";
    $("#next").className = "go";
    for (const b of document.querySelectorAll("#spots .go")) b.classList.add("plain");
  }
  ride = null;
  tempo();
}
function tap(e) {
  if (step !== "swim") return;
  const b = $("#sea").getBoundingClientRect(),
    p = world.pick(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
  if (!p) return;
  const from = SHORE - p.x;
  if (bed[clamp(Math.round(p.x / DX), 0, N - 1) * M + ((Math.round(p.y / DX) % M) + M) % M] < 0.2) tell("That’s the beach. Tap the water.");
  else if (from > 330) tell("The simulated sea ends out there. Tap closer in.");
  else drop(p.x, p.y, p.high);
}
// a mouse acts as it goes down; a finger may be starting to scroll, so that waits for the tap
let finger = null;
$("#sea").addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch") finger = e;
  else if (e.button === 0) tap(e);
});
$("#sea").addEventListener("pointerup", (e) => {
  if (finger && Math.hypot(e.clientX - finger.clientX, e.clientY - finger.clientY) < 12) tap(e);
  finger = null;
});
$("#calm").onclick = () => (place === "practice" ? drop(SHORE - 52, beach.channels[0].y - 13) : drop(...PLACES[place].calm));
$("#white").onclick = () =>
  place === "practice" ? drop(SHORE - 75, (beach.channels[0].y + WIDTH - 85) % WIDTH) : drop(...PLACES[place].white);

// ---- which step is being read ----
const steps = [...document.querySelectorAll("[data-step]")];
let step = "swim",
  seen = true,
  dive = 0, // seconds left of the flight from the beach to straight above it, where the film is taken from
  rise = false; // and back down
function where() {
  const tall = innerWidth > 900,
    mid = tall ? innerHeight * 0.55 : innerHeight * 0.72;
  let now = "swim";
  for (const e of steps) if (e.getBoundingClientRect().top < mid) now = e.dataset.step;
  seen = $("#walk").getBoundingClientRect().bottom > (tall ? 0 : stage.clientHeight * 0.5);
  if (now === step) return tempo();
  const was = step in scenes;
  step = now;
  stage.dataset.step = step;
  if (step === "film" && !was && !still && read) dive = 1.15;
  else if (!(step in scenes)) dive = 0;
  if (was && !(step in scenes) && !still) rise = true;
  stage.classList.toggle("flat", step in scenes && !dive);
  const here = step === "stripes" ? "timing" : step;
  for (const a of document.querySelectorAll("#rail a"))
    a.hash.replace("-step", "") === `#${here}` ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
  if (step !== "guard") $("#tag-rip").hidden = true;
  tempo();
}
/** How fast the simulation runs: quicker while someone waits for it, and not at all when nobody can see it. */
function tempo() {
  setSpeed(!seen || document.hidden ? 0 : waiting && !read && count ? 10 : ride && step === "swim" ? 8 : 1);
}
addEventListener("scroll", where, { passive: true });
document.addEventListener("visibilitychange", where);

// ---- camera ----
const V = (...a) => new THREE.Vector3(...a);
const GLASS = [V(-222, 262, 236), V(-6, -78, -112), 1],
  SHORE_VIEW = [V(8, 62, 92), V(4, 0, -52), 0],
  TOWER = [V(0, 100, 146), V(0, 0, -62), 0],
  shots = { swim: SHORE_VIEW, lull: GLASS, answer: GLASS, sea: SHORE_VIEW, guard: TOWER };
/** Straight down from high enough that the sea lines up with the film as the drawing shows it. */
function above() {
  const { x, y, w, h } = scenes.film.layout(W, H).film,
    scale = h / 410, // CSS pixels to a metre
    X = (W / 2 - x - w / 2) / scale,
    Z = EDGE * 5 + 205 - SHORE + (H / 2 - y - h / 2) / scale;
  return [V(X, H / scale / 2 / Math.tan((21 * Math.PI) / 180), Z + 0.5), V(X, 0, Z), 0];
}
const eye = V(70, 210, 330),
  look = V(0, 0, -120);
let glass = 0,
  arriving = still ? 0 : 2.6; // the first seconds, when the camera comes down to the beach
function aim(dt, t) {
  const over = step in scenes,
    [p, l, g] = over ? above() : shots[step] || GLASS,
    P = p.clone(),
    L = l.clone(),
    cut = still && !over,
    k = cut ? 1 : 1 - Math.exp(-dt * (over ? 3.6 : arriving > 0 ? 1.9 : 2.4));
  arriving -= dt;
  if (step === "guard" && ripAt && world.camera.aspect < 0.9) L.x += ripAt.x * 0.6; // turn toward the rip where the view is narrow
  if (!over) {
    P.sub(l).multiplyScalar(Math.max(1, 0.92 / world.camera.aspect)).add(l); // step back on narrow stages
    if (!still) P.x += Math.sin(t * 0.13) * (g ? 16 : 5);
  }
  if (rise) {
    const [a, b] = above();
    eye.copy(a);
    look.copy(b);
    rise = false;
  }
  eye.lerp(P, k);
  look.lerp(L, k);
  const clear = xray > 0 || !landed ? 1 : g;
  xray -= dt;
  glass += (clear - glass) * (cut ? 1 : 1 - Math.exp(-dt * (clear !== g ? 5 : 3)));
  world.camera.position.copy(eye);
  world.camera.lookAt(look);
  world.camera.updateMatrixWorld();
  world.glass = smooth(0.02, 0.98, glass);
}

// ---- loop ----
let W = 0,
  H = 0,
  ratio = 0,
  pace = 0.016,
  settled = 0;
function size() {
  W = stage.clientWidth;
  H = stage.clientHeight;
  // no more pixels than any laptop can fill sixty times a second
  ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(1.6e6 / (W * H)));
  world.resize(W, H, ratio);
  world.netStrength = clamp(W / 700, 0.4, 1);
  ink.size(W, H, Math.min(devicePixelRatio || 1, 2));
  where();
}
new ResizeObserver(size).observe(stage);
size();

/** Plays the simulation's frames a little behind the newest one, so uneven arrivals don't show. */
function play(dt) {
  if (!queue.length) return;
  if (!clock) clock = queue[0].time;
  const newest = queue[queue.length - 1].time,
    late = newest - 0.12 * speed - 0.18 - clock;
  if (Math.abs(late) > speed + 1) clock += late;
  else if (speed) clock += dt * speed * (1 + clamp(late / speed, -0.5, 0.5));
  clock = Math.min(clock, newest);
  while (queue.length && (!world.times || world.times[1] < clock)) {
    const f = queue.shift();
    if (!world.change || xray < 0.9) world.push(f.eta, f.foam, f.time);
    if (ride && f.you?.id === ride.id) drift(f.you);
  }
  world.between(clock);
}
const small = $("#m-film").getContext("2d");
/** How high the water is right now over one square of the simulation. */
const tide = (i, j) => world.level(i * M + j);
let prev = performance.now(),
  flown = 0, // when the 3D view was last needed
  shown = -1;
function frame(now) {
  requestAnimationFrame(frame);
  const real = (now - prev) / 1000,
    dt = Math.min(0.1, real);
  prev = now;
  if (!seen) return;
  play(dt);
  const f = ((now / 1000) * 24) % SEG | 0; // the film, twelve times faster than life
  if (dive > 0 && (dive -= Math.min(0.5, real)) <= 0) {
    dive = 0;
    stage.classList.add("flat");
  }
  if (step in scenes && read) {
    ink.film.show(read.video, still ? 0 : f);
    ink.draw(step, read, pi, pj, still ? 0 : f, tide, still ? 0 : now);
  }
  if (step in scenes && !dive && now - flown > 500) return;
  if (dive || !(step in scenes)) flown = now;
  pace += (dt - pace) * 0.08;
  if (++settled > 40 && pace > 0.024 && ratio > 0.5) {
    ratio *= 0.8; // frames still come slowly, so draw fewer pixels
    settled = 0;
    world.resize(W, H, ratio);
  }
  const open = step === "lull" || step === "answer";
  if (read && f !== shown && open) {
    ink.film.show(read.video, (shown = f));
    small.drawImage(ink.film.el, 0, 0);
  }
  aim(dt, now / 1000);
  world.showGuess(open);
  const painted = step === "guard" && read && landed ? 1 : 0;
  world.u.uMark.value += (painted - world.u.uMark.value) * (still ? 1 : 1 - Math.exp(-dt * 3));
  label();
  if (world.times) world.draw(clock, dt);
}
mark();
requestAnimationFrame(frame);
document.fonts.ready.then(() => (ink.key = ""));
setInterval(() => {
  if (!latest || !seen) return;
  $("#ripspeed").textContent = `${(-fastest()).toFixed(1)} m a second`;
}, 2000);
$("#gap").max = WIDTH - 70;
window.lull = { world, ink, go, get read() { return read; } }; // for tests and filming
// ---- the parts further down load when someone gets near them ----
for (const [id, file] of [["learn", "learn"], ["real", "wall"], ["moves", "years"], ["proof", "results"], ["yours", "yours"]])
  new IntersectionObserver(([e], o) => e.isIntersecting && (o.disconnect(), import(`./${file}.js`).catch(() => $(`#${id} h2`).insertAdjacentHTML("afterend", "<p><b>This part didn’t load.</b> Reload the page to try again.</p>"))), { rootMargin: "1200px" }).observe($(`#${id}`));
// ---- every measured number on the page comes from one file ----
const numbers = await (await fetch("data/numbers.json")).json();
const AS = {
  cm,
  pc: (v) => `${Math.round(v * 100)}%`,
  m: (v) => `${Math.round(v)} m`,
  cms: (v) => Math.round(v * 100),
  one: (v) => v.toFixed(1),
  plain: (v) => v.toLocaleString("en-US"),
};
for (const e of document.querySelectorAll("[data-n]"))
  e.textContent = AS[e.dataset.as || "plain"](e.dataset.n.split(".").reduce((o, k) => o[k], numbers));
$("#between").textContent = numbers.sim.clips - numbers.sim.rips - numbers.sim.calms;
