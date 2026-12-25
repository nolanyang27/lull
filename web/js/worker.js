// Keeps the sea moving off the main thread, and answers requests to read it.
import { N, M, SHORE, makeBeach, makeSea } from "./beach.js";
import { Surf, person, DT } from "./model.js";
import { Camera, Reader, features, ROWS, COLS } from "./read.js";

const get = async (p, kind) => (await fetch(new URL("../" + p, import.meta.url)))[kind]();
let surf,
  reader,
  bed,
  speed = 1,
  filming = false,
  last = 0,
  owed = 0,
  lastRead = 0,
  id = 0,
  restart = Infinity,
  fresh = -Infinity; // when the average current was last started again
const cam = new Camera(),
  P = N * M;

function frame() {
  const eta = surf.read("eta", new Float32Array(P)),
    foam = surf.froth.slice();
  const um = surf.read("meanu", new Float32Array(P)),
    vm = surf.read("meanv", new Float32Array(P));
  const sure = Math.min(1, (surf.time - fresh) / 30) ** 2; // a short average is mostly waves
  if (sure < 1) for (const a of [um, vm]) a.forEach((v, n) => (a[n] = v * sure));
  const people = surf.swimmers.map(({ x, y, x0, y0, t, far, done, plan }) => ({
    x,
    y,
    x0,
    y0,
    t,
    far,
    done,
    plan,
  }));
  postMessage({ frame: { eta, foam, um, vm, time: surf.time, people, id } }, [
    eta.buffer,
    foam.buffer,
    um.buffer,
    vm.buffer,
  ]);
}
function film() {
  const f = cam.shoot(surf.read("eta", new Float32Array(P)), surf.read("foam", new Float32Array(P)), bed);
  if (cam.count % 4 === 0) postMessage({ film: f.slice(), seconds: cam.count / 2 });
  if (cam.count >= 256 && cam.count - lastRead >= 64 && cam.count <= 512) {
    lastRead = cam.count;
    look();
  }
}
function look() {
  if (!reader) return;
  const clip = cam.clip(),
    t = performance.now(),
    r = reader.run(features(clip));
  postMessage({ read: { ...r, seconds: clip.frames / 2, ms: performance.now() - t } });
}
function tick() {
  const now = performance.now();
  owed = Math.min(owed + ((now - last) / 1000) * speed, 0.25 * speed + DT);
  last = now;
  let done = 0;
  while (owed >= DT && performance.now() - now < 45) {
    surf.step(1);
    owed -= DT;
    done++;
    if (surf.time > restart) {
      surf.x.average(); // forget the current of the beach before
      restart = Infinity;
      fresh = surf.time;
      cam.clear();
      lastRead = 0;
    }
    if (filming && restart === Infinity && Math.round(surf.time / DT) % 4 === 0) film();
  }
  if (done) frame();
  setTimeout(tick, speed > 1 ? 4 : 12);
}
const early = []; // messages that came before the sea was ready
const answer = (m) => {
  if ("speed" in m) {
    speed = m.speed;
    owed = 0;
    last = performance.now();
  }
  if (m.drop) id = m.id;
  if (m.drop) surf.swimmers = m.drop.map((p) => person(p.x, p.y, p.plan, p.side, p.speed));
  if (m.sea) surf.waves(makeSea(m.sea));
  if (m.beach) {
    bed = makeBeach(m.beach);
    surf.bed(bed, false);
    restart = surf.time + 50;
  }
  if (m.beach || m.sea || "film" in m) {
    cam.clear();
    lastRead = 0;
  }
  if ("film" in m) filming = m.film;
};
onmessage = ({ data }) => early.push(data);
const [wasm, bin, info] = await Promise.all([
  get("surf.wasm", "arrayBuffer"),
  get("data/start.bin", "arrayBuffer"),
  get("data/start.json", "json"),
]);
surf = await Surf.load(wasm);
bed = makeBeach();
surf.bed(bed, true);
surf.waves(makeSea());
surf.restore(bin, info);
surf.linger(0);
surf.step(24);
last = performance.now();
frame();
postMessage({ ready: true });
onmessage = ({ data }) => answer(data);
early.forEach(answer);
tick();
try {
  const [w, b, j] = await Promise.all([
    get("net.wasm", "arrayBuffer"),
    get("data/net.bin", "arrayBuffer"),
    get("data/net.json", "json"),
  ]);
  reader = await Reader.load(w, b, j);
} catch (e) {
  postMessage({ error: String(e) });
}
