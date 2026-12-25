// Off the main thread: fetches four minutes of the tower's video at a time and reads them.
import { Reader } from "./read.js";
import { unpack, readFilm } from "./tower.js";
const get = async (p) => {
  const r = await fetch(new URL("../" + p, import.meta.url));
  if (!r.ok) throw new Error(`${p}: ${r.status}`);
  return r;
};
const reader = Promise.all([
  get("net.wasm").then((r) => r.arrayBuffer()),
  get("data/net.bin").then((r) => r.arrayBuffer()),
  get("data/net.json").then((r) => r.json()),
]).then((all) => Reader.load(...all));
let last = Promise.resolve();
onmessage = ({ data: k }) =>
  (last = last.then(async () => {
    try {
      if (k.film) { // somebody's own film, already laid flat
        const { depth, rolling } = readFilm(k.film, await reader, k.tall, k.wide, k.frames);
        return postMessage({ depth, rolling }, [depth.buffer]);
      }
      const film = await unpack((await get(`data/duck/video${k}.bin`)).body);
      postMessage({ k, film });
      const net = await reader,
        t = performance.now(),
        { depth } = readFilm(film, net);
      postMessage({ k, depth, ms: performance.now() - t }, [depth.buffer]);
    } catch (e) {
      postMessage({ k, error: String(e) });
    }
  }));
