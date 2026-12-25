// Takes the small picture of each beach for its button. Serve web/ first: node tools/cards.cjs http://localhost:8000 OUT
const { chromium } = require("playwright");
const [, , at, out] = process.argv;
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] }),
    p = await b.newPage({ viewport: { width: 1500, height: 900 } });
  await p.goto(at);
  await p.waitForFunction(() => window.lull?.read, null, { timeout: 40000 });
  await p.addStyleTag({ content: "#rail, #where, header { display: none !important }" });
  for (const id of ["practice", "duck", "sandmotor", "pipeline"]) {
    await p.evaluate((i) => lull.go(i), id);
    await p.waitForTimeout(8000);
    const { x, y, width, height } = await p.locator("#sea").boundingBox();
    await p.screenshot({ path: `${out}/${id}.png`, clip: { x: x + width * 0.04, y: Math.max(0, y), width: height * 0.96, height: height * 0.985 } });
  }
  await b.close();
})();
