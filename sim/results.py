"""python3 results.py NET.pt SIMS COASTS  -  score the net on unseen beaches and on Duck, and write what the page shows."""
import glob, json, os, sys
import numpy as np
import torch
from scipy.interpolate import RegularGridInterpolator as Grid
from scipy.ndimage import distance_transform_edt, uniform_filter
import duck
from net import Reader
from test_duck import compare, read
from train import EDGE, load, split

count = lambda files: sum(len(np.load(f)["w"]) for f in files) // 3
net = Reader(); net.load_state_dict(torch.load(sys.argv[1])["net"]); net.eval()
tr, va, te = split(sys.argv[2])
X, Y, W = load(te)
with torch.no_grad():
    O = np.concatenate([net(torch.from_numpy(X[k : k + 32].astype(np.float32))).numpy() for k in range(0, len(X), 32)])
wet = Y[:, 0] > 0.3
wet[:, :EDGE] = False
err = np.abs(O[:, 0] - Y[:, 0])
mean = np.array([Y[k, 0][wet[k]].mean() for k in range(len(Y))])
sim = dict(beaches=len(X) // 3, clips=len(X), trainbeaches=count(tr) + count(glob.glob(sys.argv[3] + "/*.npz")), realbeds=count(glob.glob(sys.argv[3] + "/*.npz")), mae=float(err[wet].mean()), rmse=float(np.sqrt((err[wet] ** 2).mean())),
           flat=float(np.abs(Y[:, 0] - mean[:, None, None])[wet].mean()))
sim["current_rmse"] = float(np.sqrt(((O[:, 2] - Y[:, 1])[wet] ** 2).mean())); sim["current_spread"] = float(np.sqrt((Y[:, 1][wet] ** 2).mean()))
sim["current_corr"] = float(np.corrcoef(O[:, 2][wet], Y[:, 1][wet])[0, 1])

# A rip: water leaving at 0.3 m/s or more, averaged over 25 m by 30 m, in water deeper than 0.8 m.
def strongest(u, d):
    s = uniform_filter(np.where(d > 0.8, u, 0), (5, 3), mode=("nearest", "wrap")); s[:EDGE + 2] = 0
    s = np.where(d > 0.8, s, 0)
    k = np.unravel_index(s.argmin(), s.shape)
    return -s.min(), k
real, seen, miss = [], [], []
for y, o in zip(Y.astype(float), O.astype(float)):
    a, ka = strongest(y[1], y[0]); b, kb = strongest(o[2], o[0])
    real.append(a); seen.append(b)
    dj = abs(ka[1] - kb[1]); miss.append(np.hypot(5 * (ka[0] - kb[0]), 10 * min(dj, 32 - dj)))
real, seen, miss = map(np.array, (real, seen, miss))
rip = real > 0.3; calm = real < 0.15
order = np.argsort(np.r_[seen[rip], seen[calm]]); lab = np.r_[np.ones(rip.sum()), np.zeros(calm.sum())][order]
sim["auc"] = float((np.cumsum(1 - lab)[lab == 1]).sum() / (rip.sum() * calm.sum()))
cut = 0.15
sim.update(rips=int(rip.sum()), calms=int(calm.sum()), found=float((seen[rip] > cut).mean()), false=float((seen[calm] > cut).mean()), within30=float((miss[rip] <= 30).mean()), median_miss=float(np.median(miss[rip])))
print(json.dumps(sim, indent=1))

out = dict(sim=sim)
rows = slice(12, 97); xs = duck.XS[rows]; ys = np.arange(0, 1001, 10.0)
sx, sy, z, tide, _ = duck.survey(); cx, cy, ch, _ = duck.cbathy()
P = np.stack(np.meshgrid(ys, xs, indexing="xy"), -1)

# What you would guess without the video: the average simulated beach, lined up with the waterline.
T = load(tr[::4])[1][::3, 0].astype(float)
prof = [[] for _ in range(100)]
for d in T:
    for j in range(0, d.shape[1], 4):
        shore = np.where(d[:, j] < 0.1)[0]
        if len(shore):
            for i in range(EDGE, shore[0]):
                prof[shore[0] - i].append(d[i, j])
prof = np.array([np.mean(c) if len(c) > 50 else np.nan for c in prof])
plain = lambda away: np.interp(away, np.arange(100)[np.isfinite(prof)], prof[np.isfinite(prof)])
dry = Y[:, 0] < 0.1; first = np.where(dry.any(1), dry.argmax(1), Y.shape[2])
blind = plain(np.maximum(first[:, None, :] - np.arange(Y.shape[2])[None, :, None], 0))
sim["no video"] = float(np.abs(blind - Y[:, 0])[wet].mean())
q = lambda a: np.where(np.isfinite(a), np.round(np.nan_to_num(a) * 100), -9999).astype(int).ravel().tolist()
truth = Grid((sy, sx), tide - z, bounds_error=False)(P); std = Grid((cy, cx), ch, bounds_error=False)(P)
v = duck.video("nov16"); o = read(net, v)
score = compare(o[0])

score["two days later"] = compare(read(net, duck.video("nov18"))[0], "nov18")["lull"]
line = np.array([sx[np.where(tide - z[j] > 0.1)[0][0]] for j in range(len(sy))])
away = (duck.XS[:96, None] - np.interp(duck.YS[:200], sy, line)[None]) / 5
score["no video"] = compare(plain(away))["lull"]
line = np.array([sx[np.where(duck.TIDE["nov18"] - z[j] > 0.1)[0][0]] for j in range(len(sy))])
score["two days later, no video"] = compare(plain((duck.XS[:96, None] - np.interp(duck.YS[:200], sy, line)[None]) / 5), "nov18")["lull"]
print(json.dumps(score, indent=1), sim["no video"])
g = lambda f: Grid((duck.YS[:200], duck.XS[:96][::-1]), f[::-1].T, bounds_error=False)(P)
frame = v[900][rows][:, 50:151]
k = distance_transform_edt(~(frame > 0), return_distances=False, return_indices=True); frame = frame[tuple(k)]
lo, hi = np.percentile(frame, [1, 99.5])
out["duck"] = dict(score=score, rows=len(xs), cols=len(ys), x0=float(xs[0]), survey=q(truth), standard=q(std), lull=q(g(o[0])), spread=q(g(np.exp(o[1]))),
                   frame=(np.clip((frame - lo) / (hi - lo), 0, 1) * 255).astype(int).ravel().tolist())
json.dump(out, open("../web/data/results.json", "w"), separators=(",", ":"))
