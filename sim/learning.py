"""python3 learning.py SIMS OUT.npz REAL.npz INDEX...  -  train from scratch for a few minutes and keep the network's
reading of some real seabeds along the way, for the page to replay."""
import copy, json, sys
import numpy as np
import torch
from net import Reader
from train import EDGE, augment, load, losses, split


def pack(out, real, unit=0.03):
    """One byte for every depth, 3 cm to a step, with the true sand last."""
    z, r = np.load(out), np.load(real)
    truth = np.stack([r["y"][list(r["k"]).index(k)][0] for k in z["k"]])
    m = np.concatenate([z["maps"], truth[None]])[:, :, EDGE:].astype(float)
    np.clip(np.round(m / unit), 0, 255).astype(np.uint8).tofile("../web/data/learning.bin")
    json.dump(dict(rows=m.shape[2], cols=m.shape[3], beaches=m.shape[1], unit=unit, steps=[int(s) for s in z["steps"]], error=[round(float(e), 4) for e in z["error"]]),
              open("../web/data/learning.json", "w"), separators=(",", ":"))


STOPS = [0, 5, 10, 20, 35, 60, 100, 150, 220, 320, 450, 650, 900, 1200, 1600, 2100, 2700, 3400, 4200]
torch.manual_seed(1); rng = np.random.default_rng(1)
tr, va, _ = split(sys.argv[1])
X, Y, _ = load(tr); Xv, Yv, _ = load(va)
q = np.arange(0, len(Xv), 6); Xv, Yv = torch.from_numpy(Xv[q].astype(np.float32)), torch.from_numpy(Yv[q].astype(np.float32))
real = np.load(sys.argv[3]); pick = [int(k) for k in sys.argv[4:]]
R = torch.from_numpy(np.stack([real["x"][list(real["k"]).index(k)] for k in pick]).astype(np.float32))
net = Reader().to(memory_format=torch.channels_last); ema = copy.deepcopy(net)
opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=0.02)
sch = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=STOPS[-1] + 1, pct_start=0.1)
wet = Yv[:, 0] > 0.3; wet[:, :EDGE] = False
maps, errs = [], []
for s in range(STOPS[-1] + 1):
    if s in STOPS:
        with torch.no_grad():
            maps.append(ema(R)[:, 0].numpy().astype(np.float16)); errs.append(float((ema(Xv)[:, 0] - Yv[:, 0])[wet].abs().mean()))
        print(s, round(errs[-1], 3), flush=True)
    k = rng.integers(0, len(X), 16)
    loss, _ = losses(*(lambda x, y, e: (net(x), y, e))(*augment(torch.from_numpy(X[k].astype(np.float32)), torch.from_numpy(Y[k].astype(np.float32)), rng)))
    opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0); opt.step(); sch.step()
    with torch.no_grad():
        for a, b in zip(ema.parameters(), net.parameters()):
            a.lerp_(b, 0.005 if s > 900 else 0.03 if s > 100 else 0.3)
np.savez(sys.argv[2], steps=STOPS, maps=np.array(maps), error=errs, k=pick)
pack(sys.argv[2], sys.argv[3])
