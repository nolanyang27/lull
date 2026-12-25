// Copies the code shown on the page out of the real source files, with a link to the lines on GitHub.
// `node tools/quote.mjs` updates web/index.html; the test suite fails if the page and the code differ.
import fs from "node:fs";
const at = (p) => new URL("../" + p, import.meta.url),
  safe = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export function quote(html) {
  return html.replace(
    /<figure class="code" data-file="([^"]+)" data-from="([^"]+)" data-lines="(\d+)" data-key="([^"]+)">[\s\S]*?<\/figure>/g,
    (_, file, from, lines, key) => {
      const all = fs.readFileSync(at(file), "utf8").split("\n"),
        plain = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&"),
        start = all.findIndex((l) => l.includes(plain(from)));
      if (start < 0) throw new Error(`${file} has no line with: ${from}`);
      const part = all.slice(start, start + +lines),
        inset = Math.min(...part.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length)),
        body = part
          .map((l) => {
            const t = l.slice(inset),
              s = `<span>${safe(t) || " "}</span>`;
            return t.includes(plain(key)) ? `<mark>${s}</mark>` : s;
          })
          .join("");
      return `<figure class="code" data-file="${file}" data-from="${from}" data-lines="${lines}" data-key="${key}"><pre><code>${body}</code></pre><figcaption><a href="https://github.com/nolanyang27/lull/blob/main/${file}#L${start + 1}-L${start + +lines}">${file}, line ${start + 1}</a></figcaption></figure>`;
    },
  );
}
if (process.argv[1] === at("tools/quote.mjs").pathname) {
  const page = at("web/index.html");
  fs.writeFileSync(page, quote(fs.readFileSync(page, "utf8")));
}
