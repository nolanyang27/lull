"""python3 words.py OUT_DIR  -  the words of the video: words.json for film.js, captions.srt and the voice script."""
import json, sys

LENGTH = dict(top=23, places=22, film=7, waves=10, stripes=12, timing=13, network=14, learn=11, wall=16, moves=18, duck=20, end=9)
r, real, years = (json.load(open(f"web/data/{f}.json")) for f in ("results", "real", "years"))
cm = lambda v: round(v * 100)
sim, duck, every = r["sim"], r["duck"]["score"], real["scores"]["all"]
LINES = [
    ("top", 0.4, "Where would you swim? The calm strip looks safe."),
    ("top", 4.4, "You float for a little over a minute, and it carries you about 85 meters farther out."),
    ("top", 11.4, "Under you is a gap in the sandbar that nobody on the beach can see. One estimate puts rip current deaths in the US at more than 100 a year."),
    ("places", 0.4, "Lull finds the gap by watching the waves. The yellow net is its reading. The sand underneath is the truth."),
    ("places", 8.0, "It works over real seabeds too. This is Banzai Pipeline, from surveys, with simulated waves."),
    ("places", 13.2, "Duck, in North Carolina."),
    ("places", 17.6, "And the Sand Motor, in the Netherlands."),
    ("film", 0.4, "Here’s how. A camera films the waves: forty pixels across, and no depth in it anywhere."),
    ("waves", 0.4, "Each pixel flickers as waves go by. A Fourier transform sorts the flicker into ten groups, from long swell to short chop."),
    ("stripes", 0.4, "Now the trick. Stack one column of pixels over time, and every stripe is a wave. In shallow water the wave slows down, and its stripe bends."),
    ("timing", 0.4, "Speed gives you depth. But one pixel at a time, that’s off by {formula} centimeters on average, or {blended} with the neighbors averaged in."),
    ("network", 0.4, "So a neural network weighs all the timings together. 52 maps go in. Depth, current and doubt come out. Here it’s off by {net} centimeters."),
    ("learn", 0.4, "It learned on {trained} beaches that don’t exist. Watch it practice, tested on three real seabeds it never trained on."),
    ("wall", 0.4, "Then we gave it {pieces} pieces of real seabed from {surveys} published surveys, under simulated waves."),
    ("wall", 8.2, "It was off by {off} centimeters on average. A guess with no video is off by {blind}."),
    ("moves", 0.4, "Why keep looking? Because sand moves. At Duck, {moved}% of the surf zone rose or fell by more than two meters in four years."),
    ("moves", 10.4, "This hook of sand, built by the Dutch, lost {back} meters off its tip in four."),
    ("duck", 0.4, "Last, real video. Cameras at Duck filmed the waves on the day the Army Corps measured the seabed."),
    ("duck", 7.6, "Lull was off by {real} centimeters. The standard method gets {std}, and a guess with no video {none}."),
    ("duck", 14.6, "On a recording from two days after the survey, Lull did worse: {again}."),
    ("end", 0.4, "A camera and some physics can read sand that nobody on the beach can see. Next, we want to test it on a real rip."),
]
FACTS = dict(formula=75, blended=41, net=8, trained=f"{sim['trainbeaches']:,}", kept=sim["beaches"], sim=cm(sim["mae"]), real=cm(duck["lull"]["mae"]), std=cm(duck["cbathy"]["mae"]), again=cm(duck["two days later"]["mae"]),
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
