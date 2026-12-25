// The real video from the tower at Duck: unpacks two minutes of it and scores a reading against the survey.
import { features, SEG, CHANNELS } from "./read.js";
export const TALL = 96,
  WIDE = 200;

/** Undoes sim/duck_live.py: gzip, then each pixel's values as steps from the one before. */
export async function unpack(stream) {
  const steps = new Uint8Array(await new Response(stream.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()),
    film = new Uint8Array(steps.length),
    p = TALL * WIDE;
  for (let n = 0; n < p; n++)
    for (let t = 0, v = 0; t < SEG; t++) film[t * p + n] = v = (v + steps[n * SEG + t]) & 255;
  return film;
}
/** Reads the film with the same code as the simulated beaches, on a bigger grid. */
export function readFilm(film, reader) {
  const p = TALL * WIDE,
    feat = features({ video: Float32Array.from(film, (v) => v / 255), frames: SEG }, TALL, WIDE);
  for (let n = 0; n < p; n++) {
    let any = 0;
    for (let t = 0; t < SEG && !any; t++) any = film[t * p + n];
    if (!any) for (let c = 0; c < CHANNELS; c++) feat[c * p + n] = 0; // no camera saw this spot
  }
  return reader.run(feat, TALL, WIDE).depth;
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
