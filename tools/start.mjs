// Runs the page's beach for five and a half minutes and saves the state, so visitors arrive at a sea in motion.
import fs from "node:fs";
import { makeBeach, makeSea, N, M } from "../web/js/beach.js";
import { Surf, STATE, DT } from "../web/js/model.js";
const url = (p) => new URL("../web/" + p, import.meta.url);
const s = await Surf.load(fs.readFileSync(url("surf.wasm")));
s.bed(makeBeach(), true);
s.waves(makeSea());
s.step(335 / DT);
const out = new Int16Array(STATE.length * N * M),
  scale = [];
STATE.forEach((f, k) => {
  const a = s.read(f, new Float32Array(N * M)),
    m = a.reduce((x, y) => Math.max(x, Math.abs(y)), 1e-6) / 32767;
  scale.push(+m.toPrecision(8));
  a.forEach((v, n) => (out[k * N * M + n] = Math.round(v / m)));
});
fs.writeFileSync(url("data/start.bin"), out);
fs.writeFileSync(url("data/start.json"), JSON.stringify({ time: s.time, scale }));
