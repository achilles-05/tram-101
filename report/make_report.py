"""Writes the two-page report. Every number comes from the saved results.

    python report/make_report.py      needs Chrome or Edge to turn the page into a PDF
"""

import json
import shutil
import statistics as st
import subprocess
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).parents[1]
DATA = ROOT / "docs" / "data"
OUT = ROOT / "docs" / "media" / "tram-101-report.pdf"
FONTS = (ROOT / "docs" / "fonts").as_uri()

BLUE, MUTE, INK, SOFT, HAIR, AMBER = "#1b6a88", "#c2cbd0", "#161c22", "#505c66", "#e6eaec", "#ffb000"
FIXES = {
    "nc_cell": ("NC Cell", "Cases that stop a tram go first. Before, the oldest case went first.", lambda f: f["busy"] * 100, "NC handler busy, %"),
    "quality": ("Quality", "30% fewer repeat faults.", lambda f: f["inputs"]["repeat_fault"] * 100, "Fault returns, %"),
    "one_system": ("Global Single Instance", "80% fewer stock record errors.", lambda f: f["shelf"], "Days waiting for parts"),
    "lean": ("Lean", "Work spread evenly over the eight stations.", lambda f: f["slowest"], "Days at slowest station"),
    "introduction": ("Product Introduction", "Build on with the old door and change it later. Before, the line waited for the new one.", lambda f: f["inputs"]["lead_days"], "Days until new doors"),
}


def quantile(values, q):
    values = sorted(values)
    at = q * (len(values) - 1)
    low = int(at)
    return values[low] + (values[min(low + 1, len(values) - 1)] - values[low]) * (at - low)


class Results:
    def __init__(self):
        data = json.loads((DATA / "experiment.json").read_text(encoding="utf-8"))
        self.factories, self.runs, self.levels = data["factories"], data["runs"], data["levels"]
        self.level = {fix: data["levels"][fix].index(data["default"][fix]) for fix in FIXES}
        self.scenarios = 2 + sum(len(levels) for levels in data["levels"].values())
        self.wins = dict.fromkeys(FIXES, 0)
        self.close = 0
        self.winner = []
        for factory in self.factories:
            ranked = sorted(FIXES, key=lambda fix: -self.saved(factory, fix))
            first, second = ranked[:2]
            self.wins[first] += 1
            self.winner.append(first)
            error = (self.error(factory, first) ** 2 + self.error(factory, second) ** 2) ** 0.5
            self.close += self.saved(factory, first) - self.saved(factory, second) < 2 * error

    def saved(self, factory, fix):
        return factory["saved"][fix][self.level[fix]]

    def error(self, factory, fix):
        return factory["error"][fix][self.level[fix]]

    def share(self, fix):
        if fix == "all":
            return [f["all_five"] / f["lost"] for f in self.factories]
        return [self.saved(f, fix) / f["lost"] for f in self.factories]


def bars(r):
    rows, top = [], max(r.wins.values())
    for i, (fix, (name, *_)) in enumerate(FIXES.items()):
        y, wide = i * 23, 180 * r.wins[fix] / top
        rows.append(
            f'<text x="0" y="{y + 13}">{name}</text>'
            f'<rect x="128" y="{y + 2}" width="{wide:.1f}" height="14" rx="2" fill="{BLUE if r.wins[fix] == top else MUTE}"/>'
            f'<text x="{134 + wide:.1f}" y="{y + 13}" class="b">{r.wins[fix]}</text>'
        )
    return f'<svg viewBox="0 0 345 116">{"".join(rows)}</svg>'


def shares(r):
    x = lambda v: 128 + 185 * max(0, v)  # noqa: E731
    out = [f'<line x1="{x(v)}" x2="{x(v)}" y1="0" y2="136" stroke="{HAIR}"/><text x="{x(v)}" y="149" text-anchor="middle">{v:.0%}</text>' for v in (0, 0.25, 0.5, 0.75, 1)]
    for i, fix in enumerate([*FIXES, "all"]):
        name = "All five together" if fix == "all" else FIXES[fix][0]
        low, mid, high = (quantile(r.share(fix), q) for q in (0.1, 0.5, 0.9))
        y, colour = i * 23 + 9, INK if fix == "all" else BLUE
        out.append(
            f'<text x="0" y="{y + 4}">{name}</text>'
            f'<line x1="{x(low):.1f}" x2="{x(high):.1f}" y1="{y}" y2="{y}" stroke="{colour}" stroke-opacity=".28" stroke-width="5" stroke-linecap="round"/>'
            f'<circle cx="{x(mid):.1f}" cy="{y}" r="4" fill="{colour}"/><text x="{x(high) + 8:.1f}" y="{y + 4}" class="b">{mid:.0%}</text>'
        )
    return f'<svg viewBox="0 0 345 153">{"".join(out)}</svg>'


def multiples(r):
    highest = max(r.saved(f, fix) for f in r.factories for fix in FIXES)
    top = next(v for v in range(40, 1000, 40) if v >= highest)
    panels = []
    for fix, (name, _, value, axis) in FIXES.items():
        xs = [value(f) for f in r.factories]
        low, high = min(xs), max(xs)
        show = "{:.1f}" if fix == "lean" else "{:.0f}"
        dots = []
        for won in (False, True):
            for f, v, winner in zip(r.factories, xs, r.winner):
                if (winner == fix) == won:
                    cx, cy = 22 + 104 * (v - low) / (high - low), 84 - 76 * max(0, r.saved(f, fix)) / top
                    dots.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="1.9" fill="{BLUE if won else MUTE}" fill-opacity="{0.95 if won else 0.6}"/>')
        panels.append(
            f'<div><b>{name}</b><svg viewBox="0 0 130 112"><line x1="20" x2="128" y1="84" y2="84" stroke="#b9c3c9"/>'
            f'<text x="17" y="87" text-anchor="end">0</text><text x="17" y="11" text-anchor="end">{top}</text>{"".join(dots)}'
            f'<text x="22" y="95">{show.format(low)}</text><text x="126" y="95" text-anchor="end">{show.format(high)}</text>'
            f'<text x="74" y="107" text-anchor="middle">{axis}</text></svg></div>'
        )
    return f'<div class="multiples">{"".join(panels)}</div>'


def e_class():
    points = {p["tram"]: date.fromisoformat(p["date"]) for p in json.loads((DATA / "eclass.json").read_text(encoding="utf-8"))["points"]}
    pace = (points[70] - points[1]).days / 69
    predicted = points[1] + timedelta(days=99 * pace)
    x = lambda d: 24 + 262 * (d - date(2013, 1, 1)).days / 3195  # noqa: E731
    y = lambda n: 112 - 92 * n / 100  # noqa: E731
    line = " ".join(f"{x(d):.1f},{y(n):.1f}" for n, d in sorted(points.items()))
    svg = (
        "".join(f'<line x1="24" x2="286" y1="{y(v)}" y2="{y(v)}" stroke="{HAIR}"/><text x="19" y="{y(v) + 3}" text-anchor="end">{v}</text>' for v in (0, 50, 100))
        + "".join(f'<text x="{x(date(year, 1, 1)):.0f}" y="125" text-anchor="middle">{year}</text>' for year in (2013, 2015, 2017, 2019, 2021))
        + f'<line x1="{x(points[1]):.1f}" y1="{y(1)}" x2="{x(predicted):.1f}" y2="{y(100)}" stroke="{SOFT}" stroke-dasharray="4 3"/>'
        + f'<polyline points="{line}" fill="none" stroke="{BLUE}" stroke-width="1.8"/>'
        + "".join(f'<circle cx="{x(d):.1f}" cy="{y(n):.1f}" r="3.4" fill="{BLUE}"/>' for n, d in points.items())
        + f'<circle cx="{x(predicted):.1f}" cy="{y(100)}" r="3.4" fill="#fff" stroke="{SOFT}" stroke-width="1.4"/>'
        + f'<text x="{x(predicted) - 7:.1f}" y="{y(100) - 7}" text-anchor="end">Steady pace: {predicted:%B %Y}</text>'
        + f'<text x="{x(points[100]) + 8:.1f}" y="{y(100) - 1}" class="b">Real: by</text>'
        + f'<text x="{x(points[100]) + 8:.1f}" y="{y(100) + 9}" class="b">1 Oct 2021</text>'
        + f'<text x="{x(points[70]) + 8:.1f}" y="{y(70) + 9}" class="b">Tram 70</text>'
        + f'<text x="{x(points[1]) + 34:.1f}" y="{y(1) - 3}" class="b">First tram</text>'
    )
    return f'<svg viewBox="0 0 345 130">{svg}</svg>', pace, predicted, round((points[100] - predicted).days / 30.44)


def where(r, fix, value):
    """The middle factory's value where a fix won, and where another one did."""
    return [st.median(value(f) for f, w in zip(r.factories, r.winner) if (w == fix) == won) for won in (True, False)]


def quality_at(r, strength):
    """Factories won by each fix if Quality had this strength and nothing else changed."""
    level = {**r.level, "quality": r.levels["quality"].index(strength)}
    best = [max(FIXES, key=lambda fix: f["saved"][fix][level[fix]]) for f in r.factories]
    return {fix: best.count(fix) for fix in FIXES}


def page(r):
    order = sorted(FIXES, key=lambda fix: -r.wins[fix])
    name = lambda fix: FIXES[fix][0]  # noqa: E731
    mid = {fix: quantile(r.share(fix), 0.5) for fix in [*FIXES, "all"]}
    low, high = quantile(r.share("all"), 0.1), quantile(r.share("all"), 0.9)
    chart, pace, predicted, gap = e_class()
    count, total = len(r.factories), len(r.factories) * r.runs * r.scenarios
    doors, slowest = where(r, "introduction", FIXES["introduction"][2]), where(r, "lean", FIXES["lean"][2])
    calm, busy = [f for f in r.factories if f["busy"] < 0.3], [f for f in r.factories if f["busy"] >= 0.6]
    rule = {when: st.median(r.saved(f, "nc_cell") / f["lost"] for f in group) for when, group in (("calm", calm), ("busy", busy))}
    fewer = st.median(r.saved(f, "quality") / f["lost"] for f in busy)
    stronger = quality_at(r, 0.5)
    # The sentences on page 2 say these things. If new results change them, the words must change too.
    assert r.wins["nc_cell"] == 0 and rule["calm"] < 0.01
    assert all(r.saved(f, "quality") > r.saved(f, "nc_cell") for f in busy)
    assert max(r.wins, key=r.wins.get) != "quality" == max(stronger, key=stronger.get)
    rows = "".join(f"<tr><th>{n}</th><td>{text}</td></tr>" for n, text, *_ in FIXES.values())
    others = ", ".join(f"{name(fix)} in {r.wins[fix]}" for fix in order[1:-1]) + f" and {name(order[-1])} in {r.wins[order[-1]] or 'none'}"
    return f"""<!doctype html><html lang="en-AU"><meta charset="utf-8"><title>Tram 101: two-page report</title><style>
@font-face {{ font-family: Barlow; src: url({FONTS}/barlow-latin-400-normal.woff2); font-weight: 400; }}
@font-face {{ font-family: Barlow; src: url({FONTS}/barlow-latin-600-normal.woff2); font-weight: 600; }}
@font-face {{ font-family: Sign; src: url({FONTS}/barlow-condensed-latin-700-normal.woff2); font-weight: 700; }}
@page {{ size: A4; margin: 0; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; font: 400 10.2pt/1.43 Barlow; color: {INK}; -webkit-print-color-adjust: exact; }}
section {{ width: 210mm; height: 296.5mm; padding: 14mm 16mm 11mm; overflow: hidden; position: relative; }}
section + section {{ break-before: page; }}
h1 {{ font: 700 24pt/1.04 Sign; margin: 0 0 3mm; }}
h2 {{ font: 700 14pt/1.1 Sign; margin: 5.2mm 0 1.5mm; }}
p {{ margin: 0 0 2mm; }}
.sub {{ background: {INK}; color: #fff; padding: 1.8mm 3.4mm; border-left: 3mm solid {AMBER}; margin-bottom: 4mm; }}
table {{ border-collapse: collapse; width: 100%; margin: 1.5mm 0 2.5mm; }}
th, td {{ text-align: left; vertical-align: top; padding: 1.1mm 2mm 1.1mm 0; border-bottom: .25mm solid {HAIR}; }}
th {{ width: 43mm; font-weight: 600; }}
b, .b {{ font-weight: 600; }}
.pair {{ display: grid; grid-template-columns: 1fr 1fr; gap: 9mm; }}
svg {{ width: 100%; display: block; }}
svg text {{ font: 400 10.4px Barlow; fill: {SOFT}; }}
svg .b {{ font-weight: 600; fill: {INK}; }}
.multiples {{ display: grid; grid-template-columns: repeat(5, 1fr); gap: 3mm; margin: 2mm 0 1mm; font-size: 8.6pt; }}
.multiples svg text {{ font-size: 9.4px; }}
.cap {{ font-size: 8.6pt; color: {SOFT}; }}
ul {{ margin: 0 0 2mm; padding-left: 4.4mm; }} li {{ margin-bottom: 1mm; }}
footer {{ position: absolute; left: 16mm; right: 16mm; bottom: 8mm; font-size: 8pt; color: {SOFT}; display: flex; justify-content: space-between; }}
a {{ color: inherit; }}
</style>
<section>
<h1>Tram 101: which fix is worth the most?</h1>
<p class="sub">Every factory number in this report is made up. This is a student project and is not connected with Alstom.</p>
<h2>The question</h2>
<p>When there is no space between stations, one stuck tram stops every tram behind it. I wanted to know which of five fixes gets the most days back, and when that answer changes. Each fix stands for the work of one Alstom cadet team.</p>
<h2>The model</h2>
<p>I built a small factory in Python with SimPy. It has 100 practice trams, 8 stations and a plan of one tram every 5 days. One person handles every NC case (a part that does not match its drawing). Faults can come back on the next tram, stock records can be wrong, one station is slower than the others, and the door is redesigned on day 150. The score is days lost: how many days late tram 100 rolls out.</p>
<table>{rows}</table>
<h2>What I ran</h2>
<p>I made {count} factories, each with its own mix of ten inputs. Every factory was run {r.runs} times with no fix, with each fix at several strengths, and with all five together, which is {total:,} runs. A factory meets the same faults and the same empty shelves whichever fix it gets, so a difference comes from the fix and not from luck. I chose the input ranges by looking only at the factories with no fix. Two of the model's answers are checked against sums done by hand, and the tests are in the repository.</p>
<h2>What came out</h2>
<p><b>{name(order[0])} was the best single fix in {r.wins[order[0]]} of {count} factories</b>, {others}. In {r.close} factories the best two were too close to call. All five together saved a median of {mid["all"]:.0%} of the lost days, and between {low:.0%} and {high:.0%} in the middle 80% of factories.</p>
<div class="pair"><div><p class="cap"><b>Factories where each fix was the best one</b></p>{bars(r)}</div>
<div><p class="cap"><b>Share of lost days saved</b> (dot: middle factory, line: middle 80%)</p>{shares(r)}</div></div>
<footer><span>Tram 101, page 1 of 2</span><span>achilles-05.github.io/tram-101</span></footer>
</section>
<section>
<h2 style="margin-top:0">Each fix does most where its own problem is biggest</h2>
{multiples(r)}
<p class="cap">One dot is one factory. The height is the days that fix saved there. Dark dots are the factories where it beat the other four.</p>
<p>Product Introduction won where the new doors took longest to arrive (a median of {doors[0]:.0f} days, against {doors[1]:.0f} in the other factories). Lean won where the slowest station needed the most time ({slowest[0]:.1f} days, against {slowest[1]:.1f}). So the ranking shows which problem was biggest in each factory. It does not say which team matters most.</p>
<p><b>The NC Cell rule never came first.</b> The order of the cases only matters when they queue. In the {len(calm)} factories where the handler was busy less than 30% of the time, the rule saved under 1% of the lost days. In the {len(busy)} where the handler was busy at least 60% of the time, it saved {rule["busy"]:.0%}. Quality saved {fewer:.0%} in those and beat it in all {len(busy)}, because fewer faults shorten the same queue. The rule is still worth having, since all it changes is the order of the work.</p>
<p>The ranking also depends on how strong I assumed each fix to be. Raise the cut in repeat faults from 30% to 50%, and Quality takes the lead with {stronger["quality"]} factories. The page has a slider for each fix, so you can put in your own guess and see the order change.</p>
<h2>What this cannot tell you</h2>
<ul><li>Nothing about the real factory in Dandenong. No input comes from Alstom.</li>
<li>Nothing about cost. A fix that saves ten days may be cheaper than one that saves forty.</li>
<li>Work can move freely between stations in the model. In a real plant, skills, tools and space get in the way.</li>
<li>Each fix is one number. Real work is slower to start and does not stay at one strength.</li></ul>
<h2>A check against real trams</h2>
<div class="pair"><div>{chart}</div><div><p>I also asked whether a steady pace predicts real deliveries. The E Class was the last 100-tram fleet built at Dandenong. Its first tram arrived on 28 June 2013 and tram 70 was in service by 10 October 2018, about {pace:.0f} days per tram.</p><p>At that pace tram 100 arrives in {predicted:%B %Y}. It was delivered by 1 October 2021, about {gap} months later.</p></div></div>
<p>This is a rough check, because the trams were ordered in batches (50, then 20, 10, 10 and 10) and the three dates mark different things. It is the reason I report days lost in a made-up factory and make no forecast for real trams.</p>
<h2>What I would want to learn at Dandenong</h2>
<p>Who decides which NC case is worked next, and what happens to the small ones that keep getting pushed back? How long is it from the first drifting part to the day someone notices? What do people stop doing by hand when every site moves to one system? And what makes a station slow in real life?</p>
<p class="cap">Sources for the E Class dates: <a href="https://en.wikipedia.org/wiki/E-class_Melbourne_tram">Wikipedia</a> (first arrival), <a href="https://x.com/yarratrams/status/1049874394036793344">Yarra Trams, 10 October 2018</a> (tram 70), <a href="https://www.railwaypro.com/wp/last-flexity-tram-delivered-to-melbourne/">Railway PRO, 5 October 2021</a> (tram 100 and the order sizes).</p>
<footer><span>Tram 101, page 2 of 2</span><span>Code: github.com/achilles-05/tram-101</span></footer>
</section></html>"""


def browser():
    names = ("chrome", "google-chrome", "chromium", "msedge")
    places = ("C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    found = next((shutil.which(n) for n in names if shutil.which(n)), None) or next((p for p in places if Path(p).exists()), None)
    return found or sys.exit("Chrome or Edge is needed to make the PDF.")


def main():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        source = Path(folder) / "report.html"
        source.write_text(page(Results()), encoding="utf-8")
        subprocess.run(
            [browser(), "--headless", "--disable-gpu", "--no-pdf-header-footer", f"--user-data-dir={folder}/profile", f"--print-to-pdf={OUT}", source.as_uri()],
            check=True, capture_output=True, timeout=90,
        )
    print(f"Wrote {OUT.relative_to(ROOT)}, {OUT.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
