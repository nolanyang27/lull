// The weather, light, water and sand of each beach. Colours are linear light, before the film curve in shaders.js.
// Duck's sand and water follow the photo its research tower took on November 16, 2015. The rest is drawn from
// descriptions: murky water and blown sand on the Dutch coast, golden sand, reef and turquoise water at Pipeline.
const practice = {
  // a clear evening
  sun: [-0.7, 0.22, -0.68],
  low: [0.8, 0.44, 0.25], // the sky at the horizon, a little higher, and overhead
  mid: [0.24, 0.33, 0.42],
  top: [0.03, 0.075, 0.14],
  glow: [1, 0.62, 0.32],
  disc: 9, // how bright the sun itself is
  cloud: [0.12, 0.06, 0.035], // what a cloud adds, how much sky it lets through, and where clouds begin and end
  veil: 1.05,
  cover: [0.48, 0.8, 0.6],
  base: 0.015, // how low over the horizon they start
  haze: 2300, // how far you can see, in metres
  light: [1.8225, 1.188, 0.702], // on the sand: from the sun, and from the sky
  shade: [0.24, 0.3, 0.38],
  sandA: [0.7, 0.565, 0.415],
  sandB: [0.6, 0.47, 0.335],
  wet: [0.235, 0.175, 0.125],
  under: [0.5, 0.385, 0.255], // the bottom, seen through the water
  grass: [0.19, 0.2, 0.115],
  absorb: [0.62, 0.21, 0.19], // how fast the water swallows red, green and blue
  clear: 7, // the longest path through the water that still shows the bottom
  body: [0.018, 0.105, 0.118],
  murk: [0.17, 0.235, 0.2],
  crest: [0.05, 0.23, 0.185],
  glint: [1.1, 0.858, 0.572],
  foam: [0.96, 0.9, 0.84],
  grain: 0.16,
  shells: 0,
  reef: 0,
  blow: 0,
  rain: 0,
  cutA: [0.86, 0.62, 0.36], // the cut-out block, from the shallows to the deep
  cutB: [0.1, 0.27, 0.3],
  cutC: [0.018, 0.06, 0.085],
  side: [0.11, 0.085, 0.06],
};
export const LOOKS = {
  practice,
  duck: {
    // a cold, bright November morning
    ...practice,
    sun: [0.5, 0.42, -0.75],
    low: [0.74, 0.72, 0.66],
    mid: [0.4, 0.5, 0.58],
    top: [0.13, 0.235, 0.36],
    glow: [0.75, 0.7, 0.6],
    disc: 5,
    cloud: [0.42, 0.42, 0.42],
    veil: 0.7,
    cover: [0.36, 0.78, 0.8],
    haze: 1500,
    light: [1.5, 1.3, 1.05],
    shade: [0.34, 0.39, 0.45],
    sandA: [0.56, 0.345, 0.19],
    sandB: [0.43, 0.255, 0.13],
    wet: [0.15, 0.1, 0.065],
    under: [0.28, 0.185, 0.1],
    grass: [0.15, 0.1, 0.055],
    absorb: [0.6, 0.36, 0.42],
    body: [0.036, 0.068, 0.06],
    murk: [0.17, 0.18, 0.14],
    crest: [0.06, 0.15, 0.11],
    glint: [0.9, 0.85, 0.75],
    foam: [0.95, 0.94, 0.9],
    grain: 0.42,
    shells: 0.35,
    cutA: [0.84, 0.5, 0.24],
    cutB: [0.13, 0.23, 0.2],
    cutC: [0.025, 0.055, 0.055],
    side: [0.125, 0.08, 0.045],
  },
  sandmotor: {
    // a wet and windy December day
    ...practice,
    sun: [-0.35, 0.62, -0.7],
    low: [0.33, 0.355, 0.36],
    mid: [0.23, 0.255, 0.27],
    top: [0.13, 0.15, 0.165],
    glow: [0.08, 0.085, 0.085],
    disc: 0,
    cloud: [0.015, 0.018, 0.02],
    veil: 0.5,
    cover: [0.3, 0.72, 0.95],
    haze: 620,
    light: [0.24, 0.25, 0.25],
    shade: [0.46, 0.5, 0.53],
    sandA: [0.6, 0.55, 0.45],
    sandB: [0.47, 0.43, 0.35],
    wet: [0.23, 0.21, 0.175],
    under: [0.3, 0.27, 0.2],
    grass: [0.15, 0.19, 0.1],
    absorb: [0.95, 0.75, 0.9],
    body: [0.085, 0.1, 0.078],
    murk: [0.19, 0.19, 0.15],
    crest: [0.03, 0.05, 0.035],
    glint: [0.05, 0.05, 0.05],
    foam: [0.74, 0.76, 0.74],
    grain: 0.25,
    shells: 1,
    blow: 1,
    rain: 1,
    cutA: [0.66, 0.6, 0.47],
    cutB: [0.2, 0.25, 0.22],
    cutC: [0.045, 0.06, 0.06],
    side: [0.09, 0.085, 0.075],
  },
  pipeline: {
    // midday sun and trade-wind clouds
    ...practice,
    sun: [-0.42, 0.78, -0.46],
    low: [0.56, 0.76, 0.9],
    mid: [0.16, 0.42, 0.82],
    top: [0.03, 0.14, 0.46],
    glow: [0.4, 0.38, 0.32],
    disc: 9,
    cloud: [1.05, 1.06, 1.08],
    veil: 0.12,
    cover: [0.47, 0.6, 0.95],
    base: 0.004,
    haze: 4200,
    light: [1.75, 1.6, 1.35],
    shade: [0.32, 0.42, 0.55],
    sandA: [0.84, 0.7, 0.47],
    sandB: [0.75, 0.6, 0.38],
    wet: [0.42, 0.31, 0.18],
    under: [0.66, 0.58, 0.4],
    grass: [0.075, 0.2, 0.05],
    absorb: [0.42, 0.075, 0.06],
    clear: 24,
    body: [0.006, 0.1, 0.2],
    murk: [0.16, 0.33, 0.36],
    crest: [0.03, 0.34, 0.33],
    glint: [1.2, 1.15, 1],
    foam: [1.05, 1.06, 1.06],
    grain: 0.3,
    shells: 0.2,
    reef: 1,
    cutA: [0.9, 0.74, 0.48],
    cutB: [0.03, 0.36, 0.38],
    cutC: [0.01, 0.07, 0.15],
    side: [0.12, 0.105, 0.085],
  },
};
const name = (k) => `l${k[0].toUpperCase()}${k.slice(1)}`;
/** The declarations that go into every shader, and the uniforms that go with them. */
export const declared = Object.entries(practice)
  .filter(([k]) => k !== "sun")
  .map(([k, v]) => `uniform ${v.length ? "vec3" : "float"} ${name(k)};`)
  .join("\n");
export const uniform = name;
