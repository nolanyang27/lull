"""python3 export.py NET.pt  -  write the weights as 10-bit integers, and a test case.

Each is stored in two bytes, all the low ones first and then all the high ones, which gzip packs well."""
import gzip, json, sys
import numpy as np
import torch
from net import Reader

net = Reader(); net.load_state_dict(torch.load(sys.argv[1])["net"]); net.eval()
blob, tensors, at = [], [], 0
for name, p in net.state_dict().items():
    a = p.numpy().reshape(p.shape[0], -1)
    s = np.abs(a).max(1) / 511 + 1e-12
    blob.append(np.round(a / s[:, None]).astype(np.int16).ravel())
    tensors.append(dict(name=name, start=at, size=a.size, scale=[float(f"{v:.6g}") for v in s])); at += a.size
two = np.concatenate(blob).view(np.uint8).reshape(-1, 2).T
open("../web/data/net.bin", "wb").write(gzip.compress(two.tobytes(), 9, mtime=0))
json.dump(dict(widths=net.w, scale=net.scale.ravel().tolist(), shift=net.shift.ravel().tolist(), tensors=tensors), open("../web/data/net.json", "w"))
print(at, "weights")

# a small case for tests/, so the page and the training code can't drift apart
from features import features
rng = np.random.default_rng(3)
t, x, y = np.meshgrid(np.arange(384) / 2, np.arange(16) * 5.0, np.arange(8) * 10.0, indexing="ij")
v = 0.4 + 0.1 * np.sin(0.7 * t - 0.09 * x - 0.01 * y) + 0.05 * np.sin(1.1 * t - 0.16 * x + 0.02 * y) + 0.02 * rng.standard_normal(t.shape)
v = v.astype(np.float32)
f = features(v)
q = torch.load(sys.argv[1])["net"]
for p in tensors:
    a = q[p["name"]]; k = torch.tensor(p["scale"]).reshape(-1, *[1] * (a.ndim - 1)); q[p["name"]] = torch.round(a / k) * k
net.load_state_dict(q)
with torch.no_grad():
    o = net(torch.from_numpy(f)[None])[0].numpy()
r = lambda a: [float(f"{b:.5g}") for b in a.ravel()]
json.dump(dict(rows=16, cols=8, frames=384, video=[round(float(b), 4) for b in v.ravel()]), open("../tests/case-in.json", "w"))
v = np.round(v, 4); f = features(v)
with torch.no_grad():
    o = net(torch.from_numpy(f)[None])[0].numpy()
json.dump(dict(features=r(f), depth=r(o[0]), um=r(o[2])), open("../tests/case-out.json", "w"))
