"""Random beaches and random cameras for the training set."""
import numpy as np
from scipy.ndimage import gaussian_filter


def smoothstep(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def alongshore(rng, y, amp, waves=4):
    """A smooth random function that repeats along the beach."""
    L = y[-1] + y[1] - 2 * y[0]
    f = np.zeros_like(y)
    for m in range(1, waves + 1):
        f += rng.normal() / m**0.7 * np.cos(2 * np.pi * m * y / L + rng.uniform(0, 7))
    return amp * f / (f.std() + 1e-6) if amp else 0 * y


def random_beach(rng, n, m, dx):
    """Still-water depth in metres (negative on dry sand), offshore row first."""
    x, y = np.arange(n) * dx, np.arange(m) * dx
    width = n * dx
    shore = width - rng.uniform(15, 130)                       # where the waterline sits
    line = shore + alongshore(rng, y, rng.uniform(0, 8), 3)
    s = line[None] - x[:, None]                                # distance seaward of the waterline
    face, low = rng.uniform(0.04, 0.12), rng.uniform(0.006, 0.02)
    step = rng.uniform(0.6, 1.8)                               # depth where the steep face flattens
    w = np.maximum(s, 0)
    d = step * (1 - np.exp(-w * face / step)) + low * w
    if rng.random() < 0.35:                                    # concave profile instead
        d = rng.uniform(0.06, 0.17) * w ** (2 / 3)
    d = np.where(s < 0, s * face, d)
    at = rng.uniform(25, 90)
    for _ in range(rng.choice([0, 1, 2, 3], p=[0.12, 0.5, 0.28, 0.1])):
        centre = at + alongshore(rng, y, rng.uniform(0, 14), 4)
        half = rng.uniform(9, 28) * (1 + at / 300)
        here = np.interp(at, s[::-1, 0], d[::-1, 0])
        height = rng.uniform(0.25, 0.72) * here
        crest = 1 + alongshore(rng, y, rng.uniform(0, 0.2), 5)
        for _ in range(rng.choice([0, 1, 2], p=[0.25, 0.5, 0.25])):       # channels cut by rips
            yc, wide = rng.uniform(0, m * dx), rng.uniform(10, 40)
            skew = rng.uniform(-0.6, 0.6)
            gap = (y[None] - yc - skew * (s - at) + m * dx / 2) % (m * dx) - m * dx / 2
            crest = crest * (1 - rng.uniform(0.4, 1.1) * np.exp(-(gap / wide) ** 2))
        d = d - height * crest * np.exp(-(((s - centre) / half) ** 2)) * (s > 0)
        if rng.random() < 0.6:                                  # trough on the landward side
            d = d + 0.35 * height * np.exp(-(((s - centre + 1.7 * half) / half) ** 2)) * (s > 0)
        at += half * 2 + rng.uniform(40, 130)
    lumps = gaussian_filter(rng.standard_normal((n, m)), (rng.uniform(3, 9), rng.uniform(4, 14)), mode=("nearest", "wrap"))
    d = d + rng.uniform(0, 0.3) * lumps / lumps.std() * np.clip(d / 2, 0, 1)
    d = np.where((s > 12) & (d < 0.25), 0.25, d)
    d = np.clip(d, -1.5, rng.uniform(5.5, 9))
    d = gaussian_filter(d, 1.0, mode=("nearest", "wrap"))
    deep = np.clip(d[26:34].mean(), 2.0, 9)                    # flat strip where waves enter
    r = smoothstep((x - 24 * dx) / (10 * dx))[:, None]
    return deep * (1 - r) + d * r, deep


def random_waves(rng, depth):
    """One or two wave systems, for example a long swell under a choppy local wind sea."""
    hs = min(np.exp(rng.uniform(np.log(0.25), np.log(2.0))), 0.45 * depth)
    one = dict(hs=hs, tp=rng.uniform(5, 14), angle=rng.normal(0, 9), spread=rng.uniform(2, 28))
    if rng.random() < 0.4:
        return [one]
    share = rng.uniform(0.1, 0.6)                               # of the wave energy
    two = dict(hs=hs * np.sqrt(share), tp=rng.uniform(3.5, 9), angle=rng.normal(0, 25), spread=rng.uniform(10, 38))
    one["hs"] = hs * np.sqrt(1 - share)
    return [one, two]


class Camera:
    """Turns the simulated surface into the brightness a beach camera records."""

    def __init__(self, rng, x, y):
        self.rng = rng
        cx, cy = x[-1] + rng.uniform(0, 80), rng.uniform(y[0] - 500, y[-1] + 500)
        X, Y = np.meshgrid(x, y, indexing="ij")
        rx, ry = X - cx, Y - cy
        r = np.hypot(rx, ry) + 1
        self.gx, self.gy = rx / r, ry / r
        turn = rng.normal(0, 0.5)                               # sky is not evenly bright
        self.gx, self.gy = (self.gx * np.cos(turn) - self.gy * np.sin(turn), self.gx * np.sin(turn) + self.gy * np.cos(turn))
        self.gain = rng.uniform(0.5, 2) * rng.choice([-1, 1], p=[0.15, 0.85])
        self.foam = rng.uniform(0.05, 0.6)
        self.noise = np.exp(rng.uniform(np.log(0.001), np.log(0.03))) * (1 + r / rng.uniform(150, 900))
        self.flicker = rng.uniform(0, 0.02)
        self.blur = rng.uniform(0, 0.8) if rng.random() < 0.6 else 0  # neighbouring pixels share some of the noise
        self.bend = rng.normal(0, 1.5)                          # brightness is not a straight line in slope
        self.base = rng.uniform(0.25, 0.5) * (1 + rng.uniform(-0.3, 0.3) * r / r.max())

    def film(self, ex, ey, foam):
        """ex, ey: surface slopes; foam in 0..1. All (time, x, y)."""
        t = ex.shape[0]
        rng = self.rng
        s = ex * self.gx + ey * self.gy
        img = self.base + self.gain * (s + self.bend * s * s)
        img = img + self.foam * np.sqrt(np.clip(foam, 0, 1)) * (0.8 + 0.2 * rng.standard_normal(img.shape))
        img = img * (1 + self.flicker * rng.standard_normal((t, 1, 1))) + self.noise * self.grain(img.shape)
        return np.clip(img, 0, 1).astype(np.float32)

    def grain(self, shape):
        g = self.rng.standard_normal(shape)
        if self.blur:
            for ax in (1, 2):
                g = g + self.blur * (np.roll(g, 1, ax) + np.roll(g, -1, ax))
            g /= 1 + 2 * self.blur**2
        return g
