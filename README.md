# Tram 101

[![Tram 101 in the small 3D factory](docs/media/cover.jpg)](https://achilles-05.github.io/tram-101/)

**Open it: [achilles-05.github.io/tram-101](https://achilles-05.github.io/tram-101/)** (about two minutes, no login)

Alstom is building 100 trams in Dandenong. Tram 101 is one more, built in a small 3D factory that runs in your browser. Its door arrives out of tolerance, and you do five jobs to get it out, one from each Alstom cadet team.

> This is a student project. It is not connected with Alstom. Every factory number is made up and the tram is an invented design. The only real figures are the E Class dates and the 100 trams being built in Dandenong.

## The five jobs

1. **NC Cell.** Put the door on hold, choose which case goes first, then repair, return, scrap or use as is. "Use as is" is blocked without engineering sign-off.
2. **Quality.** Find the batch where the last 30 doors start to drift, trace the cause, and print the filled-in 8D report.
3. **Global Single Instance.** Follow the door through a working SQLite database. Switch to two separate systems and the stock count goes wrong.
4. **Lean.** Move work off the slowest station and watch the pace of the line change.
5. **Product Introduction.** Choose the tram where the redesigned door starts. Too early and the line waits for parts. Too late and more trams need a retrofit.

At the end you see what your choices were worth against doing nothing.

## The experiment

I gave each of the five fixes to 150 made-up factories, each with its own mix of faults, stock errors, slow work and late parts. The score is how many days late tram 100 rolls out.

| Fix | Best single fix in | Share of lost days it saves (median) |
| --- | ---: | ---: |
| Product Introduction: build on, retrofit later | 56 of 150 | 17% |
| Lean: station work evened out | 42 | 13% |
| Quality: 30% fewer repeat faults | 34 | 6% |
| Global Single Instance: 80% fewer stock record errors | 18 | 11% |
| NC Cell: line-stoppers first | 0 | 3% |
| All five together | | 59% |

Each fix does most where its own problem is biggest. The NC Cell rule never came first, because the order of the cases only matters when they queue, and in the factories where the handler was busiest, fewer faults helped more.

The ranking depends on how strong I assumed each fix to be, so [the page](https://achilles-05.github.io/tram-101/#experiment) has a slider for every one. The [two-page report](docs/media/tram-101-report.pdf) has the method and the limits.

## How it works

The factory is a Python model built with [SimPy](https://simpy.readthedocs.io). It has 100 practice trams, 8 stations with no space between them, a plan of one tram every 5 days, one person handling every NC case, and a door redesign on day 150. A factory meets the same faults and the same empty shelves whichever fix it gets, so a difference comes from the fix and not from luck.

The results are saved as JSON and the page only replays them. There is no server, so it loads fast and never sleeps. The 3D view uses [Three.js](https://threejs.org), with trams made from simple shapes. The parts database is [SQLite](https://sql.js.org) running in the browser.

| Folder | What is in it |
| --- | --- |
| `simulation/` | the factory model and the experiment |
| `docs/` | the page and its saved results, served by GitHub Pages |
| `report/` | writes the two-page PDF from the saved results |
| `video/` | films the page for the video |
| `tests/` | the model against sums done by hand, and the rules of the project |

## Run it yourself

The page needs any small web server:

```
python -m http.server 8000 --directory docs
```

Then open http://localhost:8000. To run the model again (about 7 minutes on my laptop), rebuild the report and run the tests:

```
pip install -r requirements.txt
python simulation/experiment.py
python report/make_report.py
python -m pytest
```

## Sources

The E Class dates are public: [first arrival, 28 June 2013](https://en.wikipedia.org/wiki/E-class_Melbourne_tram), [tram 70 in service by 10 October 2018](https://x.com/yarratrams/status/1049874394036793344) and [tram 100 delivered by 1 October 2021](https://www.railwaypro.com/wp/last-flexity-tram-delivered-to-melbourne/). To add more trams, look the dates up by hand and add them to `docs/data/eclass.json`.

Three.js and sql.js are used under the MIT licence, and the Barlow and Doto fonts under the SIL Open Font License. The licences are in `docs/vendor` and `docs/fonts`.
