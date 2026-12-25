// The colours of water depth on the maps that have to be compared by eye.
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
export const RAMP = [
  [0, [245, 196, 128]],
  [0.8, [226, 190, 130]],
  [1.7, [120, 178, 150]],
  [2.8, [44, 140, 150]],
  [4.2, [28, 92, 132]],
  [5.6, [20, 50, 96]],
  [7, [9, 18, 44]],
];
export const colour = (h) => {
  if (h < 0) return [122, 92, 62];
  const k = Math.max(1, RAMP.findIndex(([d]) => d > h)),
    [a, from] = RAMP[k - 1],
    [b, to] = RAMP[k];
  return h >= 7 ? RAMP[6][1] : mix(from, to, (h - a) / (b - a));
};
