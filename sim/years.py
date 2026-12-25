"""python3 years.py DATA  -  how much two real seabeds moved between surveys, and the maps for the page to replay."""
import datetime, json, sys
import numpy as np
from scipy.io import loadmat
from scipy.ndimage import median_filter
from real import motor_surveys

data, web = sys.argv[1], "../web/data"
LOW, STEP = -11.0, 0.06                                    # stored as one byte, 6 cm to a step
pack = lambda z: np.clip(np.round((z - LOW) / STEP), 0, 255).astype(np.uint8)

# Duck: rows run out to sea, columns along the beach
rows = loadmat(f"{data}/cbathy/cBathyTestBed/bathyTestDataSet.mat", struct_as_record=False, squeeze_me=True)["bathyTestDataSet"]
x, y = (np.asarray(v, float) for v in (rows[0].survey.gridded.xm, rows[0].survey.gridded.ym))
day = [datetime.datetime.strptime(r.surveyDateStr, "%m/%d/%y").date() for r in rows]
Z = np.array([np.asarray(r.survey.gridded.zi, float) for r in rows])
smooth = np.array([median_filter(np.nan_to_num(z), 5) for z in Z])
bad = ~(np.abs(Z - smooth) < 1.9)                          # single wild soundings, up to 340 m deep
seen = np.where(bad, np.nan, Z)
sea = x <= 700
np.stack([pack(np.where(bad, smooth, Z)[k][:, sea].T) for k in range(len(Z))]).tofile(f"{web}/duck-years.bin")

# The same ground as the video test: 80 to 500 m, no pier, at least half a metre of water that day
ground = (np.abs(y - 515) > 60)[:, None] & (x <= 500)
pairs = []
for i in range(len(Z)):
    for j in range(i + 1, len(Z)):
        ok = ground & (0.2875 - seen[i] > 0.5) & np.isfinite(seen[j])
        low = ok & (0.2875 - seen[i] < 2)
        off = np.abs(seen[j] - seen[i])
        pairs.append(((day[j] - day[i]).days, off[ok].mean(), off[low].mean()))
pairs = np.array(pairs)
ages = []
for a, b in ((0, 15), (15, 30), (30, 60), (60, 100), (100, 200), (200, 400), (400, 1500)):
    k = (pairs[:, 0] >= a) & (pairs[:, 0] < b)
    ages.append(dict(days=[a, b], pairs=int(k.sum()), off=round(float(pairs[k, 1].mean()), 3), shallow=round(float(pairs[k, 2].mean()), 3)))
surf = ground & (x >= 130) & (x <= 360)
span = (np.nanmax(seen, 0) - np.nanmin(seen, 0))[surf]
duck = dict(rows=int(sea.sum()), cols=len(y), dx=float(x[1] - x[0]), dy=float(y[1] - y[0]), days=[d.isoformat() for d in day], ages=ages,
            points=[[int(d), round(float(o), 3)] for d, o, _ in pairs], moved_over_2m=round(float((span > 2).mean()), 3), typical_span=round(float(np.median(span)), 2), most=round(float(span.max()), 2),
            lull=json.load(open(f"{web}/results.json"))["duck"]["score"]["lull"]["mae"])

# The Sand Motor
days, S = map(list, zip(*motor_surveys(data))); S = np.array(S)
sx = np.loadtxt(f"{data}/aeolis-models/sandmotor/sandmotor-hindcast/x.txt")[0]
np.stack([pack(z.T) for z in S]).tofile(f"{web}/sandmotor-years.bin")


def shore(z):
    k = [np.where((r[:-1] >= 0) & (r[1:] < 0))[0][-1] for r in z]
    return np.array([sx[i] + 50 * r[i] / (r[i] - r[i + 1]) for i, r in zip(k, z)])


lines = np.array([shore(z) for z in S]); tip = lines[1].argmax()
cube = (S[-1] - S[1]) * 2500
motor = dict(rows=S.shape[2], cols=S.shape[1], dx=50.0, dy=50.0, days=[d.isoformat() for d in days], back=round(float(lines[1, tip] - lines[-1, tip])),
             tip=[round(float(l[tip])) for l in lines], built=round(float(cube[cube > 0].sum() / 1e6), 1), worn=round(float(-cube[cube < 0].sum() / 1e6), 1))
json.dump(dict(low=LOW, step=STEP, duck=duck, sandmotor=motor), open(f"{web}/years.json", "w"), separators=(",", ":"))
print(json.dumps({**duck, "points": len(pairs), "days": len(day)}, indent=1), {k: v for k, v in motor.items() if k != "days"}, bad.sum(), bad.size)
