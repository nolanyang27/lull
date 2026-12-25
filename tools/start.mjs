// Runs each of the page's beaches for five and a half minutes, films the last 128 seconds, and saves the film
// and the state of the water, so visitors arrive at a sea in motion and don't wait for the first reading.
//   node tools/start.mjs [practice duck ...]
import fs from "node:fs";
import { makeBeach, makeSea, N, M } from "../web/js/beach.js";
import { Surf, STATE, DT } from "../web/js/model.js";
import { Camera, ROWS, COLS } from "../web/js/read.js";
import { PLACES } from "../web/js/places.js";
import { packSea, packFilm } from "../web/js/pack.js";
import zlib from "node:zlib";
const web = (p) => new URL("../web/" + p, import.meta.url);
for (const id of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(PLACES)) {
  const at = id === "practice" ? "data/" : `data/${id}/`,
    bed = id === "practice" ? makeBeach() : Float32Array.from(new Int16Array(fs.readFileSync(web(at + "bed.bin")).buffer.slice(0)), (v) => v / 1000);
  const s = await Surf.load(fs.readFileSync(web("surf.wasm"))),
    cam = new Camera(),
    field = (f) => s.read(f, new Float32Array(N * M));
  s.bed(bed, true);
  s.waves(makeSea(PLACES[id].sea));
  s.step(207 / DT);
  for (let k = 0; k < 256; k++) {
    s.step(0.5 / DT);
    cam.shoot(field("eta"), field("foam"), bed);
  }
  const film = cam.video.subarray(0, 256 * ROWS * COLS);
  const save = (name, bytes) => fs.writeFileSync(web(at + name), zlib.gzipSync(bytes, { level: 9 }));
  save("film.bin", packFilm(Uint8Array.from(film, (v) => Math.round(v * 255))));
  const out = new Int16Array(STATE.length * N * M),
    scale = [];
  STATE.forEach((f, k) => {
    const a = field(f),
      m = a.reduce((x, y) => Math.max(x, Math.abs(y)), 1e-6) / 32767;
    scale.push(+m.toPrecision(8));
    a.forEach((v, n) => (out[k * N * M + n] = Math.round(v / m)));
  });
  save("sea.bin", packSea(bed.map((v) => Math.round(v * 1000)), out, { time: s.time, scale }));
  const u = field("meanu");
  console.log(id, "strongest current out to sea", Math.min(...u).toFixed(2), "m/s");
}
