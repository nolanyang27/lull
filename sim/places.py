"""python3 places.py DATA  -  saves the three real seabeds you can visit on the page, and a small map of each.

They were picked by hand for a clear current out to sea that Lull also reads, so they show it at its better end.
The page's wall has the rest. Two are among those 294; the Pipeline piece is cut around a channel in the reef."""
import json, os, sys
import numpy as np
from PIL import Image
from atlas import tile
from generate import SX, SY
from real import duck, pipeline, sandmotor

PICK = dict(duck=("2015-11-16", "south"), sandmotor=("2013-12-13", "-1100"), pipeline=("", "598632 2396707"))
web = "../web/data"
for what, d in (*duck(sys.argv[1]), *sandmotor(sys.argv[1]), *pipeline(sys.argv[1], [76])):
    id = what["place"]
    if PICK[id] == (what["day"], what["part"]):
        os.makedirs(f"{web}/{id}", exist_ok=True)
        np.round(d * 1000).astype("<i2").tofile(f"{web}/{id}/bed.bin")
        Image.fromarray(tile(d[::SX, ::SY])).save(f"{web}/{id}.webp", quality=88, method=6)
        print(id, d.shape, d.min(), d.max())
if len(sys.argv) > 2:                                             # the practice beach, as raw depths from makeBeach()
    d = np.fromfile(sys.argv[2], "<f4").reshape(192, 160)
    Image.fromarray(tile(d[::SX, ::SY])).save(f"{web}/practice.webp", quality=88, method=6)
