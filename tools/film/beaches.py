"""python3 beaches.py OUT.bin  -  short films of random training beaches, for the video."""
import sys
sys.path.insert(0, __file__.rsplit("/", 1)[0] + "/../../sim")
from multiprocessing import Pool
import numpy as np
from beach import random_beach, random_waves
from generate import DX, M, N
from surf import G, Surf, sea

COUNT, FRAMES = 56, 120


def film(seed):
    rng = np.random.default_rng([77, seed])
    d, deep = random_beach(rng, N, M, DX)
    wv = random_waves(rng, deep)
    s = Surf(d, DX, dt=1 / 15 / np.ceil(1 / 15 / (0.5 * DX / (np.sqrt(G * (d.max() + 1)) + 1.5))), tau=60)
    s.waves(*map(np.concatenate, zip(*[sea(**q, depth=deep, length=M * DX, rng=rng, n=64 // len(wv)) for q in wv])))
    s.run(110)
    eta, foam, out = s.field("eta"), s.field("foam"), []
    for _ in range(FRAMES):
        s.run(1 / 15 * 1.6)
        wet = eta + d > 0.05
        slope = np.gradient(eta, DX, axis=0)
        v = np.where(wet, 0.30 + 1.6 * slope + 0.6 * np.sqrt(np.clip(foam, 0, 1)), 0.52)
        out.append((np.clip(v, 0, 1) * 255).astype(np.uint8)[40:168:1, ::1])
    return np.array(out)


if __name__ == "__main__":
    with Pool(4) as p:
        a = np.array(p.map(film, range(COUNT), chunksize=1))
    a = (a.reshape(COUNT, FRAMES, 64, 2, 64, 2).mean((3, 5))).astype(np.uint8)
    with open(sys.argv[1], "wb") as f:
        f.write(np.array(a.shape, np.uint16).tobytes() + a.tobytes())
    print(a.shape)
