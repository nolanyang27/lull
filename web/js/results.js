// The results section: the real beach, and the scores.
import { clamp, smooth } from "./beach.js";
import { chart } from "./draw.js";
const $ = (q) => document.querySelector(q),
  r = await (await fetch("data/results.json")).json(),
  { duck: d, sim: s } = r;
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const colour = (h) =>
  h < 0
    ? [122, 92, 62]
    : h < 2.2
      ? mix([239, 182, 121], [44, 116, 124], smooth(0, 2.2, h))
      : mix([44, 116, 124], [7, 27, 40], smooth(2.2, 6.5, h));
let at = 20;
for (const c of document.querySelectorAll("[data-strip]")) {
  const k = c.dataset.strip,
    g = 6;
  c.width = d.cols * g;
  c.height = d.rows * g;
  const x = c.getContext("2d"),
    base = x.createImageData(c.width, c.height),
    a = d[k];
  for (let i = 0; i < c.height; i++)
    for (let j = 0; j < c.width; j++) {
      const y = clamp((i + 0.5) / g - 0.5, 0, d.rows - 1.001),
        z = clamp((j + 0.5) / g - 0.5, 0, d.cols - 1.001),
        n = (y | 0) * d.cols + (z | 0),
        u = y % 1,
        w = z % 1;
      const four = [a[n], a[n + 1], a[n + d.cols], a[n + d.cols + 1]],
        gone = four.includes(-9999),
        v = (four[0] * (1 - w) + four[1] * w) * (1 - u) + (four[2] * (1 - w) + four[3] * w) * u,
        h = v / 100;
      const line = k !== "frame" && h > 0.3 && Math.abs((((h % 1) + 1) % 1) - 0.5) > 0.47 ? 34 : 0;
      const q = k === "frame" ? [v, v, v] : gone ? [12, 18, 21] : colour(h).map((t) => t + line);
      base.data.set([...q, 255], (i * c.width + j) * 4);
    }
  const draw = () => {
    x.putImageData(base, 0, 0);
    x.fillStyle = "#ffc93c";
    x.fillRect((at + 0.5) * g - 1.5, 0, 3, c.height);
  };
  c.draw = draw;
  draw();
  const move = (e) => {
    if (e.type === "pointermove" && !e.buttons && e.pointerType !== "mouse") return;
    const b = c.getBoundingClientRect();
    set(Math.round(clamp((e.clientX - b.left) / b.width) * (d.cols - 1)));
  };
  c.addEventListener("pointermove", move);
  c.addEventListener("pointerdown", move);
}
function slice() {
  const c = $("#cut"),
    w = c.clientWidth,
    h = c.clientHeight,
    p = Math.min(2, devicePixelRatio || 1);
  if (!w) return;
  c.width = w * p;
  c.height = h * p;
  const x = c.getContext("2d");
  x.scale(p, p);
  x.font = "14px Bricolage, sans-serif";
  const L = 44,
    B = 34,
    X = (i) => L + ((d.rows - 1 - i) / (d.rows - 1)) * (w - L - 8),
    top = 34,
    Y = (v) => top + ((v + 0.8) / 7.6) * (h - top - B);
  x.fillStyle = "rgb(60 130 140 / .16)";
  x.fillRect(L, Y(0), w - L - 8, Y(6.8) - Y(0));
  const path = (k) => {
    x.beginPath();
    let on = false;
    for (let i = 0; i < d.rows; i++) {
      const v = d[k][i * d.cols + at];
      if (v === -9999) {
        on = false;
        continue;
      }
      x[on ? "lineTo" : "moveTo"](X(i), Y(v / 100));
      on = true;
    }
  };
  x.save();
  x.beginPath();
  x.rect(L, Y(-0.8), w - L - 8, Y(6.8) - Y(-0.8));
  x.clip();
  path("survey");
  x.lineTo(X(d.rows - 1), Y(6.8));
  x.lineTo(X(0), Y(6.8));
  x.closePath();
  x.fillStyle = "#c79460";
  x.fill();
  x.lineWidth = 2;
  x.strokeStyle = "#83d3da";
  x.setLineDash([2, 6]);
  x.lineCap = "round";
  path("standard");
  x.stroke();
  x.setLineDash([]);
  x.lineWidth = 3.5;
  x.strokeStyle = "#ffc93c";
  path("lull");
  x.stroke();
  x.restore();
  x.fillStyle = "rgb(246 241 232 / .74)";
  for (const v of [0, 2, 4, 6]) x.fillText(v ? `${v} m` : "0", 4, Y(v) + 5);
  x.textAlign = "center";
  for (const m of [100, 200, 300, 400]) x.fillText(`${m} m`, L + ((m - 80) / 420) * (w - L - 8), h - 8);
  x.textAlign = "left";
  let t = L;
  for (const [n, q] of [
    ["Survey", "#c79460"],
    ["Lull", "#ffc93c"],
    ["Standard method", "#83d3da"],
  ]) {
    x.fillStyle = q;
    x.beginPath();
    x.arc(t + 6, 9, 5, 0, 7);
    x.fill();
    x.fillStyle = "#f6f1e8";
    x.fillText(n, t + 17, 14);
    t += x.measureText(n).width + 42;
  }
}
function set(v) {
  at = v;
  $("#along").value = v;
  document.querySelectorAll("[data-strip]").forEach((c) => c.draw());
  slice();
}
$("#along").oninput = (e) => set(+e.target.value);
addEventListener("resize", slice);
document.fonts.ready.then(slice);
slice();
const cm = (v) => `${Math.round(v * 100)} cm`,
  pc = (v) => `${Math.round(v * 100)}%`,
  row = (el, list) => (el.innerHTML = list.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join(""));
const L = d.score.lull,
  C = d.score.cbathy;
const low = d.score.shallow;
row($("#scores"), [
  [
    cm(L.mae),
    `average error, from a network that never trained on a real beach. The standard method is better, at ${cm(C.mae)}. Guessing from the distance to the waterline, with no video, gives ${cm(d.score["no video"].mae)}.`,
  ],
  [
    cm(L["mae 0.5-2 m"]),
    `in water between half a meter and 2 m deep. The standard method gets ${cm(C["mae 0.5-2 m"])} there.`,
  ],
  [
    cm(d.score["two days later"].mae),
    `on a second recording, made two days after the survey. That’s worse than guessing with no video, which gets ${cm(d.score["two days later, no video"].mae)}. The sand may have moved in between, but we can’t show that.`,
  ],
  [
    "0",
    "real beaches in its training. This isn’t a blind test, though: we saw early scores here and used them to make the pretend cameras and waves more realistic.",
  ],
]);
row($("#simscores"), [
  [
    cm(s.mae),
    `average depth error. Guessing from the distance to the waterline, with no video, gives ${cm(s["no video"])}.`,
  ],
  [
    pc(s.found),
    `of the ${s.rips} clips with a rip were flagged. So were ${pc(s.false)} of the ${s.calms} clips with almost no outward current. The ${s.clips - s.rips - s.calms} clips in between are left out.`,
  ],
  [
    `${Math.round(s.median_miss)} m`,
    `between the rip’s strongest point and where Lull put it, in the middle case. ${pc(s.within30)} were within 30 m.`,
  ],
]);
$("#flowerr").textContent = Math.round(s.current_rmse * 100);
$("#flowtyp").textContent = Math.round(s.current_spread * 100);
$("#small").textContent =
  `The scores use ${d.score.points.toLocaleString("en-US")} grid points, and only ${low.points} of them are in that shallow band. Counting just the ${low.sure} of those that the standard method is sure about, it’s ${cm(low.lull)} against ${cm(low.cbathy)}. `;
for (const e of document.querySelectorAll("[data-n]"))
  e.textContent = e.dataset.n
    .split(".")
    .reduce((o, k) => o[k], r)
    .toLocaleString("en-US");

// ---- twelve test beaches: real depth and current, then Lull's ----
const g = await (await fetch("data/unseen.json")).json(),
  all = new Int8Array(await (await fetch("data/unseen.bin")).arrayBuffer()),
  size = g.rows * g.cols,
  sheet = (k, m, unit) => Float32Array.from(all.subarray((k * 4 + m) * size, (k * 4 + m + 1) * size), (v) => v * unit);
g.error.forEach((e, k) => {
  const f = document.createElement("figure"),
    pair = document.createElement("div"),
    note = document.createElement("figcaption");
  for (const m of [0, 2]) {
    const c = document.createElement("canvas");
    chart(c, sheet(k, m, g.depth), sheet(k, m + 1, g.current), g.rows, g.cols);
    pair.append(c);
  }
  note.textContent = `Off by ${cm(e)}`;
  f.append(pair, note);
  $("#unseen").append(f);
});
$("#twelve").textContent = cm(g.error.reduce((a, b) => a + b, 0) / g.error.length);
$("#allerr").textContent = cm(s.mae);
$("#realerr").textContent = cm(L.mae);
$("#stderr").textContent = cm(C.mae);
