"""Real beach: Argus tower video at Duck, North Carolina, with a same-day survey.

Data: CIRN cBathy-Toolbox (Holman et al.), US Army Corps Field Research Facility.
"""
import glob, os
import h5py
import numpy as np
import scipy.io
from scipy.spatial import Delaunay

DATA = os.environ.get("CBATHY", "/root/data/cbathy") + "/DemoData/"
DAYS = {"nov16": "1447691340", "nov18": "1447862340"}
# Measured on the 16th (m, NAVD88). For the 18th the toolbox lists only a prediction, 1.2 cm higher than its own for the 16th.
TIDE = {"nov16": 0.2875, "nov18": 0.2994}
XS = np.arange(560, 79, -5.0)          # offshore row first, like the simulator
YS = np.arange(-500, 1501, 10.0)


def video(day):
    f = h5py.File(glob.glob(DATA + DAYS[day] + "*.mat")[0])
    xyz, raw, cam = f["XYZ"][()], f["RAW"][()].astype(np.float32) / 255, f["CAM"][()].ravel()
    X, Y = np.meshgrid(XS, YS, indexing="ij")
    want = np.c_[X.ravel(), Y.ravel()]
    out = np.full((raw.shape[1], len(want)), np.nan, np.float32)
    for c in np.unique(cam):                                   # never blend across a camera seam
        k = np.where(cam == c)[0]
        tri = Delaunay(xyz[:2, k].T)
        s = tri.find_simplex(want)
        ok = np.where(s >= 0)[0]
        T = tri.transform[s[ok]]
        b = np.einsum("nij,nj->ni", T[:, :2], want[ok] - T[:, 2])
        w = np.c_[b, 1 - b.sum(1)]
        v = tri.simplices[s[ok]]
        size = np.ptp(xyz[:2, k][:, v], axis=2).max(0)
        ok, w, v = ok[size < 40], w[size < 40], v[size < 40]
        out[:, ok] = np.einsum("nkt,nk->tn", raw[k][v], w)
    return out.reshape(-1, len(XS), len(YS))


def survey():
    """Seabed elevation (NAVD88) and the measured tide on 16 November 2015."""
    s = scipy.io.loadmat(DATA + "bathyTestDataSubSet_Nov16_2015.mat")["bathyTestDataSubSet"][0, 0]
    g = s["survey"][0, 0]["gridded"][0, 0]
    return g["xm"].ravel(), g["ym"].ravel(), g["zi"], float(s["env"][0, 0]["tideMeas"][0, 0]), s["survey"][0, 0]["raw"][0, 0]


def cbathy():
    b = scipy.io.loadmat(DATA + "cBathyOutputDemo.mat")["bathy"][0, 0]
    return b["xm"].ravel(), b["ym"].ravel(), b["fCombined"][0, 0]["h"], b["fCombined"][0, 0]["hErr"]
