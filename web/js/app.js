// Ties it together: the worker's sea and readings, the stage, and the steps beside it.
import { World } from "./world.js";
import { N, M, WIDTH, makeBeach, makeSea, clamp, smooth } from "./beach.js";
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
let speed = 1;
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
  setSpeed(1);
  const mine = error(r.depth, read.real);
  say(`Lull’s depth is off by ${cm(mine)} on average.`);
  $("#formula-error").textContent = cm(error(formula, read.real));
  $("#formula-again").textContent = $("#formula-error").textContent;
  $("#blend-again").textContent = $("#blend-error").textContent = cm(error(blended, read.real));
  $("#net-error").textContent = cm(mine);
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
$("#ink").addEventListener("click", over);

$("#gap").onchange = (e) => {
  beach.channels[0].y = +e.target.value;
  bed = makeBeach(beach);
  world.setBed(bed);
  world.setGuess(null);
  waiting = true;
  read = null;
  chart($("#m-true"), coarse(bed).subarray(EDGE * COLS), null, SHOWN, COLS);
  for (const q of ["#net-error", "#formula-error", "#formula-again", "#blend-error", "#blend-again"]) $(q).textContent = "–";
  $("#wait").hidden = false;
  stage.classList.add("waiting");
  say("The sand has moved. Letting the waves settle, sped up.");
  worker.postMessage({ beach });
  setSpeed(10);
};

// ---- which step is being read ----
const steps = [...document.querySelectorAll("[data-step]")];
let step = "top",
  seen = true;
function where() {
  const tall = innerWidth > 900,
    mid = tall ? innerHeight * 0.55 : innerHeight * 0.72;
  let now = "top";
  for (const e of steps) if (e.getBoundingClientRect().top < mid) now = e.dataset.step;
  seen = $("#walk").getBoundingClientRect().bottom > (tall ? 0 : stage.clientHeight * 0.5);
  if (seen && !waiting) setSpeed(document.hidden ? 0 : 1);
  if (!seen && !waiting) setSpeed(0);
  if (now === step) return;
  step = now;
  stage.dataset.step = step;
  stage.classList.toggle("flat", step in scenes);
  for (const a of document.querySelectorAll("#rail a"))
    a.toggleAttribute("aria-current", a.hash.replace("-step", "") === `#${step}`);
}
addEventListener("scroll", where, { passive: true });
document.addEventListener("visibilitychange", where);

// ---- camera ----
const V = (...a) => new THREE.Vector3(...a);
const GLASS = [V(-222, 262, 236), V(-6, -78, -112), 1],
  SHORE_VIEW = [V(8, 62, 92), V(4, 0, -52), 0],
  shots = { top: GLASS, answer: GLASS, sea: SHORE_VIEW };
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
  if (read && f !== shown && step !== "sea") {
    ink.film.show(read.video, (shown = f));
    small.drawImage(ink.film.el, 0, 0);
  }
  aim(dt, now / 1000);
  world.showGuess(step !== "sea");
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
