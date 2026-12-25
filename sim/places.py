"""python3 places.py DATA  -  saves the three real seabeds you can visit on the page, and a small map of each.

They were picked by eye from every() for having a clear current out to sea under the page's waves."""
import json, os, sys
import numpy as np
from PIL import Image
from atlas import tile
from generate import SX, SY
from real import every

PICK = dict(duck=("2018-12-13", "south"), sandmotor=("2014-07-02", "-1100"), pipeline=("", "598018 2396003"))
web = "../web/data"
for what, d in every(sys.argv[1]):
    id = what["place"]
    if PICK[id] == (what["day"], what["part"]):
        os.makedirs(f"{web}/{id}", exist_ok=True)
        np.round(d * 1000).astype("<i2").tofile(f"{web}/{id}/bed.bin")
        Image.fromarray(tile(d[::SX, ::SY])).save(f"{web}/{id}.webp", quality=88, method=6)
        print(id, d.shape, d.min(), d.max())
if len(sys.argv) > 2:                                             # the practice beach, as raw depths from makeBeach()
    d = np.fromfile(sys.argv[2], "<f4").reshape(192, 160)
    Image.fromarray(tile(d[::SX, ::SY])).save(f"{web}/practice.webp", quality=88, method=6)
