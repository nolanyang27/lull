// Off the main thread: moves the sea, films it, and reads the film once two minutes are in.
import { N, M, SHORE, makeBeach, makeSea } from "./beach.js";
import { Surf, DT } from "./model.js";
import { Camera, Reader, features, textbookMap, blend, ROWS, COLS } from "./read.js";
import { openSea, openFilm, unzip } from "./pack.js";
import { PLACES } from "./places.js";

let surf,
  reader = null,
  bed,
  speed = 1,
  last = 0,
  owed = 0,
  done = false, // whether this beach has been read
  visit = 0, // counts the moves from beach to beach, so late answers about the last one can be ignored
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
  postMessage({ frame: { eta, foam, um, vm, time: surf.time, visit, you: surf.you && { ...surf.you } } }, [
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
/** Everything the page shows about one film: the timings, what the formula makes of them, and the network's answer. */
function study(clip, video) {
  const t = performance.now(),
    feat = features(clip),
    inside = [],
    read = reader.run(feat, ROWS, COLS, inside),
    ms = performance.now() - t;
  return { ...read, feat, inside, video, ms, formula: textbookMap(feat), blended: textbookMap(blend(feat)) };
}
const send = (m, r) => postMessage(m, [r.feat.buffer, r.video.buffer, r.formula.buffer, r.blended.buffer]);
function look() {
  if (!reader) return;
  done = true;
  const clip = cam.clip(),
    read = study(clip, Uint8Array.from(clip.video.subarray((clip.frames - 256) * ROWS * COLS), (v) => v * 255));
  send({ read: { ...read, visit } }, read);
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

// ---- the beaches: each is fetched and read before anyone asks for it, so that moving there is instant ----
const kept = {}, // what the simulation needs to start on each beach
  under = {}; // the ones on their way
/** Fetches one of a beach's files, saying how far it has got. */
async function fetchPart(id, part, report) {
  const r = await fetch(new URL(`../data/${id === "practice" ? "" : id + "/"}${part}.bin`, import.meta.url));
  if (!r.ok) throw new Error(`${id} ${part}: ${r.status}`);
  const all = +r.headers.get("content-length") || 6e5,
    bits = [];
  let size = 0;
  for (const from = r.body.getReader(); ; ) {
    const { done, value } = await from.read();
    if (done) break;
    bits.push(value);
    report?.((size += value.length) / all);
  }
  return new Blob(bits).arrayBuffer();
}
function ready(id, sea, film) {
  return (under[id] ??= (async () => {
    sea ??= fetchPart(id, "sea", (p) => postMessage({ loading: id, p }));
    film ??= fetchPart(id, "film");
    film.catch(() => {}); // reported below
    const k = (kept[id] = openSea(await unzip(await sea))),
      um = k.state.subarray(4 * P, 5 * P),
      flow = Float32Array.from({ length: ROWS * COLS }, (_, n) => um[((n / COLS) | 0) * 2 * M + (n % COLS) * 4] * k.info.scale[4]);
    postMessage({ sand: id, bed: k.bed, flow });
    if (id === "practice") start();
    const video = openFilm(await unzip(await film));
    await net;
    if (!reader) return;
    while (surf.you) await rest(500); // reading would make the water stutter under someone who is floating in it
    const read = study({ video: Float32Array.from(video, (v) => v / 255), frames: 256 }, video);
    send({ known: id, read }, read);
  })().catch((e) => {
    delete under[id];
    postMessage({ failed: id, error: String(e) });
  }));
}
const rest = (ms) => new Promise((f) => setTimeout(f, ms));
/** Moves the simulation to a beach that is ready, with its sea already in motion. */
function go(id, number) {
  const k = kept[id];
  visit = number;
  bed = k.bed;
  surf.bed(bed, true);
  surf.waves(makeSea(PLACES[id].sea));
  surf.restore(k.state, k.info);
  surf.froth.fill(0);
  surf.linger(0);
  surf.you = null;
  done = true;
  restart = Infinity;
  fresh = -Infinity;
  owed = 0;
  last = performance.now();
  frame();
}
let running = false;
function start() {
  go("practice", 0);
  running = true;
  early.forEach(answer);
  tick();
}
const early = []; // messages that came before the sea was ready
function answer(m) {
  if (m.want) return void ready(m.want);
  if (m.all) return void Object.keys(PLACES).reduce((last, id) => last.then(() => ready(id)).then(() => rest(150)), Promise.resolve());
  if (!running) return void early.push(m);
  if ("speed" in m) {
    speed = m.speed;
    owed = 0;
    last = performance.now();
  }
  if (m.place) go(m.place, m.visit);
  if ("drop" in m) m.drop ? surf.drop(...m.drop) : (surf.you = null);
  if (m.beach) {
    bed = makeBeach(m.beach);
    surf.bed(bed, false);
    restart = surf.time + 50;
    cam.clear();
    done = false;
  }
}
// The page has been fetching these files since it opened, and passes each one on as it arrives.
const files = {};
const file = (name) => {
  if (!files[name]) {
    let done;
    files[name] = Object.assign(new Promise((yes, no) => (done = { yes, no })), done);
    files[name].catch(() => {}); // whoever needs it will say so
  }
  return files[name];
};
onmessage = ({ data: m }) => {
  if (m.file) return m.data ? file(m.file).yes(m.data) : file(m.file).no(new Error(`${m.file} didn’t load`));
  answer(m);
};
const net = Promise.all(["net.wasm", "net.bin", "net.json"].map(file))
  .then(async (all) => (reader = await Reader.load(all[0], all[1], JSON.parse(new TextDecoder().decode(all[2])))))
  .catch((e) => postMessage({ error: String(e) }));
surf = await Surf.load(await file("surf.wasm"));
ready("practice", file("sea.bin"), file("film.bin"));
