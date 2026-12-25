"""python3 unseen.py NET.pt SIMS  -  write twelve test beaches, real and read, for the page to show.

They are spaced evenly through the test set, not picked by hand."""
import json, sys
import numpy as np
import torch
from net import Reader
from train import EDGE, load, split

net = Reader(); net.load_state_dict(torch.load(sys.argv[1])["net"]); net.eval()
X, Y, _ = load(split(sys.argv[2])[2])
pick = np.linspace(0, len(X) // 3 - 1, 12).astype(int) * 3
with torch.no_grad():
    O = net(torch.from_numpy(X[pick].astype(np.float32))).numpy()
Y = Y[pick].astype(np.float32)
q = lambda a, step: np.clip(np.round(a[:, EDGE:] / step), -127, 127).astype(np.int8)
np.stack([q(Y[:, 0], 0.08), q(Y[:, 1], 0.02), q(O[:, 0], 0.08), q(O[:, 2], 0.02)], 1).tofile("../web/data/unseen.bin")
err = []
for y, o in zip(Y, O):
    wet = y[0] > 0.3; wet[:EDGE] = False
    err.append(round(float(np.abs(o[0] - y[0])[wet].mean()), 3))
json.dump(dict(rows=96 - EDGE, cols=32, depth=0.08, current=0.02, error=err, beach=(pick // 3).tolist()), open("../web/data/unseen.json", "w"))
print(err, np.mean(err))
