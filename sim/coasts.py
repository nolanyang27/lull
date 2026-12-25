"""Real seabeds to train on, from five coasts that none of the tests use.

    python3 coasts.py DATA OUT SEED COUNT       COUNT pieces of coast SEED % 5, each under its own simulated sea

DATA holds copies of the public models listed in the README. Duck, the Sand Motor and Pipeline are left out on purpose:
they are what the network is tested on."""
import sys
import numpy as np
from scipy.interpolate import LinearNDInterpolator, RegularGridInterpolator
from scipy.ndimage import gaussian_filter
import generate, real

PLACES = ("chinarock", "saco", "canaveral", "terschelling", "boscombe")
read = lambda path: np.array(open(path).read().split(), np.float32)


def even(z, step):
    """A height map on an even grid, sea on the left."""
    x, y = np.arange(z.shape[1]) * step, np.arange(z.shape[0]) * step
    return x, y, z


def curved(folder, wide):
    """An XBeach grid, put on an even 5 m one."""
    x, y, z = (read(f"{folder}/{f}").reshape(-1, wide).astype(float) for f in ("x.grd", "y.grd", "bed.dep"))
    x, y = x - x.min(), y - y.min()
    X, Y = np.arange(0, x.max(), 5), np.arange(0, y.max(), 5)
    return X, Y, LinearNDInterpolator(np.c_[x.ravel(), y.ravel()], z.ravel())(*np.meshgrid(X, Y))


def coast(data, place):
    """x, y and metres above the datum. Rows run along y."""
    if place == "chinarock":        # Monterey Peninsula, California: rock, from the ROXSI experiment. The far end is filled in, so leave it
        return even(-read(f"{data}/BENCHMARK_FUNWAVE/ROXSI/chinarock_nocoh/depth_1728x1440_1m.txt").reshape(1440, 1728)[:1180], 1.0)
    if place == "saco":             # Saco Bay, Maine
        return even(-read(f"{data}/BENCHMARK_FUNWAVE/SacoBay/saco_1/depth_2m_1750x2276.txt").reshape(2276, 1750), 2.0)
    if place == "canaveral":        # both sides of the inlet at Port Canaveral, Florida, turned over so the sea is on the left
        x, y, z = curved(f"{data}/CoastalHydrodynamics/XBeach_setup/Model", 249)
        return x, y, z[:, ::-1]
    if place == "terschelling":     # a Dutch barrier island with two bars
        return curved(f"{data}/nerdalize/xbeach", 307)
    return curved(f"{data}/MLMC_XBeach/boscombe_files", 142)      # Bournemouth, England


class Coast:
    def __init__(self, data, place):
        self.x, self.y, z = coast(data, place)
        self.z = z
        self.f = RegularGridInterpolator((self.y, self.x), z, bounds_error=False)
        step = self.x[1] - self.x[0]
        blur = gaussian_filter(np.nan_to_num(z, nan=5.0), 60 / step)     # which way is the sea, ignoring rocks and bars
        self.slope = [RegularGridInterpolator((self.y, self.x), -g, bounds_error=False) for g in np.gradient(blur, step)[::-1]]

    def piece(self, rng):
        """A random 320 m of it, at a random tide, facing the sea give or take a few degrees. None if it doesn't fit."""
        tide = rng.uniform(-1, 1)
        j = rng.integers(len(self.y))
        up = self.z[j] - tide
        k = np.where((up[:-1] < 0) & (up[1:] >= 0))[0]
        if not len(k):
            return None
        at = (self.x[rng.choice(k)], self.y[j])
        sea = np.array([float(g(at[::-1])) for g in self.slope])
        if not np.isfinite(sea).all() or sea[0] >= -abs(sea[1]):         # a harbor or a river bank, not the open coast
            return None
        turn = np.radians(rng.normal(0, 4)); c, s = np.cos(turn), np.sin(turn)
        d = real.cut(lambda X, Y: self.f((Y, X)) - tide, at, (c * sea[0] - s * sea[1], s * sea[0] + c * sea[1]), soft=(1, 1.5))
        if d is None or (d[:130] < 0).mean() > 0.02 or d[60:100].mean() < 1.5 or d[140:160].mean() > 5.5:   # an island, a flat or a wall
            return None
        return d


def main(data, out, seed, count):
    generate.M = real.M = 128
    here = Coast(data, PLACES[seed % len(PLACES)])

    def bed(rng, n, m, dx):
        while (d := here.piece(rng)) is None:
            pass
        return d, float(d[26:34].mean())

    generate.random_beach = bed
    generate.main(out, seed, count)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]))
