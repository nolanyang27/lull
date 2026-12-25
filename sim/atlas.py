"""python3 atlas.py SIMS COASTS EACH.npz  -  small maps of seabeds, coloured like the page's, packed into pictures."""
import glob, json, sys
import numpy as np
from PIL import Image
from scipy.ndimage import zoom
from train import EDGE, split

SAND, MID, DEEP = (np.array(c, float) for c in ((232, 176, 112), (38, 104, 112), (6, 22, 32)))
soft = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))[..., None]


def colour(depth, flow=None, lines=True):
    """The same colours as chart() in draw.js. Red is water flowing out to sea."""
    t = np.clip(depth, 0, 7) / 6
    c = np.where((t < 0.4)[..., None], SAND + (MID - SAND) * soft(0.05, 0.4, t), MID + (DEEP - MID) * soft(0.4, 1, t))
    c = np.where((depth < 0.05)[..., None], np.array([120, 88, 58.0]), c)
    if flow is not None:
        o = soft(0.1, 0.45, -flow) * 0.9 * (depth > 0.3)[..., None]
        c = c + (np.array([255, 70, 44.0]) - c) * o
    if lines:
        c = c + 34 * ((depth > 0.1) & (np.abs(depth % 1 - 0.5) > 0.47))[..., None]
    return np.clip(c, 0, 255).astype(np.uint8)


def tile(depth, flow=None, scale=2, lines=True):
    d = zoom(depth[EDGE:].astype(float), scale, order=1); f = None if flow is None else zoom(flow[EDGE:].astype(float), scale, order=1)
    return colour(d, f, lines)


def pack(tiles, cols, name, quality=82):
    h, w = tiles[0].shape[:2]
    rows = -(-len(tiles) // cols)
    sheet = np.zeros((rows * h, cols * w, 3), np.uint8); sheet[:] = (4, 8, 10)
    for k, t in enumerate(tiles):
        r, c = divmod(k, cols); sheet[r * h : r * h + h, c * w : c * w + w] = t
    Image.fromarray(sheet).save(name, quality=quality, method=6)
    print(name, sheet.shape)


if __name__ == "__main__":
    web = "../web/data"
    if sys.argv[3] != "-":
        z = np.load(sys.argv[3])
        pack([tile(d, u) for d, u in zip(z["Y"][:, 0], z["Y"][:, 1])], 21, f"{web}/real-sand.webp")
        pack([tile(d, u) for d, u in zip(z["O"][:, 0], z["O"][:, 2])], 21, f"{web}/real-read.webp")
    beds = [y[0] for f in split(sys.argv[1])[0] + sorted(glob.glob(sys.argv[2] + "/*.npz")) for y in np.load(f)["y"][::3]]
    print(len(beds), "training beaches")
    pack([colour(d[EDGE::3, ::2].astype(float), None, False) for d in beds], 113, f"{web}/training.webp", 76)
