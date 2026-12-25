# Lull

Lull reads the seabed from the waves. It takes two minutes of video of the sea and works out how deep the water is and where it is flowing, without ever seeing the bottom.

**Try it: [lull-rips.vercel.app](https://lull-rips.vercel.app)**

![Four views from the page: Lull's reading drawn over the true seabed, a column of film where the waves slow down, a calm and a rough day at Duck with outflow in red, and depths painted back onto a slanted view](docs/lull.jpg)

The page opens with one question, where would you swim? Click the water and the simulated current carries you. Then it lifts the water off and goes through the algorithm in order, with live data and the code for each step:

1. **Sea.** A wave model makes a beach where the answer is known (`sim/surf.c`).
2. **Film.** A pretend camera films it: 40 pixels across, two frames a second, no depth anywhere (`Camera` in `web/js/read.js`).
3. **Waves.** A Fourier transform splits each pixel's flicker into ten groups of waves (`features`).
4. **Timing.** Waves slow down in shallow water. Comparing neighbouring pixels gives the delay, the delay gives the speed, and the speed gives a rough depth (`textbook`).
5. **Network.** On the page's beach that formula alone is off by about 75 cm, or 41 cm if each pixel's timing is averaged with its neighbours'. A small U-Net weighs all the timings together and gets to about 8 cm (`Reader`).
6. **Answer.** The seabed and the rips it read are drawn over the true sand. Move the gap in the sandbar, or switch to the real seabed off Duck, the Dutch Sand Motor or Hawaii's Banzai Pipeline, and it starts again.

A last view paints the reading on the water as a lifeguard might see it. That one is a mock-up.

This matters because a gap in a sandbar is one common way to get a rip current, and most people on the beach can't recognise one. The network was trained only on simulated waves: 2,420 random beaches, and 500 pieces of real seabed from five coasts. We then tried it on 294 pieces of real seabed from three other coasts, again with simulated waves, and on tower video of a real beach that had been surveyed on the same day. The page reads that video too, live, and it will try a clip of your own: mark a rectangle of sea on it, say how big it is, and the depths are painted back on the picture. The rest shows the network learning, all 294 maps, and four years of real sand moving in 3D.

Everything runs in the browser. There is no server and no build step.

## Run it

```
npm start          # serves web/ on http://localhost:8000
npm test           # wave physics, and the page's network against PyTorch (about two minutes)
```

`npm start` uses Python's built-in file server. Any static server works.

## How it works

**The sea** (`sim/surf.c`). An extended Boussinesq model based on Madsen and Sørensen (1992) on a 2.5 m grid: WENO reconstruction, an HLL Riemann solver, third-order Runge-Kutta steps, wetting and drying after Audusse et al. (2004), and an eddy viscosity for breaking waves in the spirit of Kennedy et al. (2000). Nothing in the solver mentions a rip. Currents form wherever the bar is lower than its surroundings, and a test checks that filling the gap in weakens the one that was there. The camera sees the solver's own foam. The foam in the page's 3D view is a separate drawing aid: it is thick where waves have kept breaking over the last few minutes, faint where they seldom do, and fades over 15 seconds (`linger` in `web/js/model.js`). The same file is compiled to WebAssembly for the page and to a shared library for making training data.

**The camera** (`sim/beach.py`, `web/js/read.js`). A pretend camera turns the slope and foam of the water into brightness, with random position, light, contrast and noise. The network never sees the height of the water.

**The features** (`sim/features.py`). For ten bands of wave period between about 5 and 18 seconds, Lull takes the power at each pixel and the cross-spectrum with its neighbours. The angle of the cross-spectrum says how fast waves are moving, and waves slow down as the water gets shallower.

**The network** (`sim/net.py`). A small U-Net with 1,481,248 weights. It outputs depth, an uncertainty, and the current along and across the beach. The page runs it with a hand-written WebAssembly kernel (`sim/net.c`), which a test compares with PyTorch.

**The training seabeds** (`sim/beach.py`, `sim/coasts.py`). Most are random: a slope, up to three bars, and gaps in them. The other 500 are cut from public models of real coasts: rocky China Rock in California, Saco Bay in Maine, the inlet at Port Canaveral in Florida, the Dutch island of Terschelling, and Boscombe in England. Adding them, and making the network larger, brought the error on the real test seabeds from 26 cm to 22, and at Pipeline from 72 to 34.

## Results

**On 260 simulated beaches kept out of training** (780 clips), the average depth error is 16 cm. Guessing from the distance to the waterline, with no video, gives 74 cm. Of the 330 clips with a rip (0.3 m/s or more over 25 by 30 m), 98% were flagged (Lull reading 0.15 m/s or more), and so were 4% of the 237 clips where the real current stayed under 0.15 m/s. 213 clips fell in between and are left out of those two numbers. Half of the rips were placed within 11 m of the strongest outflow, and 62% within 30 m. The current is rougher than the depth: its error is 0.06 m/s where a typical current is 0.09 m/s (both root mean squares).

**On 294 pieces of real seabed under simulated waves**, the average depth error is 22 cm, and 71 cm for a guess with no video. They come from 71 published surveys of three coasts (one of Duck's 39 had bad soundings). Each piece was turned to face the sea, cut to 400 by 440 m, capped at 7.2 m deep, blended at the sides because the model repeats, and filmed under one random sea. None were used in training. Neighbouring pieces and dates look alike, so this is a wide test and not 294 independent beaches.

| Coast | Surveys | Pieces | Lull | No video | Lull, to 4 m deep |
|---|---|---|---|---|---|
| Duck, North Carolina | 38 | 67 | 18 cm | 57 cm | 15 cm |
| Sand Motor, the Netherlands (50 m grid) | 32 | 221 | 23 cm | 71 cm | 15 cm |
| Banzai Pipeline, Hawaii | 1 | 6 | 34 cm | 235 cm | 12 cm |

**On real video from Duck, 16 November 2015** (1,416 grid points, compared with a survey from the same day; Lull reads the video in clips of about four minutes, each one straight and mirrored, and averages them):

| Average error | All depths | 0.5 to 2 m | 2 to 4 m | 4 to 7 m |
|---|---|---|---|---|
| Lull | 29 cm | 24 cm | 23 cm | 34 cm |
| cBathy, the standard method | 27 cm | 61 cm | 19 cm | 26 cm |
| No video, average simulated profile from the waterline | 56 cm | 48 cm | 66 cm | 52 cm |

The page reads the same video live, the same way. After the first four minutes it is off by 33 cm, and after all of them by 29 cm. A test checks that the browser's code gets PyTorch's score. With only two minutes, read once, the error is 29 to 41 cm depending on which two.

cBathy is better overall, and this is its answer from one recording, without the averaging over days it is designed for. Lull is closer in the shallowest water, though that column is only 144 points. Restricted to the 128 where cBathy trusts itself (its error estimate is under 0.5 m), the shallow errors are 24 cm and 50 cm.

This was not a blind test. Early versions did badly at Duck, and comparing its video with the simulated ones showed why: our waves came from too few directions, our cameras were too clean, and a 17-minute recording is smoother than the 2 to 4 minute clips used in training. All three were changed. The network was never trained on Duck.

The toolbox has a second recording, from 18 November. Lull does worse on it: 69 cm, mostly by reading the deeper water as too shallow. That is worse than the 57 cm from a guess with no video. The only survey to compare with was two days old by then, so some of that may be sand that moved.

Lull also reads currents from both recordings (`sim/duck_flow.py`), over the kilometre shown on the page and in stretches of two minutes. Over the calm sea of the 16th the fastest outflow was 0.06 to 0.11 m/s, and none of the eight stretches reached the 0.15 m/s that counts as a flag. In the rough surf of the 18th it was 0.38 to 0.62 m/s, and all eight did. Nobody measured the currents, so this says it stays quiet over a quiet sea, and not that the rips it reads are where it says.

For scale: Duck was surveyed 39 times from May 2015 to April 2019. On the ground used in the video test, two surveys made 60 to 100 days apart differ by 36 cm on average (43 pairs), and 80% of the surf zone stood more than two metres higher in one survey than in another over the four years (`sim/years.py`).

## Scope

- Lull is a teaching tool and an experiment. It doesn't say whether a beach is safe.
- The depth score that counts is one beach on one calm day. The current estimate has only been scored against simulations, because nobody measured the currents at Duck.
- Reading your own clip is an experiment. The only real camera it has been checked on is Duck's. Two minutes of it, redrawn as a single slanted view, came through the whole tool about 30 cm off. Read straight from above, eight stretches of the same rectangle gave 20 to 42 cm, 26 on average. It needs a still camera and a rectangle of known size: get the size out to sea 10% wrong and the depths come out 15 to 20% wrong. When it can't find waves coming in, it gives no answer.
- The Sand Motor surveys come on a 50 m grid, so small bars and gaps there are smoothed away.
- The wave model ignores wind, tides that change during a run, and sand that moves.

## Train it again

```
python3 sim/generate.py SIMS 1 20            # 20 beaches into SIMS/00001.npz; run many seeds
python3 sim/coasts.py COASTS_DATA COASTS 1000 20  # 20 pieces of real coast; seeds 1000 to 1024 make 500
WIDTHS=32,56,88 python3 sim/train.py SIMS small.pt 24000
RATE=1e-3 python3 sim/train.py SIMS net.pt 14000 small.pt COASTS   # widen the small one and go on
CBATHY=/path/to/cBathy-Toolbox python3 sim/test_duck.py net.pt
cd sim && python3 results.py ../net.pt SIMS COASTS && python3 export.py ../net.pt
cd .. && node tools/start.mjs && node tools/numbers.mjs && python3 tools/readme.py
```

The real seabeds need a folder `SURVEYS` with `cbathy` (the [cBathy Toolbox](https://github.com/Coastal-Imaging-Research-Network/cBathy-Toolbox)), `aeolis-models` ([openearth/aeolis-models](https://github.com/openearth/aeolis-models)) and `pipe` ([Alerovere/XBeach_BanzaiPipeline](https://github.com/Alerovere/XBeach_BanzaiPipeline)):

```
cd sim
python3 test_real.py SURVEYS real.npz                   # waves and a film for each piece, about 14 s a piece
python3 real_score.py ../net.pt SIMS SURVEYS real.npz   # the scores, into web/data/real.json
python3 atlas.py SIMS COASTS real_each.npz                     # the walls of small maps
python3 years.py SURVEYS                                # how the sand moved between surveys
python3 places.py SURVEYS                               # the three beaches you can visit
CBATHY=SURVEYS/cbathy python3 duck_live.py ../net.pt    # the Duck video, packed for the browser
CBATHY=SURVEYS/cbathy python3 duck_flow.py ../net.pt    # the currents it reads there, on both days
CBATHY=SURVEYS/cbathy python3 duck_drone.py ../web/data/sample ../net.pt  # the sample clip for the page's own-video tool
WIDTHS=32,56,88 python3 learning.py SIMS learn.npz real.npz 58 216 293  # the replay of the network learning
```

`COASTS_DATA` needs `BENCHMARK_FUNWAVE` ([fengyanshi/BENCHMARK_FUNWAVE](https://github.com/fengyanshi/BENCHMARK_FUNWAVE)), `CoastalHydrodynamics` ([Alerovere/CoastalHydrodynamics](https://github.com/Alerovere/CoastalHydrodynamics)), `nerdalize` ([nerdalize/examples](https://github.com/nerdalize/examples)) and `MLMC_XBeach` ([mc4117/MLMC_XBeach](https://github.com/mc4117/MLMC_XBeach)).

You need NumPy, SciPy, PyTorch, h5py and a C compiler. The Duck data comes from the [cBathy Toolbox](https://github.com/Coastal-Imaging-Research-Network/cBathy-Toolbox). Only what the page shows is copied here, in `web/data`: small maps, a photo, and the video resampled to Lull's grid. `build.sh` rebuilds the WebAssembly, `tools/quote.mjs` copies the code shown on the page out of the source files, and `tools/film` makes the video.

## Sources

- Madsen, P. A. and Sørensen, O. R. (1992). A new form of the Boussinesq equations with improved linear dispersion characteristics, part 2. *Coastal Engineering* 18.
- Kennedy, A. B. et al. (2000). Boussinesq modeling of wave transformation, breaking, and runup, I: 1D. *Journal of Waterway, Port, Coastal, and Ocean Engineering* 126.
- Audusse, E. et al. (2004). A fast and stable well-balanced scheme with hydrostatic reconstruction for shallow water flows. *SIAM Journal on Scientific Computing* 25.
- Holman, R., Plant, N. and Holland, T. (2013). cBathy: A robust algorithm for estimating nearshore bathymetry. *JGR Oceans* 118.
- Hoonhout, B. and de Vries, S. (2016). A process-based model for aeolian sediment transport and spatiotemporal varying sediment availability. *JGR Earth Surface* 121. Source of the AeoLiS models.
- Pitman, S. J. et al. (2021). *Natural Hazards and Earth System Sciences* 21. 22% of 132 beachgoers could find the rip.
- Brannstrom, C. et al. (2014). *Natural Hazards*. 13% of 392 beachgoers in Texas.
- Brewster, B. C. et al. (2019). *Natural Hazards and Earth System Sciences* 19. US rip current deaths.

## Credits

Built for GenHacks 2026 by Nolan Yang. The video, survey and cBathy output are from the CIRN cBathy Toolbox (GPL-3.0), collected at the US Army Corps of Engineers Field Research Facility in Duck, North Carolina; the files derived from them in `web/data` (`duck.jpg`, `duck/`, `sample/`, `duck-years.bin`, `results.json`) stay under that licence. The Sand Motor maps come from [aeolis-models](https://github.com/openearth/aeolis-models) (GPL-2.0), after surveys by [De Zeeuw, De Schipper and De Vries](https://data.4tu.nl/datasets/6d825c3a-3b05-42db-8375-12f802904ae5). The Banzai Pipeline seabed comes from [Alessio Rovere's XBeach model](https://github.com/Alerovere/XBeach_BanzaiPipeline) (GPL-3.0), made from [University of Hawaii data](http://www.soest.hawaii.edu/hmrg/multibeam/bathymetry.php). The real training seabeds come from the four repositories listed under *Train it again*. Files derived from the Sand Motor and Pipeline data (`sandmotor*`, `pipeline*`, and the parts of `real*` and `learning.bin` that show them) stay under their licences. Everything else is MIT. The page uses [three.js](https://threejs.org) (MIT) and [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (OFL).
