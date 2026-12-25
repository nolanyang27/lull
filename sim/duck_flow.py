"""python3 duck_flow.py NET  -  the current Lull reads in the two real recordings from Duck, into web/data/duck/flow.json, with pictures.

Nobody measured the currents on either day, so this isn't a score. It only shows whether the reading stays quiet over a
quiet sea. Same rule as for the simulated clips: outflow averaged over 25 by 30 m, in water deeper than 0.8 m."""
import glob, json, sys
import numpy as np
import torch
from PIL import Image
from scipy.ndimage import distance_transform_edt, uniform_filter, zoom
import duck
from features import features
from net import Reader

net = Reader(); net.load_state_dict(torch.load(sys.argv[1])["net"]); net.eval()
out = {}
for day in duck.DAYS:
    v = duck.video(day)[:, :96, 50:150]                       # the kilometre of beach on the page
    blind = np.isnan(v).any(0)
    foam = float((np.nan_to_num(v) - np.nan_to_num(np.nanpercentile(v[:1024], 20, axis=0)) > 0.15)[:1024, 66:86].mean())
    fastest, maps = [], []
    for t in range(0, 2048 - 255, 256):
        f = features(np.nan_to_num(v[t : t + 256])); f[:, blind] = 0
        with torch.no_grad(): depth, _, um, _ = net(torch.from_numpy(f)[None])[0].numpy()
        s = uniform_filter(np.where(depth > 0.8, um, 0), (5, 3)); s = np.where((depth > 0.8) & ~blind, s, 0)[8:-3]
        fastest.append(round(float(-s.min()), 2)); maps.append(-s)
    alike = np.corrcoef([m[56:85].ravel() for m in maps])[np.triu_indices(8, 1)].mean()
    out[day] = dict(alike=round(float(alike), 2), outflow=fastest, foam=round(foam, 3), flagged=sum(x > 0.15 for x in fastest))
    # the film's average brightness, with the outflow averaged over all eight stretches in red
    near = distance_transform_edt(blind, return_distances=False, return_indices=True)
    big = lambda a: np.clip(zoom(a[46:], 12, order=3, mode="nearest", grid_mode=True), 0, None)
    grey = big(np.nanmean(v, 0)[near[0], near[1]])[..., None]; red = big(np.pad(np.mean(maps, 0), ((8, 3), (0, 0))))[..., None]
    k = np.clip((red - 0.1) / 0.3, 0, 1) * 0.85
    rgb = np.clip(grey * 1.35, 0, 1) * [236, 250, 252] * (1 - k) + np.array([255, 58, 34]) * k
    Image.fromarray(rgb.astype(np.uint8)).save(f"../web/data/duck/{day}.webp", quality=82)
    snap = Image.open(glob.glob(f"{duck.DATA}*Nov.{day[3:]}*snap.jpg")[0])
    w, h = snap.size; snap = snap.crop((0, int(h * 0.03), w, int(h * 0.03 + w * 0.52))); snap.thumbnail((1200, 1200)); snap.save(f"../web/data/duck/{day}-photo.webp", quality=78)
print(out)
json.dump(out, open("../web/data/duck/flow.json", "w"))
