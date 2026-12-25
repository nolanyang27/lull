"""python3 words.py FACTS.json OUT_DIR  -  captions (.srt and .ass) and the voice script, from one list of lines."""
import json, sys

ORDER = [("hero", 11), ("drop", 15), ("under", 22), ("facts", 12), ("out", 19), ("spot", 11), ("read", 32), ("school", 15), ("duck", 26), ("end", 13)]
LINES = [
    ("hero", 0.6, "Two patches of white water, and a calm strip in between."),
    ("hero", 5.4, "Where would you swim?"),
    ("drop", 0.6, "The calm strip looks like the easy choice. So get in, and just float."),
    ("drop", 6.2, "You haven’t swum a stroke."),
    ("drop", 9.4, "Two minutes later, you’re more than {far} meters from the beach."),
    ("under", 0.6, "That’s a rip current. To see why it’s there, look through the water."),
    ("under", 7.4, "Waves break on the sandbar and push water toward the beach."),
    ("under", 12.2, "It has to get back out, so it drains through the gap."),
    ("under", 16.4, "The gap is deep, so fewer waves break there. That’s why it looks calm."),
    ("facts", 0.5, "In one study, 22 percent of beachgoers could find the rip in front of them."),
    ("facts", 6.2, "And rips are thought to drown more than 100 people a year in the United States."),
    ("out", 0.5, "So put 72 people in one. Two groups swim, and one just floats."),
    ("out", 5.6, "Red heads straight for the sand. Yellow goes sideways first. White floats."),
    ("out", 11.0, "After five minutes, {red} red are back, and {yellow} yellow. So don’t fight it. Float to save your strength, and go sideways if you can."),
    ("spot", 0.5, "Now you try. New beach, new gap. Where’s the rip?"),
    ("spot", 5.6, "Tap it, and the water turns to glass to show you."),
    ("read", 0.8, "The sand makes the rip, and nobody on the beach can see the sand. Could a computer?"),
    ("read", 7.4, "Waves slow down in shallow water. So Lull films the surface and measures how each wave moves from pixel to pixel."),
    ("read", 16.0, "A neural network turns that into depth and current. The yellow net is its guess."),
    ("read", 23.6, "It’s off by {live} centimeters on average, and it found the main rip without seeing the bottom."),
    ("school", 0.6, "To learn that, it needed beaches where the answer is known. Very few have been measured."),
    ("school", 8.0, "So the same wave physics made up {beaches} of them, and a pretend camera filmed each one."),
    ("duck", 0.6, "Then a real one: Duck, North Carolina, in 2015."),
    ("duck", 6.6, "Lull got the video from a camera tower. It had only ever trained on made-up ones."),
    ("duck", 12.6, "This is the seabed the Army Corps measured that same day."),
    ("duck", 17.6, "Lull was off by {real} centimeters on average. The standard method gets {std}."),
    ("duck", 23.0, "But Lull learned everything it knows from beaches that don’t exist."),
    ("end", 0.6, "It can’t tell you a beach is safe. Swim near a lifeguard."),
    ("end", 6.6, "But next time you see a calm strip in the white water, you’ll know what you’re looking at."),
]


def main(facts, out):
    f = json.load(open(facts))
    start, t = {}, 0
    for name, length in ORDER:
        start[name] = t
        t += length
    rows = [[start[s] + a, text.format(**f)] for s, a, text in LINES]
    ends = [min(b[0] - 0.15, a[0] + max(2.4, len(a[1].split()) / 2.1)) for a, b in zip(rows, rows[1:] + [[t, ""]])]
    stamp = lambda s, c: f"{int(s // 3600):02d}:{int(s // 60 % 60):02d}:{int(s % 60):02d}{c}{int(round(s % 1 * 1000)) % 1000:03d}"
    with open(out + "/captions.srt", "w") as g:
        for k, ((a, text), b) in enumerate(zip(rows, ends)):
            g.write(f"{k + 1}\n{stamp(a, ',')} --> {stamp(b, ',')}\n{text}\n\n")
    with open(out + "/captions.ass", "w") as g:
        g.write("[Script Info]\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV\n"
                "Style: C,Bricolage Grotesque,56,&H00E8F1F6,&H400A0804,&H400A0804,0,3,14,0,2,640,60,44\n\n[Events]\nFormat: Layer, Start, End, Style, Text\n")
        for (a, text), b in zip(rows, ends):
            g.write(f"Dialogue: 0,{stamp(a, '.')[1:-1]},{stamp(b, '.')[1:-1]},C,{text}\n")
    fast = 0
    with open(out + "/voice-lines.md", "w") as g:
        g.write("| Start | You have | Say |\n|---|---|---|\n")
        for k, (a, text) in enumerate(rows):
            room = (rows[k + 1][0] if k + 1 < len(rows) else t) - a
            fast = max(fast, len(text.split()) / room)
            g.write(f"| {int(a // 60)}:{int(a % 60):02d} | {room:.0f} s | {text} |\n")
    print(f"{t} s, fastest line {fast * 60:.0f} words a minute")


if __name__ == "__main__":
    main(*sys.argv[1:3])
