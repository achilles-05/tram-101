"""A made-up tram factory, modelled in SimPy.

Every number in this file is invented. Nothing here describes a real factory.

One hundred practice trams go through eight stations. There is no space between
the stations, so a tram that cannot leave its station also blocks the one behind.
The plan is one tram every five days. The score is "days lost": how many days
later than planned tram 100 rolls out.
"""

from __future__ import annotations

import random
from dataclasses import dataclass
from functools import lru_cache

import simpy

TRAMS = 100
TAKT = 5.0  # days between trams in the plan
CHANGE_DAY = 150.0  # the day the redesigned door is released

STATIONS = ("Frame", "Body", "Paint", "Bogies", "Wiring", "Doors", "Interior", "Testing")
WORK = (4.5, 4.4, 4.6, 4.3, 4.4, 4.5, 4.2, 4.1)  # days of work, before the slow station is added
WIRING, DOORS, TESTING = 4, 5, 7
FIT_OUT = (3, 4, 5, 6)  # the stations that take parts from the store

PLANNED_FINISH = (TRAMS + len(STATIONS) - 1) * TAKT


@dataclass(frozen=True)
class Factory:
    """The inputs that change from one made-up factory to the next."""

    new_fault: float = 0.14  # chance of a new fault, per tram and station
    repeat_fault: float = 0.55  # chance that the same fault comes back on the next tram
    stops_line: float = 0.35  # share of faults that hold the tram in its station
    case_days: float = 1.6  # average days to close one NC case
    record_error: float = 0.015  # chance that a part is on the record but not on the shelf
    reorder_days: float = 5.0  # average days to get that part
    slow_extra: float = 1.0  # extra days of work at the slowest station
    lead_days: float = 30.0  # days until the first redesigned doors arrive
    retrofit_days: float = 1.75  # days to swap an old door for a new one, before testing
    spread: float = 0.12  # how much the work time varies from tram to tram


@dataclass(frozen=True)
class Fixes:
    """One fix per cadet team. Zero means the fix is not used."""

    nc_cell: float = 0.0  # share of picks that take a line-stopper before the oldest case
    quality: float = 0.0  # share of repeat faults that are prevented
    one_system: float = 0.0  # share of stock record errors that are prevented
    lean: float = 0.0  # share of the unevenness between stations that is removed
    introduction: float = 0.0  # 1 = build on with the old door at once, 0 = wait for new parts
    first_new_door: int | None = None  # used by the story: the first tram that gets the new door


@dataclass(frozen=True)
class Fault:
    repeat: bool
    prevented_below: float  # a repeat is prevented if the quality fix is stronger than this
    stops_line: bool
    found_at: float  # how far into the work the fault is found, 0 to 1
    days: float  # how long the case takes once the handler starts it


class Luck:
    """Every chance event of one run, drawn before the run starts.

    Two runs with the same seed get the same faults, the same empty shelves and
    the same slow days, so any difference between them comes from the fix.
    """

    def __init__(self, factory: Factory, seed: int):
        rng = random.Random(seed)
        self.pace = [[max(0.5, rng.gauss(1, factory.spread)) for _ in STATIONS] for _ in range(TRAMS)]
        self.faults = self._draw_faults(factory, rng)
        self.empty_shelves = self._draw_empty_shelves(factory, rng)

    @staticmethod
    def _draw_faults(factory, rng):
        faults = {}
        for station in range(len(STATIONS)):
            cause_is_live = False
            for tram in range(TRAMS):
                repeat = cause_is_live and rng.random() < factory.repeat_fault
                cause_is_live = repeat or rng.random() < factory.new_fault
                if cause_is_live:
                    faults[tram, station] = Fault(
                        repeat=repeat,
                        prevented_below=rng.random(),
                        stops_line=rng.random() < factory.stops_line,
                        found_at=rng.random(),
                        days=rng.expovariate(1 / factory.case_days),
                    )
        return faults

    @staticmethod
    def _draw_empty_shelves(factory, rng):
        shelves = {}
        for tram in range(TRAMS):
            for station in FIT_OUT:
                if rng.random() < factory.record_error:
                    days = factory.reorder_days * rng.uniform(0.5, 1.5)
                    shelves[tram, station] = (rng.random(), days)
        return shelves


@lru_cache(maxsize=128)
def draw_luck(factory: Factory, seed: int) -> Luck:
    return Luck(factory, seed)


class Case:
    """One non-conformance (NC) case, waiting for the only NC handler."""

    __slots__ = ("tram", "station", "opened", "closed_on", "stops_line", "holding", "days", "closed")

    def __init__(self, env, tram, station, fault):
        self.tram, self.station, self.opened = tram, station, env.now
        self.closed_on = None
        self.stops_line = fault.stops_line
        self.holding = fault.stops_line  # is a tram stuck because of this case right now?
        self.days = fault.days
        self.closed = env.event()


class Line:
    def __init__(self, factory: Factory, fixes: Fixes, seed: int):
        self.env = simpy.Environment()
        self.factory, self.fixes = factory, fixes
        self.luck = draw_luck(factory, seed)
        self.rule = random.Random(seed + 1_000_003)
        self.work = station_work(factory, fixes.lean)
        self.stations = [simpy.Resource(self.env) for _ in STATIONS]
        self.cases: list[Case] = []
        self.open_cases: list[Case] = []
        self.bell = self.env.event()
        self.handler_days = 0.0
        self.retrofits = 0
        self.parts_wait = 0.0
        self.stops = []  # (tram, station, from day, to day, reason), for the replay
        self.handler_log = []  # (day started, station, days), for the replay
        self.arrive = [[0.0] * len(STATIONS) for _ in range(TRAMS)]
        self.leave = [[0.0] * len(STATIONS) for _ in range(TRAMS)]

    # The trams ------------------------------------------------------------

    def tram(self, i: int):
        env = self.env
        yield env.timeout(i * TAKT)
        place = self.stations[0].request()
        yield place
        cases, retrofit = [], False

        for k in range(len(STATIONS)):
            self.arrive[i][k] = env.now

            yield from self.stop(i, k, self.empty_shelf_days(i, k), "part")
            if k == DOORS:
                wait, retrofit = self.choose_door(i)
                yield from self.stop(i, k, wait, "door")

            work = self.work[k] * self.luck.pace[i][k]
            if k == TESTING and retrofit:
                work += self.factory.retrofit_days

            fault = self.fault(i, k)
            if fault is None:
                yield env.timeout(work)
            else:
                yield env.timeout(work * fault.found_at)
                case = self.open_case(i, k, fault)
                cases.append(case)
                yield env.timeout(work * (1 - fault.found_at))
                if case.stops_line:
                    yield from self.wait_for(case, i, k)

            if k == TESTING:  # nothing rolls out with an open case
                for case in cases:
                    case.holding = True
                for case in cases:
                    yield from self.wait_for(case, i, k)

            planned = (i + k + 1) * TAKT  # a tram never leaves ahead of the plan
            if env.now < planned:
                yield env.timeout(planned - env.now)

            if k < TESTING:  # no space between stations: wait here until the next one is empty
                next_place = self.stations[k + 1].request()
                yield next_place
                self.stations[k].release(place)
                place = next_place
            else:
                self.stations[k].release(place)
            self.leave[i][k] = env.now

    def stop(self, i, k, days, reason):
        if days > 0:
            self.stops.append((i, k, self.env.now, self.env.now + days, reason))
            yield self.env.timeout(days)

    def wait_for(self, case, i, k):
        start = self.env.now
        yield case.closed
        if self.env.now > start:
            self.stops.append((i, k, start, self.env.now, "case"))

    def fault(self, i, k):
        fault = self.luck.faults.get((i, k))
        if fault and fault.repeat and fault.prevented_below < self.fixes.quality:
            return None
        return fault

    def empty_shelf_days(self, i, k):
        prevented_below, days = self.luck.empty_shelves.get((i, k), (0.0, 0.0))
        return 0.0 if prevented_below < self.fixes.one_system else days

    def choose_door(self, i):
        """Returns the days to wait at the door station, and whether a retrofit is needed later."""
        now, lead = self.env.now, self.factory.lead_days
        parts_day = CHANGE_DAY + lead
        if now < CHANGE_DAY:
            return 0.0, False

        if self.fixes.first_new_door is not None:
            wants_new = i + 1 >= self.fixes.first_new_door
            wait, retrofit = (max(0.0, parts_day - now), False) if wants_new else (0.0, True)
        elif now >= parts_day:
            wait, retrofit = 0.0, False
        elif self.fixes.introduction == 0:
            wait, retrofit = parts_day - now, False
        else:
            build_on_day = CHANGE_DAY + (1 - self.fixes.introduction) * lead
            wait, retrofit = max(0.0, build_on_day - now), True

        self.parts_wait += wait
        self.retrofits += retrofit
        return wait, retrofit

    # The NC handler -------------------------------------------------------

    def open_case(self, tram, station, fault):
        case = Case(self.env, tram, station, fault)
        self.cases.append(case)
        self.open_cases.append(case)
        if not self.bell.triggered:
            self.bell.succeed()
        return case

    def next_case(self):
        follow_rule = self.rule.random() < self.fixes.nc_cell
        if follow_rule:
            for case in self.open_cases:
                if case.holding:
                    return case
        return self.open_cases[0]

    def nc_handler(self):
        while True:
            if not self.open_cases:
                self.bell = self.env.event()
                yield self.bell
            case = self.next_case()
            self.open_cases.remove(case)
            self.handler_log.append((self.env.now, case.station, case.days))
            yield self.env.timeout(case.days)
            self.handler_days += case.days
            case.closed_on = self.env.now
            case.closed.succeed()

    # ----------------------------------------------------------------------

    def run(self):
        self.env.process(self.nc_handler())
        trams = [self.env.process(self.tram(i)) for i in range(TRAMS)]
        self.env.run(until=trams[-1])
        self.finish = self.env.now
        self.days_lost = self.finish - PLANNED_FINISH
        self.handler_busy = self.handler_days / self.finish
        return self


def station_work(factory: Factory, lean: float = 0.0) -> list[float]:
    """Days of work per station. The lean fix moves every station towards the average."""
    work = list(WORK)
    work[WIRING] += factory.slow_extra
    average = sum(work) / len(work)
    return [(1 - lean) * days + lean * average for days in work]


def run(factory: Factory = Factory(), fixes: Fixes = Fixes(), seed: int = 0) -> Line:
    return Line(factory, fixes, seed).run()
