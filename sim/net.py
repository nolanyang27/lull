"""The network: surface video features in, seabed and current out."""
import torch
import torch.nn as nn
import torch.nn.functional as F


class Block(nn.Module):
    def __init__(self, c):
        super().__init__()
        self.a, self.b = nn.Conv2d(c, c, 3), nn.Conv2d(c, c, 3)

    def forward(self, x):
        y = self.a(F.pad(F.relu(x), (1,) * 4, mode="replicate"))
        return x + self.b(F.pad(F.relu(y), (1,) * 4, mode="replicate"))


class Reader(nn.Module):
    """Outputs: depth (m), log variance of depth, onshore and alongshore current (m/s)."""

    def __init__(self, inp=52, w=(32, 56, 88)):
        super().__init__()
        self.w = w
        self.stem = nn.Conv2d(inp, w[0], 1)
        self.d0 = nn.Sequential(Block(w[0]), Block(w[0]))
        self.t1 = nn.Conv2d(w[0], w[1], 1); self.d1 = nn.Sequential(Block(w[1]), Block(w[1]))
        self.t2 = nn.Conv2d(w[1], w[2], 1); self.d2 = nn.Sequential(Block(w[2]), Block(w[2]), Block(w[2]))
        self.u1 = nn.Conv2d(w[2], w[1], 1); self.e1 = Block(w[1])
        self.u0 = nn.Conv2d(w[1], w[0], 1); self.e0 = Block(w[0])
        self.out = nn.Conv2d(w[0], 4, 1)
        self.scale = torch.tensor([2.0, 1.0, 0.25, 0.25])[None, :, None, None]
        self.shift = torch.tensor([3.0, -1.0, 0.0, 0.0])[None, :, None, None]

    def forward(self, x):
        a = self.d0(self.stem(x))
        b = self.d1(self.t1(F.avg_pool2d(a, 2)))
        c = self.d2(self.t2(F.avg_pool2d(b, 2)))
        up = lambda t: F.interpolate(t, scale_factor=2, mode="nearest")
        b = self.e1(b + self.u1(up(c)))
        a = self.e0(a + self.u0(up(b)))
        return self.out(F.relu(a)) * self.scale + self.shift
