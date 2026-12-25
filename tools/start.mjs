// Runs the page's beach for five and a half minutes, films the last 128 seconds, and saves the film and
// the state of the water, so visitors arrive at a sea in motion and don't wait for the first reading.
import fs from "node:fs";
import { makeBeach, makeSea, N, M } from "../web/js/beach.js";
import { Surf, STATE, DT } from "../web/js/model.js";
import { Camera, ROWS, COLS } from "../web/js/read.js";
const url = (p) => new URL("../web/" + p, import.meta.url);
const s = await Surf.load(fs.readFileSync(url("surf.wasm")));
const bed = makeBeach(),
  cam = new Camera(),
  field = (f) => s.read(f, new Float32Array(N * M));
s.bed(bed, true);
s.waves(makeSea());
s.step(207 / DT);
for (let k = 0; k < 256; k++) {
  s.step(0.5 / DT);
  cam.shoot(field("eta"), field("foam"), bed);
}
const film = cam.video.subarray(0, 256 * ROWS * COLS);
fs.writeFileSync(url("data/clip.bin"), Uint8Array.from(film, (v) => Math.round(v * 255)));
const out = new Int16Array(STATE.length * N * M),
  scale = [];
STATE.forEach((f, k) => {
  const a = field(f),
    m = a.reduce((x, y) => Math.max(x, Math.abs(y)), 1e-6) / 32767;
  scale.push(+m.toPrecision(8));
  a.forEach((v, n) => (out[k * N * M + n] = Math.round(v / m)));
});
fs.writeFileSync(url("data/start.bin"), out);
fs.writeFileSync(url("data/start.json"), JSON.stringify({ time: s.time, scale }));
