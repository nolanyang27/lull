import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { features, textbook, period, Reader, CHANNELS } from "../web/js/read.js";
import { unpack, readFilm, score, TALL, WIDE } from "../web/js/tower.js";
import { packSea, openSea, packFilm, openFilm } from "../web/js/pack.js";
import { quote } from "../tools/quote.mjs";
const file = (p) => fs.readFileSync(new URL(p, import.meta.url)),
  json = (p) => JSON.parse(file(p));
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const c = json("case-in.json"),
  want = json("case-out.json");
const far = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
const f = features({ video: Float32Array.from(c.video), frames: c.frames }, c.rows, c.cols);

test("the page computes the features the network was trained on", () => {
  assert.equal(f.length, CHANNELS * c.rows * c.cols);
  assert.ok(far(f, want.features) < 2e-3, `off by ${far(f, want.features)}`);
});
test("the page's network gives PyTorch's answer", async () => {
  const r = await Reader.load(
    file("../web/net.wasm"),
    buf(file("../web/data/net.bin")),
    json("../web/data/net.json"),
  );
  const o = r.run(f, c.rows, c.cols);
  assert.ok(far(o.depth, want.depth) < 0.01, `depth off by ${far(o.depth, want.depth)} m`);
  assert.ok(far(o.um, want.um) < 0.005);
});
test("the browser reads the real video from Duck and scores what PyTorch scored", async () => {
  const r = await Reader.load(file("../web/net.wasm"), buf(file("../web/data/net.bin")), json("../web/data/net.json")),
    live = json("../web/data/duck/live.json");
  const film = await unpack(new Blob([file("../web/data/duck/video3.bin")]).stream());
  assert.ok(Math.abs(score(readFilm(film, r).depth, live.points) - live.alone[3]) < 0.001);
});
test("the formula on the page recovers depth from a clean wave", () => {
  // one wave, sampled as the camera would, moving at the speed Airy theory gives for 3 m of water
  const w = (2 * Math.PI) / period(2),
    rows = 4,
    cols = 4,
    video = new Float32Array(256 * rows * cols);
  let k = w / Math.sqrt(9.81 * 3);
  for (let n = 0; n < 200; n++) k = 0.5 * k + (0.5 * w * w) / (9.81 * Math.tanh(k * 3));
  for (let t = 0; t < 256; t++)
    for (let n = 0; n < rows * cols; n++) video[t * rows * cols + n] = 0.5 + 0.1 * Math.cos((w * t) / 2 - k * 5 * ((n / cols) | 0));
  const t = textbook(features({ video, frames: 256 }, rows, cols), 2, 1, rows * cols);
  assert.ok(Math.abs(t.depth - 3) < 0.05, `${t.depth} m`);
});
test("the code shown on the page is the code that runs", () => {
  const html = String(file("../web/index.html"));
  assert.equal(quote(html), html, "run node tools/quote.mjs");
});
test("every number the page asks for has been measured", () => {
  const html = String(file("../web/index.html")),
    all = json("../web/data/numbers.json");
  for (const [, path] of html.matchAll(/data-n="([^"]+)"/g))
    assert.ok(Number.isFinite(path.split(".").reduce((o, k) => o?.[k], all)), `${path} is missing: run node tools/numbers.mjs`);
});
test("the page's scores for the real seabeds add up", () => {
  const { list, scores } = json("../web/data/real.json");
  assert.equal(list.length, scores.all.seabeds);
  assert.equal(scores.duck.points + scores.sandmotor.points + scores.pipeline.points, scores.all.points);
  const middle = list.map((r) => r[2]).sort((a, b) => a - b);
  assert.ok(Math.abs((middle[146] + middle[147]) / 2 - scores.all.typical) < 0.002);
});
test("a clip without waves coming in gets no answer", async () => {
  const r = await Reader.load(file("../web/net.wasm"), buf(file("../web/data/net.bin")), json("../web/data/net.json")),
    film = await unpack(new Blob([file("../web/data/duck/video0.bin")]).stream()),
    [tall, wide, frames] = [44, 40, 256],
    flat = new Uint8Array(tall * wide * frames),
    back = new Uint8Array(flat.length);
  for (let t = 0; t < frames; t++)
    for (let i = 0; i < tall; i++)
      for (let j = 0; j < wide; j++)
        back[((frames - 1 - t) * tall + i) * wide + j] = flat[(t * tall + i) * wide + j] = film[(t * TALL + 44 + i) * WIDE + 60 + j];
  let seed = 7;
  const rolling = (f) => readFilm(f, r, tall, wide, frames).rolling;
  assert.ok(rolling(flat) > 0.2);
  assert.ok(rolling(back) < -0.2); // the same waves, going out
  assert.ok(Math.abs(rolling(flat.map(() => 90 + ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 25)))) < 0.05);
});
test("a beach comes out of its file as it went in", () => {
  let seed = 3;
  const next = () => (seed = Math.imul(seed, 1664525) + 1013904223) >> 16,
    P = 192 * 160,
    sand = Int16Array.from({ length: P }, () => next() >> 3),
    state = Int16Array.from({ length: 7 * P }, next),
    scale = [1, 2, 3, 4, 5, 6, 7],
    sea = openSea(packSea(sand, state, { time: 12.5, scale })),
    film = Uint8Array.from({ length: 256 * 96 * 40 }, next);
  assert.deepEqual(sea.state, state);
  assert.deepEqual(sea.info, { time: 12.5, scale });
  assert.ok(sea.bed.every((v, n) => Math.abs(v - sand[n] / 1000) < 1e-5));
  assert.deepEqual(openFilm(packFilm(film)), film);
});
