// The beaches you can visit. The first is ours; the other three are real surveyed seabeds, with waves we chose.
// calm and white are places to float, in metres from the edge of the grid.
export const PLACES = {
  practice: {
    name: "Practice beach",
    short: "Made up, with a gap you can move",
    when: "Made up, simulated waves",
    hello: "Back on the practice beach.",
    about: "",
  },
  duck: {
    name: "Duck",
    short: "North Carolina",
    when: "Real seabed, simulated waves",
    hello: "This is the sand off Duck as it was on December 13, 2018. Tap the water to swim.",
    about: "Duck, North Carolina, as the US Army Corps of Engineers surveyed it on December 13, 2018. The rip runs out through a gap in the sandbar. Lull finds it, and also reads a weaker one that isn’t there.",
    calm: [380, 87],
    white: [355, 200],
    sea: { height: 1.4, period: 10 },
  },
  sandmotor: {
    name: "Sand Motor",
    short: "The Netherlands",
    when: "Real seabed, simulated waves",
    hello: "This is the edge of the Sand Motor as it was on July 2, 2014. Tap the water to swim.",
    about: "One side of the Sand Motor, a hook of sand the Dutch built in 2011, as surveyed on July 2, 2014. Water drains off a wide shallow shelf.",
    calm: [385, 385],
    white: [375, 300],
    sea: { height: 1.3, period: 8 },
  },
  pipeline: {
    name: "Banzai Pipeline",
    short: "Oahu, Hawaii",
    when: "Real seabed, simulated waves",
    hello: "This is the seabed at Pipeline, mapped by the University of Hawaii. Tap the water to swim.",
    about: "Ehukai Beach on Oahu, where the Banzai Pipeline breaks, from University of Hawaii surveys. The seabed drops off so quickly that this is Lull’s hardest coast.",
    calm: [385, 170],
    white: [380, 290],
    sea: { height: 1.7, period: 13 },
  },
};
