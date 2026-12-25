import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { N, M, DX, SHORE, makeBeach, wavenumber } from "../web/js/beach.js";
import { Surf, DT } from "../web/js/model.js";
const wasm = fs.readFileSync(new URL("../web/surf.wasm", import.meta.url));
const flat = (h) => new Float32Array(N * M).fill(h);

test("still water stays still over a sandbar and a shoreline", async () => {
  const s = await Surf.load(wasm),
    d = makeBeach();
  s.bed(d, true);
  s.step(160);
  const e = s.read("eta", new Float32Array(N * M)),
    u = s.read("velx", new Float32Array(N * M));
  assert.ok(Math.max(...e.filter((_, k) => d[k] > 0).map(Math.abs)) < 1e-3);
  assert.ok(Math.max(...u.map(Math.abs)) < 5e-3);
});

for (const [period, depth] of [
  [6, 6],
  [9, 3],
])
  test(`a ${period} s wave in ${depth} m of water travels at the speed theory gives`, async () => {
    const s = await Surf.load(wasm);
    s.bed(flat(depth), true);
    const w = (2 * Math.PI) / period,
      k = wavenumber(w, depth);
    s.waves([[0.02, k, 0, w, 0]]);
    s.step(50 / DT);
    const re = new Float64Array(N),
      im = new Float64Array(N),
      steps = (period * 3) / DT;
    for (let n = 0; n < steps; n++) {
      s.step(1);
      for (let i = 30; i < 80; i++) {
        const e = s.at("eta", i * DX, 0),
          t = s.time;
        re[i] += e * Math.cos(w * t);
        im[i] += e * Math.sin(w * t);
      }
    }
    let turn = 0;
    for (let i = 31; i < 80; i++) {
      const a = Math.atan2(im[i], re[i]) - Math.atan2(im[i - 1], re[i - 1]);
      turn += Math.atan2(Math.sin(a), Math.cos(a));
    }
    const measured = turn / (49 * DX);
    let airy = k;
    for (let n = 0; n < 200; n++) airy = 0.5 * airy + (0.5 * w * w) / (9.81 * Math.tanh(airy * depth));
    assert.ok(Math.abs(measured / airy - 1) < 0.01, `wavenumber ${measured}, Airy theory ${airy}`);
  });

test("a rip forms in the gap, and not when the bar has no gap", async () => {
  const { makeSea } = await import("../web/js/beach.js"),
    peak = async (channels) => {
      const s = await Surf.load(wasm);
      s.bed(makeBeach({ channels }), true);
      s.waves(makeSea());
      s.step(180 / DT);
      let out = 0;
      for (let y = 205; y <= 265; y += 5) out = Math.min(out, s.at("meanu", SHORE - 74, y));
      return -out;
    };
  const cut = await peak([{ y: 235, wide: 32, deep: 1.15, skew: 0.12 }]),
    whole = await peak([]);
  // 0.3 m/s is what results.py counts as a rip
  assert.ok(cut > 0.3 && cut > 2 * whole, `gap ${cut.toFixed(2)} m/s, no gap ${whole.toFixed(2)} m/s`);
});
