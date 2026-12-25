// Ties it together: the worker's sea and readings, the stage, and the steps beside it.
import { World } from "./world.js";
import { N, M, DX, WIDTH, SHORE, makeBeach, makeSea, clamp, smooth } from "./beach.js";
import { ROWS, COLS, SEG, textbookMap, textbook, blend, period } from "./read.js";
import { Ink, scenes, chart, best, EDGE, SHOWN } from "./draw.js";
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
  if (m.frame) {
    queue.push(m.frame);
    latest = m.frame;
  }
  if (m.seconds && waiting) say(`Filming the new sand. ${Math.floor(m.seconds)} of 128 seconds, sped up.`);
  if (m.read) arrive(m.read);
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
  say("");
  $("#formula-error").textContent = cm(error(formula, read.real));
  $("#formula-again").textContent = $("#formula-error").textContent;
  $("#blend-again").textContent = $("#blend-error").textContent = cm(error(blended, read.real));
  $("#net-error").textContent = $("[data-mine]").textContent = cm(mine);
  $("#ms").textContent = Math.round(r.ms);
  compare();
  setTimeout(() => scenes.network.prepare(read), 300);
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
    p = scenes[step]?.pixels && ink.pixel(e.clientX - b.left, e.clientY - b.top);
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
  moving ||= requestAnimationFrame(() => {
    moving = 0;
    bed = makeBeach(beach);
    world.setBed(bed);
    chart($("#m-true"), coarse(bed).subarray(EDGE * COLS), null, SHOWN, COLS);
    if (!read) return;
    read = null;
    world.setGuess(null);
    out();
    waiting = true;
    stage.classList.add("waiting");
    for (const q of ["#net-error", "#formula-error", "#formula-again", "#blend-error", "#blend-again", "[data-mine]"]) $(q).textContent = "–";
  });
};
$("#gap").onchange = (e) => {
  e.target.oninput(e);
  $("#wait").hidden = false;
  say("The sand has moved. Letting the waves settle, sped up.");
  worker.postMessage({ beach });
  setSpeed(10);
};

// ---- the swim ----
const tell = (text) => ($("#say").textContent = text);
let swims = 0;
/** Puts you in the water straight away; the simulation hears about it afterwards. */
function drop(x, y, high = 0) {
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
        ? `${trip}. The breaking waves pushed you in. Now try the calm strip.`
        : `${trip}. Not much happened here. Try the calm strip.`,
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
$("#calm").onclick = () => drop(SHORE - 52, beach.channels[0].y - 13);
$("#white").onclick = () => drop(SHORE - 75, (beach.channels[0].y + WIDTH - 85) % WIDTH);

// ---- which step is being read ----
const steps = [...document.querySelectorAll("[data-step]")];
let step = "swim",
  seen = true;
function where() {
  const tall = innerWidth > 900,
    mid = tall ? innerHeight * 0.55 : innerHeight * 0.72;
  let now = "swim";
  for (const e of steps) if (e.getBoundingClientRect().top < mid) now = e.dataset.step;
  seen = $("#walk").getBoundingClientRect().bottom > (tall ? 0 : stage.clientHeight * 0.5);
  if (now === step) return tempo();
  step = now;
  stage.dataset.step = step;
  stage.classList.toggle("flat", step in scenes);
  for (const a of document.querySelectorAll("#rail a"))
    a.toggleAttribute("aria-current", a.hash.replace("-step", "") === `#${step}`);
  tempo();
}
/** How fast the simulation runs: quicker while someone waits for it, and not at all when nobody can see it. */
function tempo() {
  setSpeed(waiting && read === null && count ? 10 : !seen || document.hidden ? 0 : ride && step === "swim" ? 8 : 1);
}
addEventListener("scroll", where, { passive: true });
document.addEventListener("visibilitychange", where);

// ---- camera ----
const V = (...a) => new THREE.Vector3(...a);
const GLASS = [V(-222, 262, 236), V(-6, -78, -112), 1],
  SHORE_VIEW = [V(8, 62, 92), V(4, 0, -52), 0],
  shots = { swim: SHORE_VIEW, lull: GLASS, answer: GLASS, sea: SHORE_VIEW };
const eye = V(),
  look = V();
let glass = 0,
  first = true;
function aim(dt, t) {
  const [p, l, g] = shots[step] || GLASS,
    P = p.clone(),
    k = first ? 1 : 1 - Math.exp(-dt * 2.4);
  P.sub(l).multiplyScalar(Math.max(1, 0.92 / world.camera.aspect)).add(l); // step back on narrow stages
  if (!still) P.x += Math.sin(t * 0.13) * (g ? 16 : 5);
  eye.lerp(P, k);
  look.lerp(l, k);
  glass += (g - glass) * (first ? 1 : 1 - Math.exp(-dt * 3));
  first = false;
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
    world.push(f.eta, f.foam, f.time);
    if (ride && f.you?.id === ride.id) drift(f.you);
  }
}
const small = $("#m-film").getContext("2d");
let prev = performance.now(),
  shown = -1;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  if (!seen) return;
  play(dt);
  const f = ((now / 1000) * 24) % SEG | 0; // the film, twelve times faster than life
  if (step in scenes) {
    if (!read) return;
    ink.film.show(read.video, still ? 0 : f);
    ink.draw(step, read, pi, pj, still ? 0 : f);
    return;
  }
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
  if (world.times) world.draw(clock, dt);
}
requestAnimationFrame(frame);
document.fonts.ready.then(() => (ink.key = ""));
setInterval(() => {
  if (!latest || !seen) return;
  let m = 0;
  for (const u of latest.um) m = Math.min(m, u);
  $("#ripspeed").textContent = `${(-m).toFixed(1)} m a second`;
}, 2000);
$("#gap").max = WIDTH - 70;
window.lull = { world, ink, get read() { return read; } }; // for tests and filming
import("./results.js");
