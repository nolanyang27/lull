"""python3 test_duck.py NET.pt [FIGURE.json]  -  read a real beach and compare with the boat survey."""
import json, sys
import numpy as np
import torch
from scipy.interpolate import RegularGridInterpolator as Grid
import duck
from features import features
from net import Reader

torch.set_num_threads(4)


def read(net, video):
    f = features(np.nan_to_num(video[:, :96]))
    f[:, np.isnan(video[:, :96]).any(0)] = 0
    f = f[:, :, :200]
    with torch.no_grad():
        both = []
        for flip in (False, True):
            x = torch.from_numpy(f)[None]
            if flip:
                from train import mirror
                x, _ = mirror(x, torch.zeros(1, 4, 96, 200))
            o = net(x)
            both.append(o.flip(-1) if flip else o)
    o = (both[0] + both[1])[0].numpy() / 2
    o[3] = (both[0][0, 3] - both[1][0, 3]).numpy() / 2
    return o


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
