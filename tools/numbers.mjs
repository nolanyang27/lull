// Gathers the measured results the page quotes into one small file, so no number is typed by hand.
//   node tools/numbers.mjs      (after sim/real.py, sim/years.py or a new web/data/results.json)
import fs from "node:fs";
const data = (f) => new URL("../web/data/" + f, import.meta.url),
  load = (f) => JSON.parse(fs.readFileSync(data(f)));
const { sim, duck } = load("results.json"),
  real = load("real.json").scores,
  years = load("years.json"),
  flow = load("duck/flow.json");
const { points, shallow, ...s } = duck.score,
  plain = Object.fromEntries(Object.entries(sim).filter(([, v]) => typeof v === "number"));
const name = (k) => k.replace("mae 0.5-2 m", "shallow");
const round = (v) => (Number.isInteger(v) ? v : +v.toFixed(4));
const tidy = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [name(k), typeof v === "number" ? round(v) : v && typeof v === "object" && !Array.isArray(v) ? tidy(v) : v]));
fs.writeFileSync(
  data("numbers.json"),
  JSON.stringify({ sim: tidy(plain), duck: { points, shallow, ...tidy(s) }, real: tidy(real), years: { ages: years.duck.ages, moved_over_2m: years.duck.moved_over_2m }, flow: Object.fromEntries(Object.entries(flow).map(([k, d]) => [k, { least: Math.min(...d.outflow), most: Math.max(...d.outflow), flagged: d.flagged, films: d.outflow.length }])) }),
);
