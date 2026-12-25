"""python3 generate.py OUT SEED COUNT  -  simulate random beaches and film them."""
import sys
import numpy as np
from beach import random_beach, random_waves, Camera
from features import features
from surf import Surf, sea, G

N, M, DX = 192, 128, 2.5
SX, SY = 2, 4                       # the camera grid is 5 m by 10 m


def simulate(rng, spin=160, record=256):
    d, deep = random_beach(rng, N, M, DX)
    wv = random_waves(rng, deep)
    hs = np.sqrt(sum(q["hs"] ** 2 for q in wv))
    c = 0.55 * DX / (np.sqrt(G * (d.max() + 0.6 * hs)) + 1.5)
    s = Surf(d, DX, dt=0.5 / np.ceil(0.5 / c), tau=1e6)
    parts = [sea(**q, depth=deep, length=M * DX, rng=rng, n=64 // len(wv)) for q in wv]
    s.waves(*map(np.concatenate, zip(*parts)))
    s.run(spin)
    s.L.surf_average()
    frames = int(record * 2)
    ex, ey, fo = (np.zeros((frames, N // SX, M // SY), np.float32) for _ in range(3))
    eta, foam = s.field("eta"), s.field("foam")
    for t in range(frames):
        s.run(0.5)
        gx = (eta[2:] - eta[:-2]) / (2 * DX)
        gx = np.pad(np.where((eta + d)[1:-1] > 0.05, gx, 0), ((1, 1), (0, 0)))
        gy = (np.roll(eta, -1, 1) - np.roll(eta, 1, 1)) / (2 * DX)
        gy = np.where(eta + d > 0.05, gy, 0)
        ex[t], ey[t], fo[t] = gx[::SX, ::SY], gy[::SX, ::SY], foam[::SX, ::SY]
    if not np.isfinite(eta).all() or np.abs(eta[d > 0]).max() > 5:
        return None
    pick = lambda a: a[::SX, ::SY].astype(np.float32).copy()
    truth = np.stack([pick(d + s.field("em")), pick(s.field("um")), pick(s.field("vm")), pick(s.field("breaking"))])
    return ex, ey, fo, truth, dict(wv[0], hs=hs)


def main(out, seed, count):
    x, y = np.arange(0, N, SX) * DX, np.arange(0, M, SY) * DX
    X, Y, W = [], [], []
    for k in range(count):
        rng = np.random.default_rng([seed, k])
        r = simulate(rng)
        if r is None:
            print("skipped", seed, k, flush=True)
            continue
        ex, ey, fo, truth, wv = r
        for _ in range(3):
            n = rng.choice([256, 384, 512])
            a = rng.integers(0, 512 - n + 1)
            X.append(features(Camera(rng, x, y).film(ex[a:a+n], ey[a:a+n], fo[a:a+n])).astype(np.float16))
            Y.append(truth.astype(np.float16))
            W.append([wv["hs"], wv["tp"], wv["angle"], wv["spread"], n / 2])
    np.savez(f"{out}/{seed:05d}.npz", x=np.array(X), y=np.array(Y), w=np.array(W, np.float32))


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]), int(sys.argv[3]))
