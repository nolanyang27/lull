"""python3 test_duck.py NET.pt [FIGURE.json]  -  read a real beach and compare with the boat survey."""
import json, os, sys
import numpy as np
import torch
from scipy.interpolate import RegularGridInterpolator as Grid
import duck
from features import features
from net import Reader

torch.set_num_threads(int(os.environ.get("THREADS", 4)))


CLIP = 512                                 # 256 s, the longest clip the network was trained on


def read(net, video):
    """Read each clip of the video, straight and mirrored, and average."""
    from train import mirror
    v = video[:, :96, :200]
    blind = np.isnan(v).any(0)
    out = []
    for a in range(0, len(v) - CLIP + 1, CLIP):
        f = features(np.nan_to_num(v[a : a + CLIP]))
        f[:, blind] = 0
        x = torch.from_numpy(f)[None]
        with torch.no_grad():
            out.append(net(x)[0])
            o = net(mirror(x, torch.zeros(1, 4, 96, 200))[0])[0].flip(-1)
        o[3] = -o[3]
        out.append(o)
    return torch.stack(out).mean(0).numpy()


def compare(depth, day="nov16"):
    """Score on the standard method's own grid, where the survey, it and Lull all have a value."""
    xs, ys, z = duck.survey()[:3]
    tide = duck.TIDE[day]
    cx, cy, ch, ce = duck.cbathy()
    truth = Grid((ys, xs), tide - z, bounds_error=False)
    lull = Grid((duck.YS[:200], duck.XS[:96][::-1]), depth[::-1].T, bounds_error=False)
    Y, X = np.meshgrid(cy, cx, indexing="ij")
    p = np.c_[Y.ravel(), X.ravel()]
    t, l, c = truth(p), lull(p), ch.ravel()
    ok = np.isfinite(t) & np.isfinite(l) & np.isfinite(c) & (t > 0.5) & (X.ravel() <= 500)
    ok &= np.abs(Y.ravel() - 515) > 60                          # the research pier and the scour around it
    r = {}
    for name, v in (("lull", l), ("cbathy", c)):
        e = (v - t)[ok]
        r[name] = dict(rmse=float(np.sqrt((e**2).mean())), bias=float(e.mean()), mae=float(np.abs(e).mean()), corr=float(np.corrcoef(v[ok], t[ok])[0, 1]))
        for a, b in ((0.5, 2), (2, 4), (4, 7)):
            k = ok & (t >= a) & (t < b)
            r[name][f"mae {a}-{b} m"] = float(np.abs(v - t)[k].mean())
    sure = ok & (ce.ravel() < 0.5)                             # where cBathy itself says it can be trusted
    r["where cbathy is sure"] = dict(points=int(sure.sum()), lull=float(np.abs(l - t)[sure].mean()), cbathy=float(np.abs(c - t)[sure].mean()))
    low = ok & (t < 2)
    r["shallow"] = dict(points=int(low.sum()), sure=int((low & sure).sum()), lull=float(np.abs(l - t)[low & sure].mean()), cbathy=float(np.abs(c - t)[low & sure].mean()))
    r["points"] = int(ok.sum())
    r["guess the mean"] = float(t[ok].std())
    return r


if __name__ == "__main__":
    net = Reader(); net.load_state_dict(torch.load(sys.argv[1])["net"]); net.eval()
    out = {}
    for day in duck.DAYS:
        v = duck.video(day)
        o = read(net, v)
        out[day] = o
        print(day, json.dumps({k: ({a: round(b, 2) for a, b in x.items()} if isinstance(x, dict) else x) for k, x in compare(o[0], day).items()}))
    np.savez(sys.argv[1] + ".duck.npz", **out)
