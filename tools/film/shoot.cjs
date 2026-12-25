// node shoot.cjs OUT_DIR SCENE [FROM TO | still T,T,T]  -  saves the film as JPEG frames, 30 a second.
const { chromium } = require("playwright");
const { createServer } = require("http");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "../.."), types = { ".js": "text/javascript", ".html": "text/html", ".wasm": "application/wasm", ".json": "application/json", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
(async () => {
  const [dir, name, mode, times] = process.argv.slice(2);
  const server = createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split("?")[0]));
    if (!f.startsWith(root) || !fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(r);
  }).listen(0);
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (e) => console.log("error", e.message));
  page.on("console", (m) => /error/i.test(m.type()) && console.log(m.text()));
  await page.goto(`http://localhost:${server.address().port}/tools/film/film.html`);
  await page.waitForFunction(() => window.film, null, { timeout: 90000 });
  const length = await page.evaluate(async (n) => { await film.open(n); return film.scenes[n]; }, name);
  fs.mkdirSync(dir, { recursive: true });
  const wanted = mode === "still" ? new Set(times.split(",").map((t) => Math.round(t * 30))) : null, end = wanted ? Math.max(...wanted) + 1 : length * 30;
  for (let i = 0; i < end; i++) {
    const show = !wanted || wanted.has(i);
    const data = await page.evaluate((d) => film.frame(d), show);
    if (show) fs.writeFileSync(path.join(dir, `${name}-${String(i).padStart(4, "0")}.jpg`), Buffer.from(data.split(",")[1], "base64"));
  }
  await browser.close();
  server.close();
})();
