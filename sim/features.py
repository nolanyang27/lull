"""What the network sees: how each wave frequency travels from pixel to pixel."""
import numpy as np

SEG = 256            # 128 s at 2 frames a second
BINS = np.arange(7, 27)
BANDS = len(BINS) // 2
CH = 5 * BANDS + 2


def features(video):
    """(time, x, y) brightness at 2 Hz -> (channels, x, y)."""
    t, n, m = video.shape
    win = np.hanning(SEG + 1)[:-1].astype(np.float32)[:, None, None]
    pw = np.zeros((BANDS, n, m)); cx = np.zeros((BANDS, n, m), complex); cy = np.zeros_like(cx)
    var = np.zeros((n, m))
    starts = range(0, t - SEG + 1, SEG // 2)
    for s in starts:
        v = video[s : s + SEG]
        v = (v - v.mean(0)) * win
        f = np.fft.rfft(v, axis=0)
        var += (np.abs(f[3:65]) ** 2).sum(0)
        f = f[BINS]
        a = np.zeros_like(f); a[:, :-1] = np.conj(f[:, :-1]) * f[:, 1:]
        b = np.zeros_like(f); b[:, :, :-1] = np.conj(f[:, :, :-1]) * f[:, :, 1:]
        p = np.abs(f) ** 2
        pw += p[0::2] + p[1::2]; cx += a[0::2] + a[1::2]; cy += b[0::2] + b[1::2]
    var += 1e-9
    vx = np.ones((n, m)); vx[:-1] = np.sqrt(var[:-1] * var[1:])
    vy = np.ones((n, m)); vy[:, :-1] = np.sqrt(var[:, :-1] * var[:, 1:])
    mean, sd = video.mean(0), video.std(0)
    lo, hi = np.percentile(mean, [10, 98])
    out = [4 * pw / var, 4 * cx.real / vx, 4 * cx.imag / vx, 4 * cy.real / vy, 4 * cy.imag / vy]
    out = np.concatenate(out + [((mean - lo) / (hi - lo + 0.03))[None], (sd / (np.percentile(sd, 95) + 1e-3))[None]])
    return out.astype(np.float32)
