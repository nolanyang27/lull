"""Real surveyed seabeds, cut to the size of our wave model.

    python3 real.py DATA          DATA holds copies of the three public sources (see README)

Every survey is turned to face the sea, cut to 400 m of beach and 440 m of water, and capped at 7.2 m.
The model repeats along the beach, so the two ends are blended over the last 60 m."""
import datetime, glob, os, re
import numpy as np
from scipy.interpolate import LinearNDInterpolator, RegularGridInterpolator
from scipy.io import loadmat
from scipy.ndimage import gaussian_filter, median_filter

N, M, DX, SHORE, CAP, BLEND = 192, 160, 2.5, 440.0, 7.2, 60.0
smooth = lambda t: (lambda t: t * t * (3 - 2 * t))(np.clip(t, 0, 1))


def cut(height, origin, seaward, soft=(1, 2)):
    """height(x, y) -> metres above the datum; origin is on the waterline; seaward points out to sea."""
    e = np.asarray(seaward, float) / np.hypot(*seaward)
    a = np.array([-e[1], e[0]])
    along = np.arange(int((M * DX + BLEND) / DX)) * DX - (M * DX + BLEND) / 2
    out = SHORE - np.arange(N) * DX
    sample = lambda move: height(*(origin[k] + (out[:, None] + move) * e[k] + along[None] * a[k] for k in (0, 1)))
    z = sample(0.0)
    if np.isnan(z).all():
        return None
    # put the average waterline 440 m from the first row
    move = 0.0
    for _ in range(4):
        wet = np.nan_to_num(z, nan=9) < 0
        first = np.array([out[np.where(wet[:, j])[0].max()] if wet[:, j].any() else np.nan for j in range(z.shape[1])])
        off = np.nanmean(first)
        if abs(off) < 1.5:
            break
        move += off
        z = sample(move)
    if np.isnan(z[60:176]).mean() > 0.001:
        return None
    d = -z
    n = int(BLEND / DX)
    w = smooth((np.arange(n) + 0.5) / n)[None]
    d = np.concatenate([d[:, M:] * (1 - w) + d[:, :n] * w, d[:, n:M]], 1)
    d = gaussian_filter(np.where(np.isnan(d), np.where(np.arange(N)[:, None] < 96, CAP, -1.5), d), soft, mode=("nearest", "wrap"))
    d = np.clip(d, -1.5, CAP)
    r = smooth((np.arange(N) * DX - 60) / 35)[:, None]
    return (CAP * (1 - r) + d * r).astype(np.float32)


def duck(data):
    """Duck, North Carolina: 39 surveys by the US Army Corps of Engineers, 2015 to 2019."""
    rows = loadmat(f"{data}/cbathy/cBathyTestBed/bathyTestDataSet.mat", struct_as_record=False, squeeze_me=True)["bathyTestDataSet"]
    for r in rows:
        g = r.survey.gridded
        x, y, z = (np.asarray(v, float) for v in (g.xm, g.ym, g.zi))
        day = datetime.datetime.strptime(r.surveyDateStr, "%m/%d/%y").date()
        spike = np.abs(z - median_filter(z, 5)) > 1.9            # a bad sounding, not sand
        f = RegularGridInterpolator((x, y), z.T, bounds_error=False)
        for side, mid in (("south", 230.0), ("north", 770.0)):
            near = np.abs(y - mid) <= 231
            if spike[near][:, x < 540].any() or np.isnan(z[near]).any():
                continue
            d = cut(lambda X, Y: f((X, Y)), (110.0, mid), (1, 0))
            if d is not None:
                yield dict(place="duck", day=day.isoformat(), part=side), d


def motor_surveys(data):
    """Dates and heights. File names count seconds from 1 September 2011, except the first, which is 3 August:
    the same maps appear in AeoLiS's daily files under those dates."""
    for name in sorted(glob.glob(f"{data}/aeolis-models/sandmotor/sandmotor-hindcast/bathy/z_*.txt")):
        t = int(re.findall(r"z_(\d+)", name)[0])
        yield datetime.date(2011, 9, 1) + datetime.timedelta(seconds=t) if t else datetime.date(2011, 8, 3), np.loadtxt(name)


def sandmotor(data):
    """The Sand Motor, the Netherlands: 32 surveys from August 2011 to September 2015, on a 50 m grid."""
    at = f"{data}/aeolis-models/sandmotor/sandmotor-hindcast"
    x, y = np.loadtxt(f"{at}/x.txt"), np.loadtxt(f"{at}/y.txt")
    for day, z in motor_surveys(data):
        f = RegularGridInterpolator((y[:, 0], x[0]), z, bounds_error=False)
        line = []                                                  # outermost waterline in each row
        for row in z:
            k = np.where((row[:-1] >= 0) & (row[1:] < 0))[0]
            line.append(x[0, k[-1]] + 50 * row[k[-1]] / (row[k[-1]] - row[k[-1] + 1]) if len(k) else np.nan)
        line = np.array(line)
        for mid in range(-1100, 2101, 400):
            near = np.abs(y[:, 0] - mid) <= 240
            if np.isnan(line[near]).any():
                continue
            slope, at0 = np.polyfit(y[near, 0] - mid, line[near], 1)
            if np.abs(line[near] - at0 - slope * (y[near, 0] - mid)).max() > 30:
                continue                                           # the shore bends too much for our model
            d = cut(lambda X, Y: f((Y, X)), (at0, float(mid)), (1, -slope))
            if d is not None:
                yield dict(place="sandmotor", day=day.isoformat(), part=str(mid)), d


def pipeline(data, rows=range(8, 110, 8)):
    """Ehukai Beach, Oahu: the reef of the Banzai Pipeline, from University of Hawaii surveys (Rovere's XBeach grid)."""
    text = open(f"{data}/pipe/model/pipe_waves_refined.grd").read().split("ETA=")[1:]
    X, Y = np.array([[float(v) for v in t.split()[1:]] for t in text]).reshape(2, 119, 199)
    z = np.array(open(f"{data}/pipe/model/Bathy_detail.dep").read().split(), float).reshape(120, 200)[:119, :199]
    ok = z > -900
    f = LinearNDInterpolator(np.c_[X[ok], Y[ok]], z[ok])
    sea = np.array([X[60, 0] - X[60, -1], Y[60, 0] - Y[60, -1]]); sea /= np.hypot(*sea)
    for j in rows:
        wet = np.where((z[j, :-1] < 0) & (z[j, 1:] >= 0))[0]
        if len(wet):
            d = cut(lambda A, B: f(A, B), (X[j, wet[-1]], Y[j, wet[-1]]), sea)
            if d is not None:
                yield dict(place="pipeline", day="", part=f"{X[j, wet[-1]]:.0f} {Y[j, wet[-1]]:.0f}"), d


def every(data):
    for place in (duck, sandmotor, pipeline):
        yield from place(data)
