"""python3 words.py OUT_DIR  -  the words of the video: words.json for film.js, captions.srt and the voice script."""
import json, sys

LENGTH = dict(top=23, places=20, duck=17, days=15, film=6, waves=8, stripes=12, timing=11, network=12, yours=13, guard=9, wall=13, moves=10, end=8)
r, real, years = (json.load(open(f"web/data/{f}.json")) for f in ("results", "real", "years"))
cm = lambda v: round(v * 100)
sim, duck, every = r["sim"], r["duck"]["score"], real["scores"]["all"]
LINES = [
    ("top", 0.4, "Where would you swim? The calm strip looks safe."),
    ("top", 4.4, "You float for about a minute, and it carries you {far} meters farther out."),
    ("top", 11.4, "That’s a rip current. One estimate puts them at more than 100 deaths a year in the US, and most people can’t spot one."),
    ("places", 0.4, "It runs out through a gap in the sandbar. Lull finds it from the waves. Yellow is its reading, over the true sand."),
    ("places", 8.0, "It works over real seabeds too. This is Pipeline, with simulated waves."),
    ("places", 12.6, "Duck, in North Carolina."),
    ("places", 16.0, "And the Sand Motor, in the Netherlands."),
    ("duck", 0.4, "Now real video. Cameras at Duck filmed the waves the day the Army Corps measured the seabed."),
    ("duck", 6.8, "Lull reads it live in the browser, and ends up {real} centimeters off. The standard method gets {std}. A guess with no video gets {none}."),
    ("days", 0.4, "We asked it for currents too. On the calm day it flagged nothing. Two days later, in rough surf, it flagged every stretch."),
    ("days", 8.2, "Nobody measured them, so we can’t say it’s right. Its depths were worse that day, {again} centimeters off."),
    ("film", 0.4, "Here’s how. A camera films the waves. There’s no depth in it anywhere."),
    ("waves", 0.4, "Each pixel flickers as waves go by. A Fourier transform sorts the flicker into ten groups."),
    ("stripes", 0.4, "Now the trick. Stack one column of pixels over time, and every stripe is a wave. In shallow water it slows down, and its stripe bends."),
    ("timing", 0.4, "Speed gives you depth. One pixel at a time, that’s off by {formula} centimeters, or {blended} with the neighbors averaged in."),
    ("network", 0.4, "So a neural network weighs all the timings together. It trained on {trained} beaches we made up. Here it’s off by {net} centimeters."),
    ("yours", 0.4, "You can try your own clip. Mark a patch of sea, say how big it is, and Lull paints the depths back on. This one is Duck, redrawn at a slant: {clip} centimeters off."),
    ("guard", 0.4, "For a lifeguard it could look like this, with red where Lull reads water running out. It’s a mock-up."),
    ("wall", 0.4, "We tested it on {pieces} pieces of real seabed, from {surveys} published surveys, under simulated waves."),
    ("wall", 7.2, "It was {off} centimeters off on average. A guess with no video is {blind} off."),
    ("moves", 0.4, "And sand moves. At Duck, {moved}% of the surf zone was more than two meters higher in one survey than in another."),
    ("end", 0.4, "A camera and some physics can read sand you can’t see. Next, we want to test it on a measured rip."),
]
FACTS = dict(far=60, clip=27, formula=75, blended=41, net=8, trained=f"{sim['trainbeaches']:,}", kept=sim["beaches"], sim=cm(sim["mae"]), real=cm(duck["lull"]["mae"]), std=cm(duck["cbathy"]["mae"]), again=cm(duck["two days later"]["mae"]),
             none=cm(duck["no video"]["mae"]), pieces=every["seabeds"], surveys=every["surveys"], off=cm(every["error"]), blind=cm(every["no_video"]),
             moved=round(years["duck"]["moved_over_2m"] * 100), back=years["sandmotor"]["back"])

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
