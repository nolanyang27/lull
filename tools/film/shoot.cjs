// node tools/film/shoot.cjs OUT_DIR PART FROM TO  -  saves frames of one part of the video as JPEGs, 30 a second.
const { chromium } = require("playwright");
const { createServer } = require("http");
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "../.."), types = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".webp": "image/webp", ".webm": "video/webm", ".mp4": "video/mp4" };
(async () => {
  const [dir, part, from, to, every = 1] = process.argv.slice(2);
  const server = createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split("?")[0]));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
    r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(r);
  }).listen(0);
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (e) => console.log("error", e.stack));
  await page.goto(`http://localhost:${server.address().port}/tools/film/film.html`);
  await page.waitForFunction(() => window.video, null, { timeout: 60000, polling: 100 });
  if (+from === 0) console.log(part, JSON.stringify(await page.evaluate(() => video.facts)));
  await page.evaluate(async ([p, n]) => { await video.open(p); if (n) await video.skip(n); }, [part, +from]);
  for (let i = +from; i < +to; i += +every) {
    await page.evaluate(async (n) => { await video.frame(); if (n > 1) await video.skip(n - 1); }, +every);
    await page.screenshot({ path: path.join(dir, `${part}-${String(i).padStart(4, "0")}.jpg`), type: "jpeg", quality: 92 });
  }
  await browser.close();
  server.close();
})();
