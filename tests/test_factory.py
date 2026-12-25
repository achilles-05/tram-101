"""Checks on the factory model, including two answers worked out by hand."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "simulation"))
from factory import DOORS, STATIONS, TAKT, TESTING, TRAMS, WORK, Factory, Fixes, run, station_work  # noqa: E402

PERFECT = Factory(
    new_fault=0, repeat_fault=0, record_error=0, slow_extra=0, lead_days=0, retrofit_days=0, spread=0
)


def but(factory=PERFECT, **changes):
    return Factory(**{**factory.__dict__, **changes})


def test_perfect_factory_loses_no_days():
    assert run(PERFECT).days_lost == pytest.approx(0)


def test_slow_station_matches_hand_calculation():
    # Wiring needs 4.4 + 1.6 = 6 days. Tram 1 arrives there on day 20 and leaves on day 26.
    # Tram 100 leaves 99 * 6 days later, then needs 4.5 + 4.2 + 4.1 more days.
    finish = 26 + 99 * 6 + WORK[DOORS] + WORK[6] + WORK[TESTING]
    assert run(but(slow_extra=1.6)).finish == pytest.approx(finish)


def test_waiting_for_new_doors_matches_hand_calculation():
    # On plan, tram 26 reaches the doors on day 150 and waits 40 days. After that the slowest
    # station (paint, 4.6 days) sets the pace, so 0.4 days are won back on each later tram.
    line = run(but(lead_days=40))
    assert line.parts_wait == pytest.approx(40)
    assert 0 < line.days_lost < 40


def test_building_on_means_retrofits_and_no_wait():
    line = run(but(lead_days=40, retrofit_days=1), Fixes(introduction=1))
    assert line.parts_wait == 0
    assert line.retrofits == 8  # one tram every five days for forty days


def test_a_later_start_for_the_new_door_means_less_waiting_and_more_retrofits():
    lines = [run(Factory(), Fixes(first_new_door=tram), seed=5) for tram in (20, 30, 40, 50)]
    waits = [line.parts_wait for line in lines]
    retrofits = [line.retrofits for line in lines]
    assert waits == sorted(waits, reverse=True) and waits[-1] == 0
    assert retrofits == sorted(retrofits) and retrofits[-1] > retrofits[0]


def test_one_tram_per_station_and_no_overtaking():
    line = run(seed=3)
    for k in range(len(STATIONS)):
        for i in range(1, TRAMS):
            assert line.arrive[i][k] >= line.leave[i - 1][k] - 1e-9


def test_no_tram_runs_ahead_of_the_plan():
    line = run(seed=4)
    for i in range(TRAMS):
        for k in range(len(STATIONS)):
            assert line.leave[i][k] >= (i + k + 1) * TAKT - 1e-9


def test_trams_roll_out_with_every_case_closed():
    line = run(seed=6)
    for case in line.cases:
        if case.tram < TRAMS:
            assert case.closed_on is not None
            assert case.closed_on <= line.leave[case.tram][TESTING] + 1e-9


def test_same_seed_means_same_luck():
    a, b = run(seed=7), run(fixes=Fixes(lean=1), seed=7)
    assert a.luck.faults == b.luck.faults
    assert a.luck.empty_shelves == b.luck.empty_shelves
    assert run(seed=7).finish == a.finish


def test_line_stoppers_first_changes_nothing_when_cases_never_queue():
    calm = but(new_fault=0.01, stops_line=0.5, case_days=0.05)
    assert run(calm, seed=8).finish == pytest.approx(run(calm, Fixes(nc_cell=1), seed=8).finish)


def test_line_stoppers_are_worked_first():
    busy = Factory(new_fault=0.2, case_days=1.8)

    def average_wait(line):
        waits = [c.closed_on - c.opened - c.days for c in line.cases if c.stops_line and c.closed_on]
        return sum(waits) / len(waits)

    assert average_wait(run(busy, Fixes(nc_cell=1), seed=9)) < average_wait(run(busy, seed=9))


def test_quality_fix_prevents_the_stated_share_of_repeats():
    def repeats(fixes):
        lines = [run(fixes=fixes, seed=s) for s in range(40)]
        return sum(1 for ln in lines for c in ln.cases if ln.luck.faults[c.tram, c.station].repeat)

    assert repeats(Fixes(quality=0.3)) / repeats(Fixes()) == pytest.approx(0.7, abs=0.04)


def test_lean_keeps_the_total_work_the_same():
    before, after = station_work(Factory()), station_work(Factory(), lean=1)
    assert sum(before) == pytest.approx(sum(after))
    assert max(after) == pytest.approx(min(after))
