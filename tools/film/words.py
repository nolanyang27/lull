"""python3 words.py OUT_DIR  -  the words of the video: words.json for film.js, captions.srt and the voice script."""
import json, sys

LENGTH = dict(top=23, places=20, duck=17, film=5.5, waves=7.5, stripes=11.5, timing=10.5, network=11.5, unseen=15, yours=12.5, guard=8.5, wall=13, moves=9.5, end=7, thanks=1)
r, real, years = (json.load(open(f"web/data/{f}.json")) for f in ("results", "real", "years"))
cm = lambda v: round(v * 100)
sim, duck, every = r["sim"], r["duck"]["score"], real["scores"]["all"]
LINES = [
    ("top", 0.4, "Where would you swim? The calm strip looks safest."),
    ("top", 4.4, "But if you float there for about a minute, it carries you {far} meters farther out."),
    ("top", 11.4, "This is a rip current. By one estimate, rips kill more than 100 people a year in the United States, and most people can’t recognize one."),
    ("places", 0.4, "It flows out through a gap in the sandbar. From the waves, Lull estimates the seabed, shown in yellow over the true sand."),
    ("places", 8.0, "It also works over real seabeds. This is Pipeline, under simulated waves."),
    ("places", 12.6, "This is Duck, North Carolina."),
    ("places", 16.0, "And this is the Sand Motor, in the Netherlands."),
    ("duck", 0.4, "Next, real video. Cameras at Duck filmed the waves on the day the Army Corps surveyed the seabed."),
    ("duck", 6.8, "Lull reads it live in the browser. Its average error is {real} centimeters, close to the standard method’s {std}. A guess without video is {none} off."),
    ("film", 0.4, "Here is how it works. The camera sees only the waves, never the depth."),
    ("waves", 0.4, "Each pixel flickers as waves pass. A Fourier transform separates that flicker into ten groups, by wave period."),
    ("stripes", 0.4, "Here is the key step. Stack one column of pixels over time, and each wave becomes a stripe. Waves slow down in shallow water, so the stripe bends."),
    ("timing", 0.4, "A wave’s speed tells us the depth. One pixel at a time, the estimate is off by {formula} centimeters, or {blended} when neighboring pixels are averaged."),
    ("network", 0.4, "A neural network then weighs all of these timings together. It was trained on {trained} simulated beaches. Here, its error is {net} centimeters."),
    ("unseen", 0.4, "On {kept} simulated beaches it had never seen, its average error was {sim} centimeters. A guess without video was off by {simnone}."),
    ("unseen", 8.0, "It flagged {hit}% of the clips that had a rip, and only {false}% of the calm ones."),
    ("yours", 0.4, "You can try your own clip. Mark a patch of sea, enter its size, and Lull estimates the depths. This is Duck, redrawn at an angle, with an error of {clip} centimeters."),
    ("guard", 0.4, "This mock-up shows what a lifeguard might see. Red marks where Lull reads water flowing out to sea."),
    ("wall", 0.4, "We tested Lull on {pieces} pieces of real seabed from {surveys} published surveys, under simulated waves."),
    ("wall", 7.2, "Its average error was {off} centimeters. A guess without video was off by {blind}."),
    ("moves", 0.4, "Sand also moves. At Duck, {moved}% of the surf zone was more than two meters higher in one survey than in another."),
    ("end", 0.4, "A camera and some physics can map sand we can’t see. Next comes a test on a measured rip."),
    ("thanks", 0, "Thank you."),
]
FACTS = dict(far=60, clip=31, formula=75, blended=41, net=8, trained=f"{sim['trainbeaches']:,}", kept=sim["beaches"], sim=cm(sim["mae"]), simnone=cm(sim["no video"]), hit=cm(sim["found"]), false=cm(sim["false"]), real=cm(duck["lull"]["mae"]), std=cm(duck["cbathy"]["mae"]), again=cm(duck["two days later"]["mae"]),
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
