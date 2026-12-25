"""ctypes wrapper around surf.c, plus the wave spectrum it is driven with."""
import ctypes, os, subprocess
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
SO = os.path.join(HERE, "libsurf.so")
SRC = os.path.join(HERE, "surf.c")
G, B = 9.81, 1 / 15

if not os.path.exists(SO) or os.path.getmtime(SO) < os.path.getmtime(SRC):
    subprocess.check_call(["gcc", "-O3", "-march=native", "-ffast-math", "-mprefer-vector-width=512",
                           "-shared", "-fPIC", "-o", SO + str(os.getpid()), SRC])
    os.replace(SO + str(os.getpid()), SO)


def wavenumber(w, d):
    """Wavenumber for frequency w in depth d, using the model's own dispersion."""
    k = w / np.sqrt(G * d)
    for _ in range(60):
        k2 = (k * d) ** 2
        k = 0.5 * k + 0.5 * w / np.sqrt(G * d * (1 + B * k2) / (1 + (B + 1 / 3) * k2))
    return k


def sea(hs, tp, angle, spread, depth, length, rng, n=48, gamma=3.3):
    """Directional random waves (JONSWAP) that repeat along the beach."""
    fp = 1 / tp
    f = fp * np.sort(rng.uniform(0.65, 2.2, n))
    f = np.minimum(f, 0.32)
    s = np.where(f < fp, 0.07, 0.09)
    e = f ** -5.0 * np.exp(-1.25 * (fp / f) ** 4) * gamma ** np.exp(-((f - fp) ** 2) / (2 * s**2 * fp**2))
    a = np.sqrt(e * np.gradient(f))
    a *= hs / 4 / np.sqrt((a**2).sum() / 2)
    w = 2 * np.pi * f
    k = wavenumber(w, depth)
    th = np.radians(angle + spread * rng.standard_normal(n))
    m = np.round(k * np.sin(th) * length / (2 * np.pi))
    most = np.floor(0.8 * k * length / (2 * np.pi))        # nothing running almost along the beach
    ky = 2 * np.pi * np.clip(m, -most, most) / length
    return a, np.sqrt(k**2 - ky**2), ky, w, rng.uniform(0, 2 * np.pi, n)


class Surf:
    def __init__(self, depth, dx, dt=None, cd=0.003, tau=120.0):
        self.L = L = ctypes.CDLL(SO)
        for n in "depth eta u v foam breaking um vm em waves wkx wky ww wph".split():
            getattr(L, "surf_" + n).restype = ctypes.POINTER(ctypes.c_float)
        L.surf_clock.restype = ctypes.c_double
        self.n, self.m = depth.shape
        self.dx = dx
        self.dt = dt or 0.55 * dx / (np.sqrt(G * (depth.max() + 0.5)) + 1.5)
        L.surf_init(self.n, self.m, ctypes.c_float(dx), ctypes.c_float(self.dt), ctypes.c_float(cd), ctypes.c_float(tau))
        self.S, self.O = L.surf_stride(), L.surf_origin()
        self.field("depth")[:] = depth
        L.surf_bed()
        L.surf_still()

    def field(self, name):
        p = ctypes.cast(getattr(self.L, "surf_" + name)(), ctypes.c_void_p).value
        a = np.ctypeslib.as_array(ctypes.cast(p + 4 * self.O, ctypes.POINTER(ctypes.c_float)), (self.n * self.S,))
        return np.lib.stride_tricks.as_strided(a, (self.n, self.m), (4 * self.S, 4))

    def waves(self, a, kx, ky, w, ph):
        for n, x in zip("waves wkx wky ww wph".split(), (a, kx, ky, w, ph)):
            np.ctypeslib.as_array(getattr(self.L, "surf_" + n)(), (64,))[: len(a)] = x
        self.L.surf_setwaves(len(a))

    def run(self, seconds):
        self.L.surf_step(max(1, int(round(seconds / self.dt))))
