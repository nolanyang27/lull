"""python3 duck_drone.py OUT_DIR NET  -  the sample clip for "Try it on your own beach".

Redraws two minutes of the Duck video as one camera 120 m up would see it, writes it as MP4 and WebM, and saves
where four points of the ground land in the picture, with the survey under them. Also scores that rectangle over
all eight two-minute stretches of the recording, so the page doesn't have to lean on the one it shows."""
import json, subprocess, sys
import numpy as np
import torch
from scipy.ndimage import distance_transform_edt, map_coordinates
from scipy.interpolate import RegularGridInterpolator as Grid
import duck
from features import features
from net import Reader

W, H, F = 1280, 364, 690.0                                  # picture size and focal length, in pixels
MID = 197.0                                                 # the row the camera points at: the picture is cropped to where there is film
EYE = np.array([-60.0, 300.0, 120.0])                       # metres out to sea, along the beach, up
TILT = np.radians(27.0)
START, NEAR, FAR, LEFT, RIGHT = 0, 120.0, 340.0, 100.0, 500.0


def ground(px, py):
    """Where the line of sight through a pixel meets sea level."""
    a, b = (px - W / 2) / F, (py - MID) / F
    down = np.sin(TILT) + b * np.cos(TILT); ahead = np.cos(TILT) - b * np.sin(TILT)
    t = np.where(down > 1e-3, EYE[2] / np.maximum(down, 1e-3), np.nan)
    return EYE[0] + t * ahead, EYE[1] + t * a


def pixel(x, y):
    d, a = x - EYE[0], y - EYE[1]
    deep = d * np.cos(TILT) + EYE[2] * np.sin(TILT); fall = EYE[2] * np.cos(TILT) - d * np.sin(TILT)
    return W / 2 + F * a / deep, MID + F * fall / deep


if __name__ == "__main__":
    whole = duck.video("nov16")
    v = whole[START : START + 260]
    near = distance_transform_edt(np.isnan(v).any(0), return_distances=False, return_indices=True)
    v = v[:, near[0], near[1]]
    X, Y = ground(*np.meshgrid(np.arange(W) + 0.5, np.arange(H) + 0.5))
    i, j = (duck.XS[0] - X) / 5, (Y - duck.YS[0]) / 10
    seen = (i >= 0) & (i <= 96) & (j >= 0) & (j <= 200)
    sky = np.isnan(X) | (X > duck.XS[0])
    at = np.stack([np.nan_to_num(i), np.nan_to_num(j)])
    for name, codec in (("mp4", ["-c:v", "libx264", "-preset", "slow", "-crf", "20", "-movflags", "+faststart"]), ("webm", ["-c:v", "libvpx-vp9", "-crf", "22", "-b:v", "0"])):
        p = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", "2", "-i", "-", *codec, "-pix_fmt", "yuv420p", f"{sys.argv[1]}/drone.{name}"], stdin=subprocess.PIPE)
        for f in v:
            g = map_coordinates(f, at, order=1, mode="nearest")
            g = np.where(seen, g, np.where(sky, 0.42, 0.5))
            p.stdin.write(np.round(g * 255).astype(np.uint8).tobytes())
        p.stdin.close(); assert p.wait() == 0
    sx, sy, z = duck.survey()[:3]
    truth = Grid((sy, sx), duck.TIDE["nov16"] - z, bounds_error=False)
    x, y = np.arange(FAR, NEAR, -5.0), np.arange(LEFT, RIGHT, 10.0)
    d = truth(np.stack(np.meshgrid(y + 5, x - 2.5), -1))
    net = Reader(); net.load_state_dict(torch.load(sys.argv[2])["net"]); net.eval()
    a, b = int((duck.XS[0] - FAR) / 5), int((LEFT - duck.YS[0]) / 10)
    flat = whole[:, a : a + len(x), b : b + len(y)]
    here = truth(np.stack(np.meshgrid(duck.YS[b : b + len(y)], duck.XS[a : a + len(x)]), -1)); wet = here > 0.5
    def read(clip):
        f = features(np.nan_to_num(clip)); f[:, np.isnan(clip).any(0)] = 0
        with torch.no_grad(): return net(torch.from_numpy(f)[None])[0, 0].numpy()
    each = [float(np.abs((read(c) + read(c[..., ::-1])[:, ::-1]) / 2 - here)[wet].mean()) for c in (flat[t : t + 256] for t in range(0, 2048 - 255, 256))]
    print("two-minute stretches", np.round(each, 2), "average", round(np.mean(each), 2))
    json.dump(dict(each=[round(e, 3) for e in each], corners=[[round(float(c), 1) for c in pixel(a, b)] for a, b in ((FAR, LEFT), (FAR, RIGHT), (NEAR, RIGHT), (NEAR, LEFT))], size=[W, H], out=FAR - NEAR, along=RIGHT - LEFT,
                   rows=len(x), cols=len(y), depth=np.where(np.isfinite(d), np.round(d, 2), None).ravel().tolist()), open(f"{sys.argv[1]}/drone.json", "w"), separators=(",", ":"))
