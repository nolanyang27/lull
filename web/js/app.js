import { World, place } from "./world.js";
import { N, M, DX, SHORE, WIDTH, makeBeach, makeSea, clamp, smooth } from "./beach.js";
import { crowd } from "./model.js";
import { ROWS, COLS } from "./read.js";
import * as THREE from "../vendor/three.js";

const $ = (q) => document.querySelector(q),
  canvas = $("#sea"),
  still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const world = new World(canvas, makeSea()),
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const HOME = { y: 235, wide: 32, deep: 1.6, skew: 0.12 };
const beach = { channels: [{ ...HOME }] };
let bed = makeBeach(beach);
world.setBed(bed);

// ---- frames from the simulation, played back smoothly ----
const queue = [];
let clock = 0,
  speed = 1,
  latest = null,
  run = null,
  scene = "hero";
const send = (m) => worker.postMessage(m);
const setSpeed = (s) => {
  if (s !== speed) send({ speed: (speed = s) });
};
worker.onmessage = ({ data: m }) => {
  if (m.frame) {
    queue.push(m.frame);
    latest = m.frame;
  }
  if (m.film) drawFilm(m.film, m.seconds);
  if (m.read) drawRead(m.read);
  if (m.error) console.error(m.error);
};

// ---- people in the water ----
const COLORS = { you: 0xffc93c, in: 0xff4a2e, along: 0xffc93c, drift: 0xffffff };
function drop(list, kind) {
  world.clearPeople();
  $("#tags").innerHTML = "";
  const people = list.map((p) => {
    const b = world.newPerson(COLORS[p.kind || p.plan], kind === "out"),
      tag = document.createElement("span");
    $("#tags").append(tag);
    return { ...p, body: b, tag, name: p.name };
  });
  run = { kind, people, over: false, id: Math.random() };
  send({ drop: list, id: run.id });
}
function clear() {
  world.clearPeople();
  $("#tags").innerHTML = "";
  run = null;
  send({ drop: [], id: 0 });
}
function buttons(...list) {
  const acts = $("#acts");
  acts.hidden = false;
  acts.innerHTML = "";
  for (const [label, cls, fn] of list) {
    const e = document.createElement("button");
    e.className = cls;
    e.textContent = label;
    e.onclick = fn;
    acts.append(e);
  }
}
const metres = (x) => Math.max(0, Math.round(x)),
  clockText = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

function chosen(x, y) {
  const y0 = ((y % WIDTH) + WIDTH) % WIDTH;
  x = clamp(x, SHORE - 180, SHORE - 12);
  drop([{ x, y: y0, plan: "drift", kind: "you", name: "You" }], "hero");
  run.start = SHORE - x;
  $("#stakes").hidden = true;
  $("#say").textContent = "You’re floating. Don’t swim, just watch.";
  $("#big").classList.add("live");
  $("#acts").hidden = true;
  setSpeed(6);
}
function judge(p) {
  const out = SHORE - p.x,
    start = run.start,
    moved = out - start,
    gap = beach.channels[0].y;
  const near = Math.abs(((p.y0 - gap + WIDTH * 1.5) % WIDTH) - WIDTH / 2) < 45;
  const trip = `You started ${metres(start)} m out. In ${clockText(p.t)}, the water took you to ${metres(out)} m`;
  let text = "";
  if (moved > 95 || (moved > 45 && p.t > 110))
    text = near
      ? `${trip}. You didn’t swim a stroke. You were in the calm strip.`
      : `${trip}, along the beach and out through the calm strip.`;
  else if (p.t > 110)
    text =
      moved < -8
        ? `${trip}. The waves were pushing you in. White water can knock you over, but it was heading for the beach.`
        : moved > 12
          ? `${trip}. You were drifting out, but slowly.`
          : `${trip}. You drifted about, but not out to sea.`;
  if (!text) return;
  run.over = true;
  setSpeed(1);
  $("#say").textContent = text;
  buttons(
    moved > 45
      ? ["Why? Look underneath", "main", () => $("#under").scrollIntoView()]
      : ["Now try the calm strip", "main", calm],
    ["Start over", "quiet", reset],
  );
}
const calm = () => chosen(SHORE - 52, 222),
  white = () => chosen(SHORE - 75, 150);
function reset() {
  $("#big").classList.remove("live");
  $("#big").textContent = "Where would you swim?";
  clear();
  $("#stakes").hidden = false;
  $("#say").textContent = "Tap the water. The current will do the rest.";
  buttons(["Drop me in the calm strip", "main", calm], ["Drop me in the white water", "quiet", white]);
  setSpeed(1);
}
let down = null;
canvas.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
canvas.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) return;
  if (scene !== "hero" && scene !== "spot") return;
  const p = world.pick((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  if (!p || p.x > SHORE - 6 || p.x < SHORE - 400) return;
  if (scene === "hero") chosen(p.x, p.y);
  else answer(p);
});

const EACH = 24;
$("#go").onclick = () => {
  drop(crowd(beach.channels[0].y, EACH), "out");
  if (innerWidth < 760) {
    const card = $("#out .card").getBoundingClientRect();
    scrollBy({ top: card.top - innerHeight * 0.44, behavior: "smooth" });
  }
  $("#go").disabled = true;
  setSpeed(10);
};
function race(people) {
  const t = Math.max(...people.map((p) => p.t)),
    count = {};
  for (const plan of ["in", "along", "drift"]) {
    const mine = people.filter((p) => p.plan === plan),
      back = mine.filter((p) => p.done),
      out =
        mine.filter((p) => !p.done).reduce((a, p) => a + SHORE - p.x, 0) /
        Math.max(1, mine.length - back.length);
    count[plan] = back.length;
    $(`#race [data-plan=${plan}] span`).textContent =
      `${back.length} of ${EACH} back` + (back.length < EACH ? `, rest ${metres(out)} m out` : "");
  }
  $("#go").textContent = `${clockText(t)} of 5:00`;
  if (t < 300) return;
  run.over = true;
  setSpeed(1);
  $("#go").disabled = false;
  $("#go").textContent = "Run it again";
  $("#out .lead").hidden = true; // makes room for the result
  $("#verdict").innerHTML =
    `<b>Float first. Then swim sideways if you can.</b> This time ${count.in} of the ${EACH} who fought the current got back in five minutes, against ${count.along} of the ${EACH} who went sideways. ${count.drift ? "" : "Nobody who floated got back by then. "}These are only points in a current, so they can’t show the reason to float: it saves your strength until help comes.`;
}

// ---- find the rip on beaches you haven't seen ----
const game = { round: 0, found: 0, state: "off", since: 0 };
function sail(channel, height) {
  beach.channels[0] = channel;
  bed = makeBeach(beach);
  world.setBed(bed);
  world.setGuess(null);
  const waves = { height };
  world.setWaves(makeSea(waves));
  send({ beach, sea: waves });
}
const home = () => sail({ ...HOME, y: +$("#gap").value }, +$("#hs").value);
function nextBeach() {
  if (game.round >= 3) game.round = game.found = 0;
  game.round++;
  clear();
  const old = beach.channels[0].y;
  const reach = innerWidth < innerHeight * 0.9 ? 34 : 62; // keep it on the screen
  let y = old;
  while (Math.abs(y - old) < reach * 0.56) y = 200 + (Math.random() * 2 - 1) * reach;
  sail(
    { y, wide: 26 + Math.random() * 9, deep: 1.6, skew: Math.random() * 0.3 - 0.15 },
    0.95 + Math.random() * 0.15,
  );
  game.state = "settling";
  game.since = latest ? latest.time : 0;
  $("#spotsay").textContent = `Beach ${game.round} of 3. Making new sand and letting the waves settle…`;
  $("#next").hidden = true;
  setSpeed(14);
}
function settle() {
  if (game.state !== "settling" || !latest || latest.time - game.since < 125) return;
  game.state = "asking";
  setSpeed(1);
  $("#spotsay").textContent = `Beach ${game.round} of 3. Where’s the rip? Tap it.`;
}
/** Where water leaves fastest between 40 and 130 m from the sand. */
function strongest() {
  let best = [0, 0];
  for (let i = Math.round((SHORE - 130) / DX); i < (SHORE - 40) / DX; i++)
    for (let j = 0; j < M; j++) if (latest.um[i * M + j] < best[0]) best = [latest.um[i * M + j], j * DX];
  return best;
}
function answer(p) {
  if (game.state !== "asking") return;
  game.state = "shown";
  const [peak, y] = strongest(),
    off = p.y - y;
  let here = 0; // the fastest outward current within 25 m of the tap, along the beach
  for (let i = Math.round((SHORE - 130) / DX); i < (SHORE - 40) / DX; i++)
    for (let j = -10; j <= 10; j++)
      here = Math.min(here, latest.um[i * M + ((((Math.round(p.y / DX) + j) % M) + M) % M)]);
  drop([{ x: p.x, y: p.y, plan: "drift", kind: "you", name: "Your pick" }], "spot");
  const close = Math.abs(off) < 36,
    right = close ? here < 0.6 * peak : here < 0.8 * peak;
  game.found += right;
  $("#spotsay").textContent =
    (right && !close
      ? `Yes, water leaves there too. The main rip is ${metres(Math.abs(off))} m to the ${off > 0 ? "left" : "right"}.`
      : right
        ? `Yes. This rip peaks at ${(-peak).toFixed(1)} m a second.`
        : `${Math.abs(off) < 55 ? "Close" : "Not there"}. The rip is ${metres(Math.abs(off))} m to the ${off > 0 ? "left" : "right"}.`) +
    (game.round === 3 ? ` You found ${game.found} of 3.` : "");
  $("#next").textContent = game.round === 3 ? "Play again" : "Next beach";
  $("#next").hidden = false;
}
$("#next").onclick = nextBeach;

// ---- small maps ----
const palette = (d) => {
  const t = clamp(d / 6);
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k),
    s = [232, 176, 112],
    m = [38, 104, 112],
    q = [6, 22, 32];
  return d < 0.05 ? [120, 88, 58] : t < 0.4 ? mix(s, m, smooth(0.05, 0.4, t)) : mix(m, q, smooth(0.4, 1, t));
};
function map(el, value, flow, alpha) {
  const c = el.getContext("2d"),
    w = el.width,
    h = el.height,
    img = c.createImageData(w, h),
    from = 14;
  for (let r = 0; r < h; r++)
    for (let k = 0; k < w; k++) {
      const i = from + (r / h) * (ROWS - from - 1),
        j = (k / w) * COLS,
        a = i | 0,
        b = j | 0,
        u = i - a,
        v = j - b,
        b2 = (b + 1) % COLS,
        S = (f) =>
          (f(a, b) * (1 - v) + f(a, b2) * v) * (1 - u) + (f(a + 1, b) * (1 - v) + f(a + 1, b2) * v) * u;
      const d = S(value),
        o = d > 0.3 ? smooth(0.1, 0.45, -S(flow)) : 0,
        line = d > 0.1 && Math.abs((((d % 1) + 1) % 1) - 0.5) > 0.47 ? 34 : 0,
        q = palette(d),
        al = alpha ? S(alpha) : 1,
        n = (r * w + k) * 4;
      img.data[n] = (q[0] + (255 - q[0]) * o * 0.9 + line) * al;
      img.data[n + 1] = (q[1] + (70 - q[1]) * o * 0.9 + line) * al;
      img.data[n + 2] = (q[2] + (44 - q[2]) * o * 0.9 + line) * al;
      img.data[n + 3] = 255;
    }
  c.putImageData(img, 0, 0);
}
function drawTrue() {
  if (latest)
    map(
      $("#m-true"),
      (i, j) => bed[i * 2 * M + j * 4],
      (i, j) => latest.um[i * 2 * M + j * 4],
    );
}
function drawFilm(f, seconds) {
  const c = $("#m-film").getContext("2d"),
    img = c.createImageData(COLS, ROWS - 14);
  for (let n = 0; n < COLS * (ROWS - 14); n++) {
    const v = clamp((f[n + 14 * COLS] - 0.2) * 1.7) * 255;
    img.data.set([v, v, v, 255], n * 4);
  }
  const el = $("#m-film");
  if (el.height !== ROWS - 14) el.height = ROWS - 14;
  c.putImageData(img, 0, 0);
  if (seconds < 128) $("#reading").textContent = `Watching the water. ${Math.floor(seconds)} of 128 seconds.`;
  if (Math.round(seconds) % 10 === 0) drawTrue();
}
let guess = null;
function drawRead(r) {
  guess = r;
  map(
    $("#m-net"),
    (i, j) => r.depth[i * COLS + j],
    (i, j) => r.um[i * COLS + j],
    (i, j) => 1.05 - 0.55 * clamp(r.spread[i * COLS + j] / (0.25 + 0.4 * r.depth[i * COLS + j])),
  );
  world.setGuess(r);
  drawTrue();
  let e = 0,
    n = 0,
    best = [0, 0],
    real = 0;
  const cols = new Float32Array(COLS); // the fastest outward current in each column
  for (let i = 16; i < ROWS; i++)
    for (let j = 0; j < COLS; j++) {
      const d = bed[i * 2 * M + j * 4];
      if (d < 0.3) continue;
      e += Math.abs(r.depth[i * COLS + j] - d);
      n++;
      if (r.um[i * COLS + j] < best[0]) best = [r.um[i * COLS + j], j * 10];
      const u = latest.um[i * 2 * M + j * 4];
      cols[j] = Math.min(cols[j], u);
      real = Math.min(real, u);
    }
  // two rips can be about as strong as each other, so either will do
  let off = Infinity;
  cols.forEach((u, j) => {
    if (u < 0.8 * real) off = Math.min(off, Math.abs(((best[1] - j * 10 + WIDTH * 1.5) % WIDTH) - WIDTH / 2));
  });
  $("#reading").textContent =
    `After ${r.seconds} seconds of waves, the seabed is off by ${Math.round((e / n) * 100)} cm on average` +
    (best[0] < -0.12
      ? `, and the strongest rip it sees is ${off <= 10 ? "within 10 m of a real one, along the beach" : `${off} m from a real one`}.`
      : ". It doesn’t see a rip.");
}
const change = () => {
  home();
  drawTrue();
  $("#reading").textContent = "New sand. Letting the waves settle…";
};
$("#gap").onchange = $("#hs").onchange = change;

// ---- camera ----
const V = (...a) => new THREE.Vector3(...a);
const shots = {
  // position, target, how much of glass mode; first wide, then tall screens
  hero: [
    [V(8, 68, 86), V(8, 0, -61), 0],
    [V(2, 118, 150), V(2, -20, -44), 0],
  ],
  spot: [
    [V(0, 66, 90), V(0, 0, -61), 0],
    [V(0, 142, 186), V(0, -40, -34), 0],
  ],
  under: [
    [V(-205, 170, 165), V(-62, -30, -92), 1],
    [V(-120, 250, 250), V(20, -70, -60), 1],
  ],
  out: [
    [V(-60, 150, 118), V(-18, -20, -104), 0.82],
    [V(35, 210, 190), V(35, -60, -80), 0.82],
  ],
  read: [
    [V(-250, 235, 150), V(-92, -40, -128), 1],
    [V(-60, 330, 260), V(0, -120, -80), 1],
  ],
};
const eye = V(),
  look = V();
let glass = 0,
  first = true;
function where() {
  const s = [...document.querySelectorAll("[data-scene]")],
    mid = innerHeight * 0.55;
  let name = "hero";
  for (const e of s) if (e.getBoundingClientRect().top < mid) name = e.dataset.scene;
  return name;
}
function enter(name) {
  const old = scene;
  scene = name;
  if (old === "hero" && name !== "hero" && run && run.kind === "hero") run.over = true;
  if (name === "read") {
    if (run) clear();
    send({ film: true });
    setSpeed(8);
    drawTrue();
  }
  if (old === "read") {
    send({ film: false });
    setSpeed(1);
  }
  if (old === "spot") {
    game.state = "off";
    clear();
    home();
    setSpeed(name === "read" ? 8 : 1);
  }
  if (name === "spot") {
    game.round = game.found = 0;
    nextBeach();
  }
  if (name === "hero" && old !== "hero") reset();
  world.showGuess(name === "read");
  $("#go").disabled = false;
  if (name !== "out") $("#go").textContent = "Drop them in";
}
function aim(dt, t) {
  const tall = innerWidth < innerHeight * 0.9,
    [p, l, g] = shots[scene][tall ? 1 : 0];
  const goal = scene === "spot" && game.state === "shown" ? 0.9 : g;
  let P = p.clone(),
    L = l.clone();
  const sway = still ? 0 : 1;
  P.x += Math.sin(t * 0.13) * 5 * sway * (1 + g * 2);
  P.y += Math.sin(t * 0.17) * 1.5 * sway;
  if (scene === "hero" && run && run.people[0].body.n) {
    const q = run.people[0].body.pos,
      far = clamp(-q.z / 160);
    L.lerp(V(q.x, 0, q.z), 0.55);
    P.lerp(V(q.x * 0.6, 40 + far * 22, 62 - far * 50), 0.8);
  }
  const k = first ? 1 : 1 - Math.exp(-dt * 1.7);
  eye.lerp(P, k);
  look.lerp(L, k);
  glass += (goal - glass) * (first ? 1 : 1 - Math.exp(-dt * 2.2));
  first = false;
  world.camera.position.copy(eye);
  world.camera.lookAt(look);
  world.camera.updateMatrixWorld();
  world.glass = smooth(0.02, 0.98, glass);
  document.body.style.setProperty("--glass", world.glass.toFixed(3));
}

// ---- loop ----
const budget = () => Math.min(devicePixelRatio || 1, 2, Math.sqrt(2.4e6 / (innerWidth * innerHeight)));
let ratio = budget(), // canvas pixels per CSS pixel, kept to what any laptop can fill
  pace = 0.016,
  settled = 0,
  W = 0,
  H = 0;
function size() {
  W = innerWidth;
  H = innerHeight;
  world.resize(W, H, ratio);
}
addEventListener("resize", size);
size();
let prev = performance.now(),
  smoothed = [];
function loop(now) {
  const dt = Math.min(0.1, (now - prev) / 1000);
  prev = now;
  pace += (dt - pace) * 0.08; // if frames still come slowly, draw fewer pixels
  if (++settled > 40 && pace > 0.024 && ratio > 0.55) {
    ratio *= 0.8;
    settled = 0;
    size();
  }
  const s = where();
  document.body.classList.toggle("reading", $("#page").getBoundingClientRect().top < 70);
  if (s !== scene) enter(s);
  if (queue.length) {
    if (!clock) clock = queue[0].time;
    // stay a little behind the newest frame, and drift back there gently instead of jumping
    const newest = queue[queue.length - 1].time,
      late = newest - 0.12 * speed - 0.15 - clock;
    if (Math.abs(late) > speed + 1) clock += late;
    else clock += dt * speed * (1 + clamp(late / speed, -0.5, 0.5));
    clock = Math.min(clock, newest);
    while (queue.length && (!world.times || world.times[1] < clock)) {
      const f = queue.shift();
      world.push(f.eta, f.foam, f.um, f.vm, f.time);
      follow(f);
      if (!queue.length) {
        queue.push(f);
        break;
      }
      if (world.times[1] >= clock) break;
    }
    while (queue.length > 1 && queue[0].time <= world.times[1]) queue.shift();
  }
  aim(dt, now / 1000);
  const covered = $("#page").getBoundingClientRect().top <= 0; // nothing to see, so don't draw
  if (world.eta && !covered && canvas.dataset.pause !== "1") world.draw(clock, dt);
  tags();
  requestAnimationFrame(loop);
}
function follow({ people, id }) {
  settle();
  if (!run || id !== run.id) return;
  people.forEach((p, i) => {
    run.people[i].now = p;
    world.movePerson(run.people[i].body, p.x, p.y);
  });
  if (run.kind === "hero" && !run.over) {
    const m = `${metres(SHORE - people[0].x)} m out`;
    if ($("#big").textContent !== m) $("#big").textContent = m;
  }
  if (!run.over) {
    if (run.kind === "hero") judge(people[0]);
    else if (run.kind === "out") race(people);
  }
}
setInterval(() => {
  if (latest) {
    let m = 0;
    for (const u of latest.um) m = Math.min(m, u);
    $("#ripspeed").textContent = `${(-m).toFixed(1)} m a second`;
  }
}, 1500);
function tags() {
  if (!run) return;
  const used = [];
  for (const p of run.people) {
    if (!p.now) continue;
    if (run.kind === "out") {
      p.tag.hidden = true;
      continue;
    }
    const q = world.project(p.body.pos.clone().add(V(0, 2.4, 0))),
      out = metres(SHORE - p.now.x);
    p.tag.hidden = !q.front || q.x < 0 || q.x > 1;
    p.tag.textContent = run.over || run.kind === "spot" ? p.name : `${p.name} · ${out} m out`;
    let x = q.x * W,
      y = q.y * H - 26;
    for (const u of used) if (Math.abs(u[0] - x) < 150 && Math.abs(u[1] - y) < 34) y = u[1] - 36;
    used.push([x, y]);
    p.tag.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
  }
}
reset();
requestAnimationFrame(loop);
window.lull = {
  world,
  get run() {
    return run;
  },
  chosen,
  rip: () => world.project(place(SHORE - 72, strongest()[1])), // for filming the page
};
import("./results.js");
