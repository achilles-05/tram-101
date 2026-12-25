"""Runs every experiment behind the site and saves the results as JSON.

    python simulation/experiment.py baseline   look at the "do nothing" runs only
    python simulation/experiment.py fixes      the five fixes in 150 factories (a few minutes)
    python simulation/experiment.py story      every choice a visitor can make, and the replay
    python simulation/experiment.py            fixes and story

The input ranges below were chosen by looking only at the baseline output, before
any fix had been run, so the ranking of the fixes could not influence them.
"""

import ctypes
import json
import os
import random
import statistics as st
import sys
import time
from itertools import product
from multiprocessing import Pool
from pathlib import Path

from factory import PLANNED_FINISH, STATIONS, TAKT, TRAMS, Factory, Fixes, run, station_work

DATA = Path(__file__).parents[1] / "docs" / "data"

FACTORIES = 150
RUNS = 40  # runs per factory and scenario, with the same 40 seeds everywhere
STORY_RUNS = 100
WORKERS = max(1, (os.cpu_count() or 2) * 3 // 4)  # leaves some of the computer free

# Made-up ranges. Each factory takes one value from each.
RANGES = {
    "new_fault": (0.04, 0.20),
    "repeat_fault": (0.30, 0.70),
    "stops_line": (0.20, 0.50),
    "case_days": (0.6, 2.8),
    "record_error": (0.005, 0.025),
    "reorder_days": (2.0, 8.0),
    "slow_extra": (0.2, 1.4),
    "lead_days": (10.0, 50.0),
    "retrofit_days": (0.5, 2.0),
    "spread": (0.05, 0.20),
}

FIXES = ("nc_cell", "quality", "one_system", "lean", "introduction")
DEFAULT = {"nc_cell": 1.0, "quality": 0.3, "one_system": 0.8, "lean": 1.0, "introduction": 1.0}
FIFTHS, TENTHS = [0.2, 0.4, 0.6, 0.8, 1.0], [n / 10 for n in range(1, 11)]
LEVELS = {"nc_cell": FIFTHS, "quality": TENTHS, "one_system": FIFTHS, "lean": FIFTHS, "introduction": FIFTHS}

# The choices a visitor can make in the story.
STORY_LEAN = [0, 0.25, 0.5, 0.75, 1]
STORY_FIRST_TRAM = [None, *range(20, 53, 2)]


def made_up_factories(count=FACTORIES, seed=101):
    """Latin hypercube: every input is spread evenly over its range, then shuffled."""
    rng = random.Random(seed)
    columns = {}
    for name, (low, high) in RANGES.items():
        slots = [(n + rng.random()) / count for n in range(count)]
        rng.shuffle(slots)
        columns[name] = [low + (high - low) * slot for slot in slots]
    return [Factory(**{name: columns[name][n] for name in RANGES}) for n in range(count)]


def average(factory, fixes, runs=RUNS):
    return [run(factory, fixes, seed) for seed in range(runs)]


def study_factory(factory):
    base = average(factory, Fixes())
    base_lost = [r.days_lost for r in base]

    def saved(fixes):
        gains = [b - r.days_lost for b, r in zip(base_lost, average(factory, fixes))]
        return round(st.mean(gains), 2), round(st.stdev(gains) / RUNS**0.5, 2)

    single = {fix: [saved(Fixes(**{fix: level})) for level in LEVELS[fix]] for fix in FIXES}
    return {
        "inputs": {name: round(getattr(factory, name), 4) for name in RANGES},
        "lost": round(st.mean(base_lost), 2),
        "busy": round(st.mean(r.handler_busy for r in base), 3),
        "shelf": round(st.mean(sum(s[3] - s[2] for s in r.stops if s[4] == "part") for r in base), 1),
        "slowest": round(max(station_work(factory)), 2),
        "saved": {fix: [gain for gain, _ in rows] for fix, rows in single.items()},
        "error": {fix: [error for _, error in rows] for fix, rows in single.items()},
        "all_five": saved(Fixes(**DEFAULT))[0],
    }


def study_story(choice):
    nc, quality, one_system, lean, first_tram = choice
    runs = average(
        Factory(),
        Fixes(nc, 0.3 * quality, 0.8 * one_system, lean, 0.0, first_tram),
        STORY_RUNS,
    )
    return [
        round(st.mean(r.days_lost for r in runs), 1),
        round(st.mean(r.parts_wait for r in runs), 1),
        round(st.mean(r.retrofits for r in runs), 1),
    ]


def replay(line):
    """One saved run, small enough to send to a browser."""
    return {
        "days_lost": round(line.days_lost, 1),
        "arrive": [[round(day, 1) for day in row] for row in line.arrive],
        "leave": [[round(day, 1) for day in row] for row in line.leave],
        "stops": [[i, k, round(a, 1), round(b, 1), why] for i, k, a, b, why in line.stops],
        "handler": [[round(day, 1), k, round(days, 1)] for day, k, days in line.handler_log],
    }


def typical_seed(*scenarios):
    """The seed whose runs are closest to the average of each scenario."""
    lost = [[r.days_lost for r in average(Factory(), fixes, STORY_RUNS)] for fixes in scenarios]
    means = [st.mean(row) for row in lost]
    return min(range(STORY_RUNS), key=lambda s: sum(abs(row[s] - m) for row, m in zip(lost, means)))


def save(name, data):
    path = DATA / name
    path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(f"  {path.name}: {path.stat().st_size / 1024:.0f} KB")


def baseline_of(factory):
    runs = average(factory, Fixes(), 12)
    return st.mean(r.days_lost for r in runs), st.mean(r.handler_busy for r in runs)


def look_at_baseline():
    with Pool(WORKERS, initializer=full_speed) as pool:
        rows = pool.map(baseline_of, [*made_up_factories(), Factory()], chunksize=4)
    story = rows.pop()
    print(f"story factory: {story[0]:.0f} days lost, handler busy {story[1]:.0%}")
    for label, column in (("days lost", 0), ("handler busy", 1)):
        values = sorted(row[column] for row in rows)
        marks = [values[int(q * (len(values) - 1))] for q in (0, 0.1, 0.25, 0.5, 0.75, 0.9, 1)]
        print(f"{label:>13}: " + "  ".join(f"{v:7.2f}" for v in marks))


def full_speed():
    """Windows slows down programs that have no window. This asks it not to, for this program only."""
    if sys.platform == "win32":
        kernel = ctypes.WinDLL("kernel32")
        kernel.GetCurrentProcess.restype = ctypes.c_void_p
        kernel.SetProcessInformation.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32]
        no_throttling = (ctypes.c_uint32 * 3)(1, 1, 0)
        kernel.SetProcessInformation(kernel.GetCurrentProcess(), 4, no_throttling, ctypes.sizeof(no_throttling))


def run_fixes(pool):
    print("Five fixes in 150 made-up factories")
    factories = []
    for result in pool.imap(study_factory, made_up_factories()):
        factories.append(result)
        if len(factories) % 30 == 0:
            print(f"  {len(factories)} of {FACTORIES}", flush=True)
    save(
        "experiment.json",
        {
            "made_up": True,
            "runs": RUNS,
            "levels": LEVELS,
            "default": DEFAULT,
            "ranges": RANGES,
            "factories": factories,
        },
    )


def run_story(pool):
    print("The story factory, for every choice a visitor can make")
    choices = list(product((0, 1), (0, 1), (0, 1), STORY_LEAN, STORY_FIRST_TRAM))
    results = pool.map(study_story, choices, chunksize=4)
    save(
        "story.json",
        {
            "made_up": True,
            "runs": STORY_RUNS,
            "stations": STATIONS,
            "takt": TAKT,
            "work": [round(days, 2) for days in station_work(Factory())],
            "lean": STORY_LEAN,
            "first_tram": STORY_FIRST_TRAM,
            "results": {
                ",".join(str(x) for x in (*choice[:4], choice[4] or "wait")): result
                for choice, result in zip(choices, results)
            },
        },
    )

    print("Two saved runs for the replay")
    nothing, all_five = Fixes(), Fixes(**DEFAULT)
    seed = typical_seed(nothing, all_five)
    save(
        "replay.json",
        {
            "made_up": True,
            "trams": TRAMS,
            "takt": TAKT,
            "planned_finish": PLANNED_FINISH,
            "seed": seed,
            "nothing": replay(run(fixes=nothing, seed=seed)),
            "all_five": replay(run(fixes=all_five, seed=seed)),
        },
    )


def main(parts):
    if "baseline" in parts:
        return look_at_baseline()
    full_speed()
    DATA.mkdir(parents=True, exist_ok=True)
    start = time.time()
    with Pool(WORKERS, initializer=full_speed) as pool:
        if "story" in parts or not parts:
            run_story(pool)
        if "fixes" in parts or not parts:
            run_fixes(pool)
    print(f"Done in {(time.time() - start) / 60:.1f} minutes")


if __name__ == "__main__":
    main(sys.argv[1:])
