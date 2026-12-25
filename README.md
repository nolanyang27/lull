# Lull

Lull shows you a rip current from the inside, then tries to find one from the surface.

Open the page and you are standing on a beach. Two patches of white water, a calm strip between them, and one question: where would you swim? Tap the calm strip and the water carries you out to sea. The sea then turns to glass, and you can see why: waves push water over a sandbar, and it drains back out through the gap.

The second half is about the seabed. A rip is shaped by sand nobody on the beach can see. Lull films its own sea twice a second, measures how each wave travels between pixels, and passes that to a neural network that estimates the depth and the current. The network was trained only on simulated beaches. We then tested it on tower video of a real beach that had been surveyed on the same day.

Everything runs in the browser. There is no server and no build step.

## Run it

```
npm start          # serves web/ on http://localhost:8000
npm test           # wave physics, and the page's network against PyTorch
```

`npm start` uses Python's built-in file server. Any static server works.

## How it works

**The sea** (`sim/surf.c`). An extended Boussinesq model (Madsen and Sørensen, 1992) on a 2.5 m grid: WENO reconstruction, an HLL Riemann solver, third-order Runge-Kutta steps, wetting and drying after Audusse et al. (2004), and an eddy viscosity for breaking waves in the spirit of Kennedy et al. (2000). Nothing in the code mentions a rip. One appears when the bar has a gap, and a test checks that none appears when it does not. The same file is compiled to WebAssembly for the page and to a shared library for making training data.

**The camera** (`sim/beach.py`, `web/js/read.js`). A pretend camera turns the slope and foam of the water into brightness, with random position, light, contrast and noise. The network never sees the height of the water.

**The features** (`sim/features.py`). For ten bands of wave period between about 5 and 17 seconds, Lull takes the power at each pixel and the cross-spectrum with its neighbours. The angle of the cross-spectrum says how fast waves are moving, and waves slow down as the water gets shallower.

**The network** (`sim/net.py`). A small U-Net with 659,372 weights. It outputs depth, an uncertainty, and the current along and across the beach. The page runs it with a hand-written WebAssembly kernel (`sim/net.c`), which a test compares with PyTorch.

## Results

RESULTS

## What it cannot do

- It cannot tell you that a beach is safe. It is a teaching tool and an experiment.
- The real test is one beach on one calm day with no visible rip. It checks the seabed. The current estimate has only been checked against simulations.
- The wave model ignores wind, tides that change during a run, and sand that moves.
- Swimmers in the escape scene are points moving at a fixed speed. They show how the current acts, and say nothing about survival rates.

## Train it again

```
python3 sim/generate.py SIMS 1 20            # 20 beaches into SIMS/00001.npz; run many seeds
python3 sim/train.py SIMS net.pt 40000
CBATHY=/path/to/cBathy-Toolbox python3 sim/test_duck.py net.pt
cd sim && python3 results.py ../net.pt SIMS && python3 export.py ../net.pt
```

You need NumPy, SciPy, PyTorch, h5py and a C compiler. The Duck data comes from the [cBathy Toolbox](https://github.com/Coastal-Imaging-Research-Network/cBathy-Toolbox) and is not copied here, apart from the small maps and the photo in `web/data`. `build.sh` rebuilds the WebAssembly, and `tools/film` renders the video.

## Sources

- Madsen, P. A. and Sørensen, O. R. (1992). A new form of the Boussinesq equations with improved linear dispersion characteristics, part 2. *Coastal Engineering* 18.
- Kennedy, A. B. et al. (2000). Boussinesq modeling of wave transformation, breaking, and runup, I: 1D. *Journal of Waterway, Port, Coastal, and Ocean Engineering* 126.
- Audusse, E. et al. (2004). A fast and stable well-balanced scheme with hydrostatic reconstruction for shallow water flows. *SIAM Journal on Scientific Computing* 25.
- Holman, R., Plant, N. and Holland, T. (2013). cBathy: A robust algorithm for estimating nearshore bathymetry. *JGR Oceans* 118.
- Pitman, S. J. et al. (2021). *Natural Hazards and Earth System Sciences* 21. 22% of 132 beachgoers could find the rip.
- Brannstrom, C. et al. (2014). *Natural Hazards*. 13% of 392 beachgoers in Texas.
- Brewster, B. C. et al. (2019). *Natural Hazards and Earth System Sciences* 19. US rip current deaths.

## Credits

Built for GenHacks 2026 by Nolan Yang, with Claude Code writing most of the code. The video, survey and cBathy output are from the CIRN cBathy Toolbox (GPL-3.0), collected at the US Army Corps of Engineers Field Research Facility in Duck, North Carolina; the files derived from them in `web/data` (`duck.jpg`, `results.json`) stay under that licence. Everything else is MIT. The page uses [three.js](https://threejs.org) (MIT) and [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (OFL).
