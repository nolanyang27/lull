// Off the main thread: moves the sea, films it, and reads the film once two minutes are in.
import { N, M, SHORE, makeBeach, makeSea } from "./beach.js";
import { Surf, DT } from "./model.js";
import { Camera, Reader, features, ROWS, COLS } from "./read.js";

const get = async (p, kind) => (await fetch(new URL("../" + p, import.meta.url)))[kind]();
let surf,
  reader,
  bed,
  speed = 1,
  last = 0,
  owed = 0,
  done = false, // whether this beach has been read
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
  postMessage({ frame: { eta, foam, um, vm, time: surf.time, you: surf.you && { ...surf.you } } }, [
    eta.buffer,
    foam.buffer,
    um.buffer,
    vm.buffer,
  ]);
}
function film() {
  cam.shoot(surf.read("eta", new Float32Array(P)), surf.read("foam", new Float32Array(P)), bed);
  if (cam.count >= 256) look();
  else if (cam.count % 4 === 0) postMessage({ seconds: cam.count / 2 });
}
function look() {
  if (!reader) return;
  done = true;
  const clip = cam.clip(),
    t = performance.now(),
    feat = features(clip),
    inside = [],
    read = reader.run(feat, ROWS, COLS, inside);
  const ms = performance.now() - t,
    video = Uint8Array.from(clip.video.subarray((clip.frames - 256) * ROWS * COLS), (v) => v * 255);
  postMessage({ read: { ...read, feat, inside, video, seconds: clip.frames / 2, ms } }, [
    feat.buffer,
    video.buffer,
  ]);
}
function tick() {
  const now = performance.now();
  owed = Math.min(owed + ((now - last) / 1000) * speed, 0.25 * speed + DT);
  last = now;
  let steps = 0;
  while (owed >= DT && performance.now() - now < 45) {
    surf.step(1);
    owed -= DT;
    steps++;
    if (surf.time > restart) {
      surf.x.average(); // forget the current of the beach before
      restart = Infinity;
      fresh = surf.time;
      cam.clear();
      done = false;
    }
    if (!done && restart === Infinity && Math.round(surf.time / DT) % 4 === 0) film();
  }
  if (steps) frame();
  setTimeout(tick, speed > 1 ? 4 : speed ? 12 : 200);
}
const early = []; // messages that came before the sea was ready
const answer = (m) => {
  if ("speed" in m) {
    speed = m.speed;
    owed = 0;
    last = performance.now();
  }
  if ("drop" in m) m.drop ? surf.drop(...m.drop) : (surf.you = null);
  if (m.sea) surf.waves(makeSea(m.sea));
  if (m.beach) {
    bed = makeBeach(m.beach);
    surf.bed(bed, false);
    restart = surf.time + 50;
  }
  if (m.beach || m.sea) {
    cam.clear();
    done = false;
  }
};
onmessage = ({ data }) => early.push(data);
const [wasm, bin, info, clip] = await Promise.all([
  get("surf.wasm", "arrayBuffer"),
  get("data/start.bin", "arrayBuffer"),
  get("data/start.json", "json"),
  get("data/clip.bin", "arrayBuffer"),
]);
surf = await Surf.load(wasm);
bed = makeBeach();
surf.bed(bed, true);
surf.waves(makeSea());
surf.restore(bin, info);
surf.linger(0);
new Uint8Array(clip).forEach((v, n) => (cam.video[n] = v / 255)); // the two minutes before this moment
cam.count = 256;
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
  look();
} catch (e) {
  postMessage({ error: String(e) });
}
