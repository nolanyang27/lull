"""python3 words.py OUT_DIR  -  the words of the video: words.json for film.js, captions.srt and the voice script."""
import json, sys

LENGTH = dict(top=29, sea=12, film=14, waves=14, timing=26, network=18, answer=13, learn=14, duck=26, end=9)
r = json.load(open("web/data/results.json"))
cm = lambda v: round(v * 100)
sim, duck = r["sim"], r["duck"]["score"]
LINES = [
    ("top", 0.4, "Where would you swim? The calm strip looks safe."),
    ("top", 4.4, "You float for a little over a minute, and it carries you about 85 meters farther out."),
    ("top", 11.0, "It’s a gap in the sandbar, and you can’t see it from the beach. One estimate puts rip deaths in the US at more than 100 a year."),
    ("top", 20.6, "Lull finds the gap by watching the waves. The yellow net is its guess. The sand underneath is the real thing."),
    ("sea", 0.4, "First we need a beach where we know the answer, so the code makes one. Nothing in it mentions a rip, but one forms at the gap."),
    ("film", 0.4, "Then a pretend camera films it: forty pixels across, in black and white."),
    ("film", 6.6, "From here on, this tiny video is all Lull gets. The depth isn’t in it."),
    ("waves", 0.4, "Take one pixel. It flickers as the waves go by."),
    ("waves", 5.0, "A Fourier transform sorts that flicker into ten groups, from long swell to short chop."),
    ("timing", 0.4, "Here’s the trick. Waves slow down in shallow water."),
    ("timing", 5.0, "The next pixel in sees the same wave 0.8 seconds later. The delay gives the speed, and the speed gives the depth."),
    ("timing", 14.2, "Do that everywhere and you get the map on the right. It’s off by {formula} centimeters. Averaging each pixel with its neighbors gets that to {blended}."),
    ("network", 0.4, "So a neural network looks at every pixel’s timing together. 52 maps go in."),
    ("network", 7.4, "It weighs them at three sizes. Four maps come out: depth, two directions of current, and how unsure it is."),
    ("answer", 0.4, "On this beach, that brings the error down to {net} centimeters."),
    ("answer", 6.4, "And it found the main rip, though it can miss smaller ones."),
    ("learn", 0.4, "It learned on {trained} beaches that don’t exist."),
    ("learn", 5.4, "We kept {kept} more away from it as a test. On those, its depth is off by {sim} centimeters on average."),
    ("duck", 0.4, "Then a real one: Duck, North Carolina. The Army Corps measured the seabed there the same day the waves were filmed."),
    ("duck", 9.0, "Lull was off by {real} centimeters. The standard method gets {std}."),
    ("duck", 13.4, "On a second recording it was off by {again}. A guess with no video does better."),
    ("duck", 18.8, "It isn’t a blind test either. Early scores here helped us fix the pretend cameras."),
    ("end", 0.4, "It can’t tell you a beach is safe, and it hasn’t read a real rip yet. That’s the next test."),
]
FACTS = dict(formula=75, blended=41, net=8, trained=f"{sim['trainbeaches']:,}", kept=sim["beaches"], sim=cm(sim["mae"]), real=cm(duck["lull"]["mae"]), std=cm(duck["cbathy"]["mae"]), again=cm(duck["two days later"]["mae"]))

out = sys.argv[1]
rows = [(p, a, text.format(**FACTS)) for p, a, text in LINES]
json.dump([dict(part=p, at=a, text=x) for p, a, x in rows], open("tools/film/words.json", "w"), ensure_ascii=False, indent=1)
start, t = {}, 0
for name, n in LENGTH.items():
    start[name] = t; t += n
times = [start[p] + a for p, a, _ in rows] + [t]
stamp = lambda s: f"00:{int(s // 60):02d}:{int(s % 60):02d},{int(round(s % 1 * 1000)):03d}"
with open(out + "/captions.srt", "w") as srt, open(out + "/voice-lines.md", "w") as md:
    md.write("| Start | You have | Say |\n|---|---|---|\n")
    for k, (_, _, x) in enumerate(rows):
        a, b = times[k], times[k + 1]
        srt.write(f"{k + 1}\n{stamp(a)} --> {stamp(min(b - 0.1, a + max(2.5, len(x.split()) / 2)))}\n{x}\n\n")
        md.write(f"| {int(a // 60)}:{int(a % 60):02d} | {b - a:.0f} s | {x} |\n")
print(t, "s; fastest line", round(max(60 * len(x.split()) / (times[k + 1] - times[k]) for k, (_, _, x) in enumerate(rows))), "words a minute")
