"""python3 train.py SIMS OUT.pt STEPS [START.pt COASTS]  -  learn to read the seabed from the surface.

Files are split by beach: names ending in 0 are the test set, in 5 validation. COASTS holds what coasts.py makes, and
all of it is for training. START.pt is a network to go on from. If it is smaller, it is widened first."""
import copy, glob, os, sys, time
import numpy as np
import torch
from net import Reader, widen

torch.set_num_threads(int(os.environ.get("THREADS", 4)))
B = 10
EVERY = int(os.environ.get("EVERY", 250))
RATE = float(os.environ.get("RATE", 2e-3))
EDGE = 14                                    # rows where the simulator feeds waves in


def load(files):
    X, Y, W = [], [], []
    for f in files:
        z = np.load(f)
        X.append(z["x"]); Y.append(z["y"]); W.append(z["w"])
    return np.concatenate(X), np.concatenate(Y), np.concatenate(W)


def split(folder):
    f = sorted(glob.glob(folder + "/*.npz"))
    key = lambda p: int(os.path.basename(p)[:-4]) % 10
    return [p for p in f if key(p) not in (0, 5)], [p for p in f if key(p) == 5], [p for p in f if key(p) == 0]


def mirror(x, y):
    """Reflect the beach left to right."""
    x, y = x.flip(-1).clone(), y.flip(-1).clone()
    re, im = x[:, 3 * B : 4 * B], x[:, 4 * B : 5 * B]
    x[:, 3 * B : 4 * B] = torch.roll(re, -1, -1)
    x[:, 4 * B : 5 * B] = -torch.roll(im, -1, -1)
    x[:, 3 * B : 5 * B, :, -1] = 0
    y[:, 2] = -y[:, 2]
    return x, y


def field(rng, h, w, low, high):
    """A smooth random map, constant in some directions, between low and high."""
    g = torch.from_numpy(rng.uniform(low, high, (1, 1, rng.integers(1, 4), rng.integers(1, 4)))).float()
    return torch.nn.functional.interpolate(g, (h, w), mode="bilinear", align_corners=True)[0, 0]


def weather(x, rng):
    """Change how strong and how coherent each band looks, but not its phase. Depth lives in the phase;
    the strength also depends on light, distance, spray and camera, which no simulator gets right."""
    h, w = x.shape[1:]
    tilt = rng.normal(0, 0.35)
    for b in range(B):
        power = field(rng, h, w, 0.65, 1.4) * float(np.exp(tilt * (b - B / 2) / B * 2))
        x[b] *= power
        x[[B + b, 2 * B + b]] *= power * field(rng, h, w, rng.uniform(0.45, 1), 1)
        x[[3 * B + b, 4 * B + b]] *= power * field(rng, h, w, rng.uniform(0.35, 1), 1)


def augment(x, y, rng):
    n = x.shape[2]
    if rng.random() < 0.5:
        x, y = mirror(x, y)
    size = 64
    a = rng.integers(0, n - size + 1)
    edge = torch.zeros(n, dtype=torch.bool); edge[EDGE:] = True
    x, y, edge = x[:, :, a : a + size].clone(), y[:, :, a : a + size], edge[a : a + size]
    for k in range(len(x)):                  # no two cameras or seas are alike, so don't lean on one channel
        if rng.random() < 0.8:
            weather(x[k], rng)
        for b in np.where(rng.random(B) < 0.08)[0]:
            x[k, b : 5 * B : B] = 0
        x[k, 5 * B] = x[k, 5 * B] * rng.uniform(0.6, 1.4) + rng.normal(0, 0.08)
        x[k, 5 * B + 1] = x[k, 5 * B + 1].clamp(min=0) ** float(np.exp(rng.normal(0, 0.45)))
    for k in range(len(x)):                  # seams between cameras, piers, blind strips
        if rng.random() < 0.3:
            c, s, w = rng.uniform(0, 32), rng.uniform(-0.6, 0.6), rng.uniform(0.5, 2)
            i, j = np.meshgrid(np.arange(size), np.arange(32), indexing="ij")
            x[k][:, torch.from_numpy(np.abs(j - c - s * (i - size / 2)) < w)] = 0
    return x, y, edge


def losses(o, y, edge):
    d = y[:, 0]
    wet = (d > 0.3) & edge[None, :, None]
    t = d.clamp(min=0)
    lv = o[:, 1].clamp(-6, 3)
    err = (o[:, 0] - t).abs()
    nll = (err * torch.exp(-lv) + lv)[wet].mean()
    dry = ((o[:, 0] - t) ** 2)[~(d > 0.3) & edge[None, :, None]].mean()
    cur = (((o[:, 2:4] - y[:, 1:3]) / 0.1) ** 2).sum(1)
    cur = torch.sqrt(1 + cur)[wet].mean()
    return nll + 0.2 * dry + 1.0 * cur, err[wet].mean()


def main(folder, out, steps, warm=None, coasts=None):
    tr, va, te = split(folder)
    if coasts:
        tr = tr + sorted(glob.glob(coasts + "/*.npz"))
    X, Y, _ = load(tr)
    Xv, Yv, _ = load(va)
    print("train", X.shape, "val", Xv.shape, "test files", len(te), flush=True)
    torch.manual_seed(0)
    rng = np.random.default_rng(0)
    net = Reader().to(memory_format=torch.channels_last)
    if warm:
        net.load_state_dict(widen(torch.load(warm)["net"], net))
    ema = copy.deepcopy(net)
    print("parameters", sum(p.numel() for p in net.parameters()))
    opt = torch.optim.AdamW(net.parameters(), RATE, weight_decay=0.02)
    sch = torch.optim.lr_scheduler.OneCycleLR(opt, RATE, total_steps=steps, pct_start=0.1)
    t0 = time.time(); run = 0
    for s in range(1, steps + 1):
        k = rng.integers(0, len(X), 16)
        x, y, edge = augment(torch.from_numpy(X[k].astype(np.float32)), torch.from_numpy(Y[k].astype(np.float32)), rng)
        loss, e = losses(net(x), y, edge)
        opt.zero_grad(); loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        opt.step(); sch.step()
        with torch.no_grad():
            for a, b in zip(ema.parameters(), net.parameters()):
                a.lerp_(b, 0.005 if s > 500 else 0.05)
        run += e.item()
        if s % EVERY == 0 or s == steps:
            with torch.no_grad():
                q = min(len(Xv), 180)
                o = ema(torch.from_numpy(Xv[:q].astype(np.float32))); y = torch.from_numpy(Yv[:q].astype(np.float32))
                wet = (y[:, 0] > 0.3); wet[:, :EDGE] = False
                rmse = ((o[:, 0] - y[:, 0])[wet] ** 2).mean().sqrt()
                u = ((o[:, 2] - y[:, 1])[wet] ** 2).mean().sqrt(); u0 = (y[:, 1][wet] ** 2).mean().sqrt()
            print(f"{s} train {run / EVERY:.3f} val mae {(o[:, 0] - y[:, 0])[wet].abs().mean():.3f} rmse {rmse:.3f} u {u:.3f}/{u0:.3f} {time.time() - t0:.0f}s", flush=True)
            run = 0
            torch.save({"net": ema.state_dict()}, out)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]), *sys.argv[4:])
