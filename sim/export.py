"""python3 export.py NET.pt  -  write the weights as 16-bit integers, and a test case."""
import json, sys
import numpy as np
import torch
from net import Reader

net = Reader(); net.load_state_dict(torch.load(sys.argv[1])["net"]); net.eval()
blob, tensors, at = [], [], 0
for name, p in net.state_dict().items():
    a = p.numpy().reshape(p.shape[0], -1)
    s = np.abs(a).max(1) / 32767 + 1e-12
    blob.append(np.round(a / s[:, None]).astype(np.int16).ravel())
    tensors.append(dict(name=name, start=at, size=a.size, scale=[float(f"{v:.6g}") for v in s])); at += a.size
np.concatenate(blob).tofile("../web/data/net.bin")
json.dump(dict(widths=net.w, scale=net.scale.ravel().tolist(), shift=net.shift.ravel().tolist(), tensors=tensors), open("../web/data/net.json", "w"))
print(at, "weights")
