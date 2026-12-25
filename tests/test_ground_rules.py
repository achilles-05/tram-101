"""The rules this project set for itself, checked on every run."""

import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
DOCS = ROOT / "docs"
DATA = DOCS / "data"
TEXT = [
    path
    for folder in (ROOT, DOCS)
    for path in folder.rglob("*")
    if path.suffix in {".html", ".js", ".css", ".md", ".py", ".mjs"} and "vendor" not in path.parts
]
FLEET_NUMBER = re.compile(r"(?<![\d.])7(?:0(?:0[1-9]|[1-9]\d)|100)(?!\d)")


def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, item in value.items():
            yield key
            yield from strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from strings(item)


@pytest.mark.parametrize("path", sorted(set(TEXT)), ids=lambda p: p.relative_to(ROOT).as_posix())
def test_no_real_fleet_number_appears(path):
    # The real G Class fleet numbers must never appear, least of all with a fault.
    assert not FLEET_NUMBER.search(path.read_text(encoding="utf-8"))


@pytest.mark.parametrize("name", ["experiment.json", "story.json", "replay.json"])
def test_factory_data_says_it_is_made_up(name):
    data = json.loads((DATA / name).read_text(encoding="utf-8"))
    assert data["made_up"] is True
    assert not any(FLEET_NUMBER.search(text) for text in strings(data))


def test_only_the_e_class_data_claims_to_be_real():
    real = [p.name for p in DATA.glob("*.json") if json.loads(p.read_text(encoding="utf-8")).get("real")]
    assert real == ["eclass.json"]


def test_page_says_it_is_made_up_and_not_connected():
    page = (DOCS / "index.html").read_text(encoding="utf-8")
    assert "Every factory number is invented" in page
    assert "It is not connected with Alstom" in page


def test_e_class_arithmetic():
    from datetime import date, timedelta

    points = {p["tram"]: date.fromisoformat(p["date"]) for p in json.loads((DATA / "eclass.json").read_text())["points"]}
    pace = (points[70] - points[1]).days / 69
    predicted = points[1] + timedelta(days=99 * pace)
    assert round(pace) == 28
    assert (predicted.year, predicted.month) == (2021, 1)
    assert round((points[100] - predicted).days / 30.44) == 8


def test_every_saved_story_choice_exists():
    story = json.loads((DATA / "story.json").read_text(encoding="utf-8"))
    choices = 8 * len(story["lean"]) * len(story["first_tram"])
    assert len(story["results"]) == choices
    nothing = story["results"]["0,0,0,0,wait"][0]
    everything = story["results"]["1,1,1,1,32"][0]
    assert 0 < everything < nothing
