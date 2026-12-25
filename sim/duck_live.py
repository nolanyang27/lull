"""python3 duck_live.py NET.pt  -  prepares the Duck video for reading in the browser.

Writes web/data/duck/video0.bin to video7.bin, two minutes each, as brightness (0 to 255) on Lull's 5 by 10 m
grid. Each pixel's 256 values are stored as steps from the one before, which gzip packs well. Pixels outside the
cameras' view stay 0. Also writes live.json: the points that test_duck.compare() scores, and what PyTorch gets for
each two minutes alone and for the average of the first one, two, three ... of them."""
import gzip, json, sys
import numpy as np
import torch
from scipy.interpolate import RegularGridInterpolator as Grid
import duck
from features import features
from net import Reader
from test_duck import compare

SEG, WEB = 256, "../web/data/duck/"
net = Reader(); net.load_state_dict(torch.load(sys.argv[1])["net"]); net.eval()
v = duck.video("nov16")[:, :96, :200]
blind = np.isnan(v).any(0)
v = np.round(np.where(blind, 0, v) * 255).astype(np.uint8)
read, alone, together = [], [], []
for k, a in enumerate(range(0, len(v), SEG)):
    c = v[a : a + SEG]
    steps = np.diff(c, axis=0, prepend=np.uint8(0))            # wraps around at 256, and so does adding them up
    with open(f"{WEB}video{k}.bin", "wb") as f:
        f.write(gzip.compress(steps.transpose(1, 2, 0).tobytes(), 9, mtime=0))
    f = features(c.astype(np.float32) / 255); f[:, blind] = 0
    with torch.no_grad():
        read.append(net(torch.from_numpy(f)[None])[0, 0].numpy())
    alone.append(compare(read[-1])["lull"]["mae"]); together.append(compare(np.mean(read, 0))["lull"]["mae"])

xs, ys, z = duck.survey()[:3]
cx, cy, ch, _ = duck.cbathy()
Y, X = np.meshgrid(cy, cx, indexing="ij")
p = np.c_[Y.ravel(), X.ravel()]
t = Grid((ys, xs), duck.TIDE["nov16"] - z, bounds_error=False)(p)
i, j = (duck.XS[0] - p[:, 1]) / 5, (p[:, 0] - duck.YS[0]) / 10
ok = np.isfinite(t) & np.isfinite(ch.ravel()) & (t > 0.5) & (p[:, 1] <= 500) & (np.abs(p[:, 0] - 515) > 60) & (i >= 0) & (i <= 95) & (j >= 0) & (j <= 199)
assert ok.sum() == compare(read[0])["points"]
json.dump(dict(points=[[round(float(a), 3) for a in q] for q in np.c_[i, j, t][ok]], alone=[round(a, 4) for a in alone], together=[round(a, 4) for a in together]),
          open(WEB + "live.json", "w"), separators=(",", ":"))
print(alone, together, int(ok.sum()))
