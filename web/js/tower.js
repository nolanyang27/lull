// The real video from the tower at Duck: unpacks four minutes of it and scores a reading against the survey.
import { features, BANDS, CHANNELS } from "./read.js";
export const TALL = 96,
  WIDE = 200,
  LONG = 512; // frames, two a second

/** Undoes sim/duck_live.py: gzip, then each pixel's values as steps from the one before. */
export async function unpack(stream) {
  const steps = new Uint8Array(await new Response(stream.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()),
    film = new Uint8Array(steps.length),
    p = TALL * WIDE;
  for (let n = 0; n < p; n++)
    for (let t = 0, v = 0; t < LONG; t++) film[t * p + n] = v = (v + steps[n * LONG + t]) & 255;
  return film;
}
/** The same features for the beach's mirror image. */
function mirror(feat) {
  const p = TALL * WIDE,
    out = new Float32Array(feat.length);
  for (let c = 0; c < CHANNELS; c++) {
    const kind = (c / BANDS) | 0, // 3 and 4 compare a pixel with the one beside it, which is now on its other side
      beside = kind === 3 || kind === 4;
    for (let i = 0; i < TALL; i++)
      for (let j = 0; j < WIDE; j++) {
        const from = WIDE - 1 - j - (beside ? 1 : 0);
        if (from >= 0) out[c * p + i * WIDE + j] = feat[c * p + i * WIDE + from] * (kind === 4 ? -1 : 1);
      }
  }
  return out;
}
/** Reads the film with the same code as the simulated beaches, on a bigger grid, straight and mirrored. */
export function readFilm(film, reader) {
  const p = TALL * WIDE,
    feat = features({ video: Float32Array.from(film, (v) => v / 255), frames: LONG }, TALL, WIDE);
  for (let n = 0; n < p; n++) {
    let any = 0;
    for (let t = 0; t < LONG && !any; t++) any = film[t * p + n];
    if (!any) for (let c = 0; c < CHANNELS; c++) feat[c * p + n] = 0; // no camera saw this spot
  }
  const a = reader.run(feat, TALL, WIDE).depth,
    b = reader.run(mirror(feat), TALL, WIDE).depth;
  return a.map((v, n) => (v + b[((n / WIDE) | 0) * WIDE + WIDE - 1 - (n % WIDE)]) / 2);
}
/** Average distance from the survey, at the points where the standard method has an answer too. */
export function score(depth, points) {
  let sum = 0;
  for (const [i, j, real] of points) {
    const a = Math.min(TALL - 2, i | 0),
      b = Math.min(WIDE - 2, j | 0),
      u = i - a,
      v = j - b,
      n = a * WIDE + b;
    const read = (depth[n] * (1 - v) + depth[n + 1] * v) * (1 - u) + (depth[n + WIDE] * (1 - v) + depth[n + WIDE + 1] * v) * u;
    sum += Math.abs(read - real);
  }
  return sum / points.length;
}
