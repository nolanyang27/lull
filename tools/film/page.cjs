// node page.cjs OUT_DIR [still]  -  films the real page playing "Now you try", one frame at a time.
// The page and its worker get a clock we step by hand, so slow drawing doesn't matter.
const { chromium } = require("playwright");
const { createServer } = require("http");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "../../web"), types = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const FPS = 30, LENGTH = 11, TAP = 4.6;
(async () => {
  const [dir, still] = process.argv.slice(2);
  const server = createServer((q, r) => {
    const f = path.join(root, q.url === "/" ? "index.html" : decodeURIComponent(q.url.split("?")[0]));
    if (!f.startsWith(root) || !fs.existsSync(f)) return r.writeHead(404).end();
    let body = fs.readFileSync(f);
    if (f.endsWith("worker.js"))
      body = "let clock = 0;\n" + String(body).replaceAll("performance.now()", "clock").replace(/setTimeout\(tick.*\);/, "").replace("const answer = (m) => {", "const answer = (m) => {\n  if (m.clock) { clock = m.clock; tick(); return postMessage({ ticked: true }); }");
    if (f.endsWith("app.js")) body = String(body).replace("dt > 0.03", "false"); // never lower the resolution
    r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }).end(body);
  }).listen(0);
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25 });
  page.on("pageerror", (e) => console.log("error", e.message));
  await page.addInitScript(() => {
    let now = 0, next = [], seed = 7;
    performance.now = () => now;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    window.requestAnimationFrame = (f) => next.push(f);
    const Real = Worker;
    window.Worker = class extends Real { constructor(...a) { super(...a); window.sea = this; } };
    window.advance = async (ms) => {
      now += ms;
      const done = new Promise((ok) => { const f = (e) => { if (e.data.ticked) { sea.removeEventListener("message", f); ok(); } }; sea.addEventListener("message", f); });
      sea.postMessage({ clock: now });
      await done;
      const list = next;
      next = [];
      list.forEach((f) => f(now));
    };
  });
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.addStyleTag({ content: "html{scroll-behavior:auto!important} #hand{pointer-events:none;position:fixed;z-index:99;left:0;top:0;width:34px;height:34px;margin:-17px;border-radius:50%;border:3px solid #f6f1e8;background:rgb(246 241 232/.35)}" });
  await page.evaluate(async () => {
    document.body.append(Object.assign(document.createElement("div"), { id: "hand" }));
    document.querySelector("#sea").dataset.pause = "1"; // no drawing while the sand settles
    await advance(33);
    document.querySelector("#spot").scrollIntoView();
    for (let k = 0; k < 900 && !/Where/.test(document.querySelector("#spotsay").textContent); k++) await advance(50);
    for (let k = 0; k < 60; k++) await advance(33);
    document.querySelector("#sea").dataset.pause = "";
  });
  if (still) console.log("settled");
  // the page itself says where the fastest water is, so the hand goes there
  const to = await page.evaluate(() => { const p = lull.rip(); return [p.x * innerWidth, p.y * innerHeight]; });
  const from = [1250, 780], ease = (u) => u * u * (3 - 2 * u);
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < FPS * LENGTH; i++) {
    const t = i / FPS, u = ease(Math.min(1, Math.max(0, (t - 1.6) / 2.4))), at = [0, 1].map((k) => from[k] + (to[k] - from[k]) * u);
    await page.evaluate(([x, y, s, o]) => { const h = document.querySelector("#hand"); h.style.transform = `translate(${x}px,${y}px) scale(${s})`; h.style.opacity = o; }, [...at, 1 - 0.35 * Math.max(0, 1 - Math.abs(t - TAP) / 0.15), t > 6 ? 0 : 1]);
    if (i === Math.round(TAP * FPS)) await page.mouse.click(...at);
    if (still) await page.evaluate((d) => (document.querySelector("#sea").dataset.pause = d), i % 60 > 42 && i % 60 < 46 ? "" : "1");
    await page.evaluate((ms) => advance(ms), 1000 / FPS);
    if (!still || i % 60 === 45) await page.screenshot({ path: path.join(dir, `spot-${String(i).padStart(4, "0")}.jpg`), type: "jpeg", quality: 92 });
  }
  console.log(await page.textContent("#spotsay"));
  await browser.close();
  server.close();
})();
