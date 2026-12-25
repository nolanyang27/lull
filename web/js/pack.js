// How a beach is stored: its sand and the state of its sea in one file, two minutes of film in another.
// Neighbouring numbers are nearly the same, so only the differences are kept, which halves the download and loses nothing.
import { N, M } from "./beach.js";
import { ROWS, COLS } from "./read.js";

const P = N * M,
  FIELDS = 8, // the sand, then the seven fields of the simulation
  HEAD = FIELDS * 4;

/** Sand in millimetres and the fields as 16-bit numbers in; bytes ready to be compressed out. */
export function packSea(bed, state, { time, scale }) {
  const all = new Int16Array(FIELDS * P);
  all.set(bed);
  all.set(state, P);
  const out = new Uint8Array(HEAD + 2 * all.length);
  new Float32Array(out.buffer, 0, FIELDS).set([time, ...scale]);
  for (let f = 0, n = 0; f < FIELDS; f++)
    for (let i = 0; i < N; i++)
      for (let j = 0; j < M; j++, n++) {
        const up = i ? all[n - M] : 0,
          left = j ? all[n - 1] : 0,
          both = i && j ? all[n - M - 1] : 0,
          d = all[n] - up - left + both;
        out[HEAD + n] = d;
        out[HEAD + all.length + n] = d >> 8;
      }
  return out;
}
export function openSea(bytes) {
  const [time, ...scale] = new Float32Array(bytes.slice(0, HEAD).buffer),
    all = new Int16Array(FIELDS * P),
    high = HEAD + all.length;
  for (let f = 0, n = 0; f < FIELDS; f++)
    for (let i = 0; i < N; i++)
      for (let j = 0; j < M; j++, n++)
        all[n] = (bytes[HEAD + n] | (bytes[high + n] << 8)) + (i ? all[n - M] : 0) + (j ? all[n - 1] : 0) - (i && j ? all[n - M - 1] : 0);
  return { bed: Float32Array.from(all.subarray(0, P), (v) => v / 1000), state: all.slice(P), info: { time, scale } };
}

/** The film: each pixel as its change from the frame before. */
export function packFilm(video) {
  return video.map((v, n) => v - (n < ROWS * COLS ? 0 : video[n - ROWS * COLS]));
}
export function openFilm(bytes) {
  const out = bytes.slice();
  for (let n = ROWS * COLS; n < out.length; n++) out[n] += out[n - ROWS * COLS];
  return out;
}

export async function unzip(buffer) {
  return new Uint8Array(await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
