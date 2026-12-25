"""python3 real_score.py NET.pt SIMS DATA FILES...  -  how well Lull reads the real seabeds filmed by test_real.py.

Writes the scores and one line per seabed to web/data/real.json, and the maps to real_each.npz for atlas.py."""
import json, sys
import numpy as np
import torch
from net import Reader
from real import every
from train import EDGE, load, split

net = Reader(); net.load_state_dict(torch.load(sys.argv[1])["net"]); net.eval()
what = [w for w, _ in every(sys.argv[3])]
parts = [np.load(f) for f in sys.argv[4:]]
X, Y, K = (np.concatenate([p[k] for p in parts]) for k in "xyk")
o = np.argsort(K); X, Y, K = X[o], Y[o].astype(np.float32), K[o]
with torch.no_grad():
    O = np.concatenate([net(torch.from_numpy(X[k : k + 16].astype(np.float32))).numpy() for k in range(0, len(X), 16)])

# What you would guess without the video: the average simulated beach, lined up with the waterline.
T = load(split(sys.argv[2])[0][::4])[1][::3, 0].astype(float)
prof = [[] for _ in range(100)]
for d in T:
    for j in range(0, d.shape[1], 4):
        shore = np.where(d[:, j] < 0.1)[0]
        if len(shore):
            for i in range(EDGE, shore[0]):
                prof[shore[0] - i].append(d[i, j])
prof = np.array([np.mean(c) if len(c) > 50 else np.nan for c in prof]); ok = np.isfinite(prof)
dry = Y[:, 0] < 0.1; first = np.where(dry.any(1), dry.argmax(1), Y.shape[2])
blind = np.interp(np.maximum(first[:, None, :] - np.arange(Y.shape[2])[None, :, None], 0), np.arange(100)[ok], prof[ok])
wet = Y[:, 0] > 0.3; wet[:, :EDGE] = False
shallow = wet & (Y[:, 0] < 4)
place = np.array([what[k]["place"] for k in K])
part = np.array([what[k]["part"] for k in K])
each = np.array([np.abs(O[k, 0] - Y[k, 0])[wet[k]].mean() for k in range(len(K))])
out = {}
for p in ("duck", "sandmotor", "pipeline", "all"):
    s = np.ones(len(K), bool) if p == "all" else place == p
    if not s.any():
        continue
    e, b = np.abs(O[:, 0] - Y[:, 0])[s], np.abs(blind - Y[:, 0])[s]
    out[p] = dict(seabeds=int(s.sum()), surveys=len({(what[k]["place"], what[k]["day"]) for k in K[s]}), error=float(e[wet[s]].mean()), no_video=float(b[wet[s]].mean()),
                  error_to_4m=float(e[shallow[s]].mean()), no_video_to_4m=float(b[shallow[s]].mean()), typical=float(np.median(each[s])), worst=float(each[s].max()),
                  points=int(wet[s].sum()), current=float(np.sqrt(((O[:, 2] - Y[:, 1])[s][wet[s]] ** 2).mean())), current_size=float(np.sqrt((Y[:, 1][s][wet[s]] ** 2).mean())))
print(json.dumps(out, indent=1))
names = dict(duck="Duck, North Carolina", sandmotor="Sand Motor, the Netherlands", pipeline="Banzai Pipeline, Hawaii"); order = list(names)
off = [np.abs(blind[k] - Y[k, 0])[wet[k]].mean() for k in range(len(K))]
json.dump(dict(cols=21, wide=80, high=2 * (Y.shape[2] - EDGE), places=list(names.values()), typical=out["all"]["typical"], scores=out,
               list=[[order.index(place[k]), str(what[K[k]]["day"] or ""), round(float(each[k]), 3), round(float(off[k]), 3)] for k in range(len(K))]),
          open("../web/data/real.json", "w"), separators=(",", ":"))
np.savez("real_each.npz", each=each, k=K, O=O.astype(np.float32), Y=Y, blind=blind)
