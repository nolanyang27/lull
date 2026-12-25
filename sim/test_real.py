"""python3 test_real.py DATA OUT.npz [PART PARTS]  -  film simulated waves over every real surveyed seabed.

One random sea and one random camera for each, drawn the same way as in training. Score them with real_score.py."""
import sys
import numpy as np
import generate
from beach import Camera, random_waves
from features import features
from real import DX, M, N, every

generate.M = M
beds = list(every(sys.argv[1]))
part, parts = map(int, sys.argv[3:5]) if len(sys.argv) > 3 else (0, 1)
x, y = np.arange(0, N, generate.SX) * DX, np.arange(0, M, generate.SY) * DX
X, Y, K = [], [], []
for k, (what, d) in enumerate(beds):
    if k % parts != part:
        continue
    rng = np.random.default_rng([2026, k])
    generate.random_beach = lambda rng, n, m, dx: (d, float(d[26:34].mean()))
    r = generate.simulate(rng)
    if r is None:
        print("skipped", what, flush=True)
        continue
    ex, ey, fo, truth, wv = r
    n = rng.choice([256, 384, 512]); a = rng.integers(0, 512 - n + 1)
    X.append(features(Camera(rng, x, y).film(ex[a:a+n], ey[a:a+n], fo[a:a+n])).astype(np.float16)); Y.append(truth.astype(np.float16)); K.append(k)
np.savez(sys.argv[2], x=np.array(X), y=np.array(Y), k=np.array(K))
