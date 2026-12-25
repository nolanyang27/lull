import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { features, Reader, CHANNELS } from "../web/js/read.js";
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
