"""python3 tools/readme.py  -  write the scores in web/data into README.md."""
import json, re

r = json.load(open("web/data/results.json"))
s, d = r["sim"], r["duck"]["score"]
live = json.load(open("web/data/duck/live.json"))
flow = json.load(open("web/data/duck/flow.json"))
span = lambda d: f"{min(d['outflow']):.2f} to {max(d['outflow']):.2f} m/s"
q = json.load(open("web/data/real.json"))["scores"]
y = json.load(open("web/data/years.json"))["duck"]
age = next(a for a in y["ages"] if a["days"] == [60, 100])
cm = lambda v: f"{v * 100:.0f} cm"
text = f"""**On {s['beaches']} simulated beaches kept out of training** ({s['clips']} clips), the average depth error is {cm(s['mae'])}. Guessing from the distance to the waterline, with no video, gives {cm(s['no video'])}. Of the {s['rips']} clips with a rip (0.3 m/s or more over 25 by 30 m), {s['found']:.0%} were flagged (Lull reading 0.15 m/s or more), and so were {s['false']:.0%} of the {s['calms']} clips where the real current stayed under 0.15 m/s. {s['clips'] - s['rips'] - s['calms']} clips fell in between and are left out of those two numbers. Half of the rips were placed within {s['median_miss']:.0f} m of the strongest outflow, and {s['within30']:.0%} within 30 m. The current is rougher than the depth: its error is {s['current_rmse']:.2f} m/s where a typical current is {s['current_spread']:.2f} m/s (both root mean squares).

**On {q['all']['seabeds']} pieces of real seabed under simulated waves**, the average depth error is {cm(q['all']['error'])}, and {cm(q['all']['no_video'])} for a guess with no video. They come from {q['all']['surveys']} published surveys of three coasts (one of Duck's 39 had bad soundings). Each piece was turned to face the sea, cut to 400 by 440 m, capped at 7.2 m deep, blended at the sides because the model repeats, and filmed under one random sea. None were used in training. Neighbouring pieces and dates look alike, so this is a wide test and not {q['all']['seabeds']} independent beaches.

| Coast | Surveys | Pieces | Lull | No video | Lull, to 4 m deep |
|---|---|---|---|---|---|
| Duck, North Carolina | {q['duck']['surveys']} | {q['duck']['seabeds']} | {cm(q['duck']['error'])} | {cm(q['duck']['no_video'])} | {cm(q['duck']['error_to_4m'])} |
| Sand Motor, the Netherlands (50 m grid) | {q['sandmotor']['surveys']} | {q['sandmotor']['seabeds']} | {cm(q['sandmotor']['error'])} | {cm(q['sandmotor']['no_video'])} | {cm(q['sandmotor']['error_to_4m'])} |
| Banzai Pipeline, Hawaii | {q['pipeline']['surveys']} | {q['pipeline']['seabeds']} | {cm(q['pipeline']['error'])} | {cm(q['pipeline']['no_video'])} | {cm(q['pipeline']['error_to_4m'])} |

**On real video from Duck, 16 November 2015** ({d['points']:,} grid points, compared with a survey from the same day; Lull reads the video in clips of about four minutes, each one straight and mirrored, and averages them):

| Average error | All depths | 0.5 to 2 m | 2 to 4 m | 4 to 7 m |
|---|---|---|---|---|
| Lull | {cm(d['lull']['mae'])} | {cm(d['lull']['mae 0.5-2 m'])} | {cm(d['lull']['mae 2-4 m'])} | {cm(d['lull']['mae 4-7 m'])} |
| cBathy, the standard method | {cm(d['cbathy']['mae'])} | {cm(d['cbathy']['mae 0.5-2 m'])} | {cm(d['cbathy']['mae 2-4 m'])} | {cm(d['cbathy']['mae 4-7 m'])} |
| No video, average simulated profile from the waterline | {cm(d['no video']['mae'])} | {cm(d['no video']['mae 0.5-2 m'])} | {cm(d['no video']['mae 2-4 m'])} | {cm(d['no video']['mae 4-7 m'])} |

The page reads the same video live, the same way. After the first four minutes it is off by {cm(live['together'][0])}, and after all of them by {cm(live['together'][-1])}. A test checks that the browser's code gets PyTorch's score. With only two minutes, read once, the error is {min(live['short']) * 100:.0f} to {cm(max(live['short']))} depending on which two.

cBathy is better overall, and this is its answer from one recording, without the averaging over days it is designed for. Lull is closer in the shallowest water, though that column is only {d['shallow']['points']} points. Restricted to the {d['shallow']['sure']} where cBathy trusts itself (its error estimate is under 0.5 m), the shallow errors are {cm(d['shallow']['lull'])} and {cm(d['shallow']['cbathy'])}.

This was not a blind test. Early versions did badly at Duck, and comparing its video with the simulated ones showed why: our waves came from too few directions, our cameras were too clean, and a 17-minute recording is smoother than the 2 to 4 minute clips used in training. All three were changed. The network was never trained on Duck.

The toolbox has a second recording, from 18 November. Lull does worse on it: {cm(d['two days later']['mae'])}, mostly by reading the deeper water as too shallow. That is worse than the {cm(d['two days later, no video']['mae'])} from a guess with no video. The only survey to compare with was two days old by then, so some of that may be sand that moved.

Lull also reads currents from both recordings (`sim/duck_flow.py`), over the kilometre shown on the page and in stretches of two minutes. Over the calm sea of the 16th the fastest outflow was {span(flow['nov16'])}, and none of the eight stretches reached the 0.15 m/s that counts as a flag. In the rough surf of the 18th it was {span(flow['nov18'])}, and all eight did. Nobody measured the currents, so this says it stays quiet over a quiet sea, and not that the rips it reads are where it says.

For scale: Duck was surveyed {len(y['days'])} times from May 2015 to April 2019. On the ground used in the video test, two surveys made 60 to 100 days apart differ by {cm(age['off'])} on average ({age['pairs']} pairs), and {y['moved_over_2m']:.0%} of the surf zone stood more than two metres higher in one survey than in another over the four years (`sim/years.py`)."""
t = open("README.md").read()
t = re.sub(r"## Results\n.*?\n## What it cannot do", lambda m: f"## Results\n\n{text}\n\n## What it cannot do", t, flags=re.S)
open("README.md", "w").write(t)
