"""python3 sound.py OUT.wav SECONDS  -  quiet surf for the video, made from filtered noise."""
import sys, wave
import numpy as np
from scipy.signal import butter, sosfilt

out, length, rate = sys.argv[1], float(sys.argv[2]), 48000
rng, n = np.random.default_rng(3), int(length * rate)
t = np.arange(n) / rate
low = lambda x, f: sosfilt(butter(2, f, fs=rate, output="sos"), x)
sides = []
for side in range(2):
    rumble = low(rng.standard_normal(n), 220) * 5
    hiss = low(rng.standard_normal(n), 2600) - low(rng.standard_normal(n), 500)
    swell, at = np.zeros(n), -4.0
    r = np.random.default_rng(9)  # the same waves in both ears, a little apart
    while at < length:
        u = t - at - 0.12 * side
        swell += r.uniform(0.5, 1) * np.where(u > 0, (u / 1.6) * np.exp(1 - u / 1.6), 0)
        at += r.uniform(6, 11)
    sides.append(rumble * (0.5 + 0.5 * swell) + hiss * (0.08 + 0.5 * swell))
s = np.stack(sides, 1)
s *= (0.16 / np.abs(s).max()) * np.minimum(1, np.minimum(t / 2, (length - t) / 2))[:, None]
with wave.open(out, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(rate)
    w.writeframes((s * 32767).astype("<i2").tobytes())
