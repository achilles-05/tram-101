// The story of Tram 101: five jobs, one per cadet team, then the roll-out.

import { h, choice, slider, sleep, days } from "./dom.js";
import { doorChart, RECORDS, DRIFT_BATCH, EIGHT_D, print8D } from "./doors.js";
import { doorSteps, openSystems } from "./partsdb.js";
import { STATION_NAMES } from "./factory3d.js";

export const STOPS = ["NC Cell", "Quality", "Global Single Instance", "Lean", "Product Introduction", "Roll-out"];

const BUILD_CAPTIONS = ["1 Frame", "2 Body", "3 Paint", "4 Bogies", "5 Wiring", "6 Doors"];

export class Story {
  constructor({ view, data, panel, caption, onStop, onReplay }) {
    Object.assign(this, { view, data, panel, caption, onStop, onReplay });
    this.visit = 0; // goes up on every move, so late timers from an earlier stop do nothing
    this.reset();
  }

  reset() {
    // One entry per fix. This is what the scoreboard at the end looks up.
    this.done = { nc: false, quality: false, shared: false, slowest: null, first: null };
    this.held = false;
    this.decision = null;
    this.batchFound = false;
    this.jobs = [{ name: "Door cables", at: 4 }, { name: "Cable test", at: 4 }];
  }

  // Panel ---------------------------------------------------------------------

  open(stop, led) {
    this.led = h("p", { class: "led", role: "status" }, led);
    this.body = h("div", { class: "panel-body" });
    this.foot = h("div", { class: "panel-foot" });
    this.panel.replaceChildren(this.led, this.body, this.foot);
    this.panel.hidden = false;
    const title = h("h2", { tabindex: -1 }, stop < 5 ? STOPS[stop] : "What your choices were worth");
    this.body.append(h("div", { class: "step-title" }, stop < 5 && h("span", { class: "step-no", "aria-hidden": true }, stop + 1), title));
    this.onStop(stop);
    title.focus({ preventScroll: true }); // the button that was pressed is gone, so keyboard users start here
  }

  say(led) { this.led.textContent = led; }

  // Brings an answer into sight if the panel has to scroll for it.
  show(el) { el.scrollIntoView({ block: "nearest", behavior: this.view.calm ? "auto" : "smooth" }); }

  next(stop, label, ready) {
    const text = ready ? label ?? (stop < 5 ? `Next stop: ${STOPS[stop]}` : "Roll out Tram 101") : "Skip this job";
    this.foot.replaceChildren(h("button", { type: "button", class: ready ? "primary" : "button", id: "next", onclick: () => this.go(stop) }, text));
  }

  go(stop) {
    this.visit++;
    this.systems?.close();
    this.systems = null;
    this.view.stopReplay();
    this.view.dropDoorFromTram();
    this.caption.hide();
    [this.ncCell, this.quality, this.oneSystem, this.lean, this.introduction, this.rollOut][stop].call(this);
    window.scrollTo({ top: 0 });
  }

  // Before the first stop: the tram is built until its door does not fit ----------

  async build() {
    const visit = ++this.visit;
    this.reset();
    this.panel.hidden = true;
    this.view.dropDoorFromTram();
    this.onStop(-1);
    this.caption.show("Tram 101", () => this.view.skip());
    await this.view.rewind();
    if (visit !== this.visit) return;
    await this.view.buildTram101((k) => this.caption.set(BUILD_CAPTIONS[k]));
    if (visit !== this.visit) return;
    await this.view.doorDoesNotFit();
    if (visit !== this.visit) return;
    this.view.fast = false;
    this.caption.hide();
    this.go(0);
  }

  // 1. NC Cell --------------------------------------------------------------------

  ncCell() {
    this.open(0, this.held ? "Door on hold" : "Door does not fit");
    if (this.held) { this.view.ensureStopped(); this.view.flyTo("hold", 1.4); }
    else if (!this.view.door.visible) { this.view.ensureStopped({ door: "none" }); this.view.doorDoesNotFit(); }
    const more = h("div", { class: "panel-part" });
    const hold = h("button", { type: "button", class: "primary", id: "hold" }, "Put the door on hold");
    const problem = h("div", { class: "panel-part" },
      h("p", null, "The door for Tram 101 is 751.8 mm wide and the limit is 751.5 mm. There is no space between stations, so every tram behind it has stopped too."),
      h("p", null, "NC is short for non-conformance: a part that does not match its drawing. Before anyone decides what to do with it, it has to be kept away from the good parts."));
    this.body.append(problem, hold, more);
    this.next(1, null, false);

    const showCases = () => {
      hold.remove();
      problem.remove();
      this.say("Door on hold");
      const list = h("ol", { class: "cases" });
      const result = h("p", { class: "result", role: "status" });
      const cases = [
        { what: "Box of brackets without a label", work: 2 },
        { what: "Scratch on a spare ceiling panel", work: 1 },
        { what: "Torque wrench past its check date", work: 1 },
        { what: "Wrong drawing number on a delivery note", work: 2 },
        { what: "Dent in a spare seat shell", work: 2 },
        { what: "Door too wide, Tram 101", work: 1, ours: true },
      ].map((c) => ({ ...c, el: h("li", { class: c.ours ? "ours" : null }, c.what, h("span", null, c.ours ? "stops the line" : days(c.work))) }));

      const sort = (rule) => {
        const before = new Map(cases.map((c) => [c, c.el.isConnected ? c.el.getBoundingClientRect().top : null]));
        const order = rule === "stoppers" ? [...cases].sort((a, b) => Number(b.ours ?? 0) - Number(a.ours ?? 0)) : cases;
        list.replaceChildren(...order.map((c) => c.el));
        for (const c of cases) {
          if (before.get(c) === null) continue;
          const shift = before.get(c) - c.el.getBoundingClientRect().top;
          if (shift) c.el.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.2,.7,.2,1)" });
        }
        this.done.nc = rule === "stoppers";
        const wait = order.slice(0, order.findIndex((c) => c.ours)).reduce((sum, c) => sum + c.work, 0);
        result.className = `result ${wait ? "bad" : "good"}`;
        result.textContent = wait
          ? `The door waits ${days(wait)} for its turn, then takes one more. The line stands still for ${days(wait + 1)}.`
          : "The door is next, so the line stands still for 1 day. The other five cases finish one day later.";
      };

      const outcome = h("p", { class: "result", role: "status", hidden: true });
      const options = [
        ["repair", "Repair", "Someone has to write and approve a repair method first. Tram 101 cannot wait for that, so a new door goes on order."],
        ["return", "Return to supplier", "The supplier can measure it and find out what went wrong. A new door goes on order."],
        ["scrap", "Scrap", "It is out of the way, but nobody can measure it again. A new door goes on order."],
        ["asis", "Use as is", "Blocked. The door is only 0.3 mm over, but it does not match its drawing. That needs engineering sign-off, and there is none on file."],
      ].map(([id, name, text]) => h("button", { type: "button", "data-id": id, "aria-pressed": this.decision === id ? "true" : "false", onclick: (e) => {
        const button = e.currentTarget;
        outcome.hidden = false;
        outcome.textContent = text;
        if (id === "asis") {
          button.classList.remove("shake");
          void button.offsetWidth;
          button.classList.add("shake");
          outcome.className = "result bad";
          this.show(outcome);
          return;
        }
        this.decision = id;
        options.forEach((o) => o.setAttribute("aria-pressed", o === button));
        outcome.className = "result good";
        this.show(outcome);
        this.next(1, null, true);
      } }, h("strong", null, name), id === "asis" && h("em", null, "Needs sign-off")));

      more.replaceChildren(
        h("p", { class: "ask" }, "One person handles every NC case, and six are open. Which goes first?"),
        choice([["oldest", "Oldest first"], ["stoppers", "Line-stoppers first"]], this.done.nc ? "stoppers" : "oldest", sort, "Order of the cases"),
        list, result,
        h("p", { class: "ask" }, "What happens to the door?"),
        h("div", { class: "options pairs" }, options), outcome,
      );
      sort(this.done.nc ? "stoppers" : "oldest");
      if (this.decision) this.next(1, null, true);
    };

    hold.addEventListener("click", async () => {
      this.held = true;
      hold.disabled = true;
      this.view.holdDoor();
      await sleep(this.view.calm ? 0 : 500);
      showCases();
    });
    if (this.held) showCases();
  }

  // 2. Quality ----------------------------------------------------------------------

  quality() {
    this.open(1, this.done.quality ? "Cause found" : "Why is it too wide?");
    this.held = true;
    this.view.ensureStopped();
    this.view.flyTo("gauge", 1.6);
    const ask = h("p", { class: "ask" }, "Tap the batch where the widths start to drift.");
    const chart = h("div", null);
    const reply = h("p", { class: "result", role: "status", hidden: true });
    const more = h("div", { class: "panel-part" });
    this.body.append(h("p", null, "These are the last 30 doors, five to a batch. All of them were inside the limits until the last one."), ask, chart, reply, more);
    this.next(2, null, this.done.quality);

    const answer = (good, text) => { reply.hidden = false; reply.className = `result ${good ? "good" : "warn"}`; reply.textContent = text; this.show(reply); };

    const showCause = () => {
      reply.hidden = true;
      chart.replaceChildren(doorChart({ solved: true }));
      this.say("Cause found");
      ask.textContent = "The supplier fitted a new stop to the welding jig before batch 5 and never set it back to zero.";
      more.replaceChildren(
        h("p", null, "That fills in the 8D report, the standard form for a problem like this:"),
        h("ul", { class: "eight" }, EIGHT_D.map(([no, , text], i) => h("li", { style: `animation-delay:${i * 90}ms` }, h("b", null, no), text))),
        h("button", { type: "button", class: "button", onclick: () => print8D(this.decision) }, "Print the full 8D report"),
      );
    };

    const showClues = () => {
      chart.replaceChildren(doorChart({ solved: true }));
      ask.textContent = "Something changed at batch 5 and stayed changed. Tap the row that fits.";
      const pick = (name) => {
        if (name === "Jig stop") { this.done.quality = true; showCause(); this.next(2, null, true); return; }
        answer(false, name === "Shift"
          ? "The shift changes with every batch. It cannot explain a drift that starts at batch 5 and stays."
          : "The steel lot changed at batch 3, and batches 3 and 4 were fine.");
      };
      // the rows sit under the batches of the chart
      chart.append(h("table", { class: "clues", "aria-label": "What batches 1 to 6 were made with" },
        h("tbody", null, Object.entries(RECORDS).map(([name, values]) => h("tr", null,
          h("th", { scope: "row" }, h("button", { type: "button", onclick: () => pick(name) }, name)),
          values.map((value, i) => h("td", { class: i + 1 >= DRIFT_BATCH ? "from5" : null }, value)))))));
    };

    if (this.done.quality) showCause();
    else if (this.batchFound) showClues();
    else chart.append(doorChart({ onBatch: (b) => {
      if (b === DRIFT_BATCH) {
        this.batchFound = true;
        answer(true, "Batch 5. The widths climb from there, and nobody noticed because they were still inside the limits.");
        showClues();
      } else answer(false, b < DRIFT_BATCH ? `Batch ${b} still scatters around 750 mm. Look for the point where it stops doing that.` : "Batch 6 is already drifting. It started earlier.");
    } }));
  }

  // 3. Global Single Instance -----------------------------------------------------------

  async oneSystem() {
    const visit = this.visit;
    this.open(2, "Where is the door?");
    this.held = true;
    this.view.ensureStopped();
    this.view.flyTo("store", 1.6);
    const steps = doorSteps(this.decision ?? "return");
    let shared = true, left = false, pass = 0; // pass goes up when the visitor switches systems
    const list = h("ol", { class: "log" });
    const table = h("table", { class: "count" });
    const reply = h("p", { class: "result", role: "status", hidden: true });
    const follow = h("button", { type: "button", class: "primary", id: "follow", disabled: true }, "Follow the door");
    const sql = h("textarea", { spellcheck: "false", "aria-label": "SQL query" }, "SELECT * FROM door;");
    const output = h("output", null);
    const where = h("div", null);

    const really = { shelf: 0, order: 0 };
    const paint = () => {
      const counts = this.systems.counts();
      const names = shared ? ["The system"] : ["Factory system", "Office system"];
      const cell = (value, truth) => (value === truth ? h("td", { class: "right" }, value) : h("td", { class: "wrong" }, `${value} (wrong)`));
      table.replaceChildren(
        h("thead", null, h("tr", null, h("th", null, "Tram 101 doors"), h("th", null, "Really"), names.map((n) => h("th", null, n)))),
        h("tbody", null,
          h("tr", null, h("td", null, "Good, on the shelf"), h("td", null, really.shelf), counts.map((c) => cell(c.shelf, really.shelf))),
          h("tr", null, h("td", null, "On order"), h("td", null, really.order), counts.map((c) => cell(c.order, really.order)))),
      );
    };
    const reset = async () => {
      this.systems?.close();
      this.systems = null;
      const systems = await openSystems(shared);
      if (visit !== this.visit) { systems.close(); return false; }
      this.systems = systems;
      really.order = 0;
      list.replaceChildren(...steps.map((step) => h("li", null, h("strong", null, step.title), " ", h("small", null, shared ? "" : `typed in at the ${step.where}`), h("code", null, step.sql))));
      where.replaceChildren(...(shared ? [] : [choice([["factory", "Ask the factory"], ["office", "Ask the office"]], "factory", (name) => { target = name; ask(); }, "Which system to ask")]));
      target = shared ? "shared" : "factory";
      output.replaceChildren();
      paint();
      return true;
    };
    const record = (i) => {
      this.systems.record(steps[i]);
      if (i === 1) really.order = 1;
      list.children[i].classList.add("done");
      paint();
    };

    let target = "shared";
    const ask = () => {
      try {
        const [result] = this.systems.query(target, sql.value);
        output.replaceChildren(result
          ? h("table", null, h("thead", null, h("tr", null, result.columns.map((c) => h("th", null, c)))), h("tbody", null, result.values.map((row) => h("tr", null, row.map((v) => h("td", null, v ?? "null"))))))
          : h("p", { class: "small" }, "Done. That query returns no rows."));
        paint();
      } catch (error) {
        output.replaceChildren(h("p", { class: "small" }, `SQLite says: ${error.message}`));
      }
    };

    const toggle = choice([["one", "One shared system"], ["two", "Two separate systems"]], "one", async (value) => {
      shared = value === "one";
      const mine = ++pass;
      follow.hidden = true;
      if (!(await reset()) || mine !== pass) return;
      for (let i = 0; i < 3; i++) record(i);
      this.done.shared = shared;
      reply.hidden = false;
      reply.className = `result ${shared ? "good" : "bad"}`;
      reply.textContent = shared
        ? "Everyone sees the same thing: no good door on the shelf, and one on the way."
        : "The office still counts a door that has left the building. The factory cannot see that a new one is coming.";
      this.show(reply);
      this.next(3, shared ? null : "Keep two systems and go on", true);
    }, "Number of systems");

    follow.addEventListener("click", async () => {
      follow.disabled = true;
      const mine = pass;
      for (let i = 0; i < 3; i++) {
        if (visit !== this.visit || mine !== pass || !this.systems) return;
        record(i);
        if (i === 2 && !left) { left = true; this.say(`Door ${steps[2].title.toLowerCase()}`); await this.view.doorLeaves(steps[2].title); } else await sleep(this.view.calm ? 0 : 850);
      }
      if (visit !== this.visit || mine !== pass) return;
      follow.hidden = true;
      this.done.shared = true;
      reply.hidden = false;
      reply.className = "result good";
      reply.textContent = "Everyone sees the same thing: no good door on the shelf, and one on the way. Now switch to two separate systems.";
      this.show(reply);
      this.next(3, null, true);
    });

    this.body.append(
      h("p", null, "Global Single Instance means every site works in the same system. This one is a working SQLite database, running in your browser."),
      toggle, list, follow, table, reply,
      h("details", null, h("summary", null, "Write your own query"), h("div", { class: "sql" }, where, sql, h("button", { type: "button", class: "button", onclick: ask }, "Run"), output)),
    );
    this.next(3, null, this.done.shared);
    try {
      await reset();
      follow.disabled = false;
    } catch (error) {
      reply.hidden = false;
      reply.className = "result warn";
      reply.textContent = `The database could not start in this browser (${error.message}). You can go on to the next stop.`;
    }
  }

  // 4. Lean ---------------------------------------------------------------------------------

  lean() {
    this.open(3, "Wiring is too slow");
    this.view.ensureStopped({ door: "none" });
    this.view.showCrates(this.jobs.map((job) => job.at));
    this.view.flyTo("lean", 1.6);
    const { work, takt } = this.data.story;
    const JOB = 0.4, WIRING = 4, HEIGHT = 158, TOP = 5.6;
    const fixed = work.map((d, k) => d - (k === WIRING ? 2 * JOB : 0));
    let held = null;
    const chips = h("div", { class: "options pairs" });
    const chart = h("div", { class: "work" });
    const stats = h("div", { class: "stats" });
    const reply = h("p", { class: "result", role: "status" });
    const total = (k) => fixed[k] + JOB * this.jobs.filter((j) => j.at === k).length;
    const px = (d) => (d / TOP) * HEIGHT;

    const move = (job, k) => {
      held = null;
      if (job.at !== k) { this.view.moveCrate(this.jobs.indexOf(job), k); job.at = k; }
      paint();
      const slowest = Math.max(...work.map((_, i) => total(i)));
      this.done.slowest = slowest < work[WIRING] - 0.05 ? slowest : null;
      this.next(4, null, this.done.slowest !== null);
    };

    const drag = (el, job) => el.addEventListener("pointerdown", (e) => {
      const start = [e.clientX, e.clientY];
      let moved = false;
      const onMove = (m) => {
        if (!moved && Math.hypot(m.clientX - start[0], m.clientY - start[1]) < 7) return;
        moved = true;
        el.style.transform = `translate(${m.clientX - start[0]}px, ${m.clientY - start[1]}px)`;
        el.style.zIndex = 5; el.style.position = "relative"; el.style.pointerEvents = "none";
      };
      const onUp = (u) => {
        removeEventListener("pointermove", onMove);
        removeEventListener("pointerup", onUp);
        el.removeAttribute("style");
        if (!moved) return;
        const column = document.elementFromPoint(u.clientX, u.clientY)?.closest("[data-station]");
        if (column) move(job, Number(column.dataset.station)); else paint();
      };
      addEventListener("pointermove", onMove);
      addEventListener("pointerup", onUp);
    });

    const paint = () => {
      const slowest = Math.max(...work.map((_, k) => total(k)));
      chips.replaceChildren(...this.jobs.map((job) => {
        const chip = h("button", { type: "button", "aria-pressed": held === job ? "true" : "false", onclick: () => { held = held === job ? null : job; paint(); } },
          h("strong", null, job.name), h("span", null, `${JOB} days, at ${STATION_NAMES[job.at]}`));
        drag(chip, job);
        return chip;
      }));
      chart.replaceChildren(
        h("div", { class: "takt", style: `bottom:${24 + px(takt)}px` }, h("span", null, `Takt: ${takt} days`)),
        ...work.map((_, k) => {
          const over = total(k) > takt + 0.01;
          const column = h("div", {
            class: `station${over ? " over" : ""}${total(k) >= slowest - 0.01 ? " slow" : ""}${held && held.at !== k ? " open" : ""}`,
            "data-station": k, role: held ? "button" : null, tabindex: held ? 0 : null,
            "aria-label": held ? `Move ${held.name} to ${STATION_NAMES[k]}` : null,
            onclick: () => { if (held) move(held, k); },
            onkeydown: (e) => { if (held && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); move(held, k); } },
          },
          h("div", { class: "job", style: `height:${px(fixed[k])}px` }),
          this.jobs.filter((j) => j.at === k).map(() => h("div", { class: "job free", style: `height:${px(JOB)}px` })),
          h("div", { class: "total" }, total(k).toFixed(1)),
          h("div", { class: "name" }, STATION_NAMES[k]));
          return column;
        }),
      );
      const pace = Math.max(takt, slowest);
      stats.replaceChildren(
        h("div", null, h("b", null, slowest.toFixed(1)), h("span", null, "days at the slowest station")),
        h("div", null, h("b", null, pace.toFixed(1)), h("span", null, "days between trams")),
        h("div", null, h("b", null, (100 / pace).toFixed(1)), h("span", null, "trams in 100 days")),
      );
      const state = slowest > takt + 0.01 ? "bad" : slowest > takt - 0.05 ? "warn" : "good";
      reply.className = `result ${state}`;
      reply.textContent = held ? `Now tap the station that should do "${held.name}".` : {
        bad: `${STATION_NAMES[work.findIndex((_, k) => total(k) >= slowest - 0.01)]} is slower than takt, so every tram behind it waits.`,
        warn: "Right on takt. The line keeps pace, but it cannot catch up after a stop.",
        good: "Every station is faster than takt now, so the line can catch up after a stop.",
      }[state];
      if (state !== "bad") this.say(state === "good" ? "Line keeps takt" : "Just on takt");
      else this.say("Wiring is too slow");
    };

    this.body.append(
      h("p", null, `Takt is the planned pace, one tram every ${takt} days. The slowest station sets the real pace.`),
      h("p", { class: "ask" }, "Two jobs can move out of Wiring. Pick one, then pick a station with room."),
      chips, chart, stats, reply,
    );
    paint();
    this.next(4, null, this.done.slowest !== null);
  }

  // 5. Product Introduction --------------------------------------------------------------------

  introduction() {
    this.open(4, "Which tram first?");
    this.view.ensureStopped({ door: "none" });
    this.view.flyTo("change", 1.8);
    const options = this.data.story.first_tram.filter(Boolean);
    let first = this.done.first ?? 42;
    const results = options.map((tram) => this.lookUp({ ...this.done, first: tram }));
    const best = Math.min(...results.map((r) => r.lost));
    const strip = h("div", { class: "strip", "aria-hidden": true }, Array.from({ length: 100 }, () => h("i")));
    const stats = h("div", { class: "stats" });
    const reply = h("p", { class: "result", role: "status" });
    const label = h("strong", null, "");
    const input = slider({ min: options[0], max: options.at(-1), step: 2, value: first, "aria-label": "First practice tram with the new door", id: "first-tram" }, (value) => { first = value; paint(); });

    const paint = () => {
      const r = results[options.indexOf(first)];
      const retro = Math.round(r.retrofits);
      label.textContent = `New door from practice tram ${first}`;
      [...strip.children].forEach((cell, i) => {
        const tram = i + 1;
        cell.className = `${tram >= first ? "new" : tram >= first - retro ? "retro" : ""}${tram === first ? " first" : ""}`;
      });
      stats.replaceChildren(
        h("div", null, h("b", null, r.wait.toFixed(0)), h("span", null, "days the line waits for parts")),
        h("div", null, h("b", null, retro), h("span", null, "trams to change later")),
        h("div", null, h("b", null, r.lost.toFixed(0)), h("span", null, "days lost in total")),
      );
      const good = r.lost <= best + 2.5;
      const early = r.wait > 4 && !good;
      reply.className = `result ${good ? "good" : "warn"}`;
      reply.textContent = good ? "A good spot. The line hardly waits, and only a few trams need a new door later."
        : early ? "Too early. The line stands still until the new doors arrive."
        : `Too late. ${retro} trams were built with the old door and have to be changed before testing.`;
      this.next(5, `Start the new door at tram ${first}`, true);
      this.foot.firstChild.addEventListener("click", () => { this.done.first = first; }, { capture: true });
    };
    this.body.append(
      h("p", null, "The door has been redesigned so that this cannot happen again. The first new doors arrive on day 180. Try the change on the 100 practice trams first."),
      h("p", { class: "ask" }, "Which practice tram gets the first new door?"),
      h("div", null, label, input), strip,
      h("p", { class: "legend" }, h("span", null, h("i"), "Old door"), h("span", null, h("i", { class: "retro" }), "Old door, changed later"), h("span", null, h("i", { class: "new" }), "New door")),
      stats, reply,
      h("p", { class: "small" }, `Averages of ${this.data.story.runs} saved runs, using your choices so far.`),
    );
    paint();
  }

  // Looks up the saved runs that match a set of choices.
  lookUp({ nc, quality, shared, slowest, first }) {
    const { work, lean, results } = this.data.story;
    const top = Math.max(...work), average = work.reduce((a, b) => a + b, 0) / work.length;
    const strength = slowest === null ? 0 : (top - slowest) / (top - average);
    const level = lean.reduce((a, b) => (Math.abs(b - strength) < Math.abs(a - strength) ? b : a));
    const [lost, wait, retrofits] = results[[nc ? 1 : 0, quality ? 1 : 0, shared ? 1 : 0, level, first ?? "wait"].join(",")];
    return { lost, wait, retrofits };
  }

  // The end --------------------------------------------------------------------------------------

  async rollOut() {
    const visit = this.visit;
    this.panel.hidden = true;
    this.onStop(5);
    this.view.ensureStopped({ door: "none" });
    this.caption.show("New door", () => this.view.skip());
    await this.view.newDoorArrives();
    if (visit !== this.visit) return;
    this.caption.set("Second try");
    await this.view.fitDoor();
    if (visit !== this.visit) return;
    await this.view.rollOut((k) => this.caption.set(["7 Interior", "8 Testing", "101 is out"][k - 6]));
    if (visit !== this.visit) return;
    this.view.fast = false;
    this.caption.hide();
    this.scoreboard();
  }

  scoreboard() {
    this.open(5, "Tram 101 rolled out");
    const nothing = this.lookUp({ nc: false, quality: false, shared: false, slowest: null, first: null }).lost;
    const mine = { ...this.done };
    const now = { ...mine };
    const score = h("div", { class: "score", role: "status" });
    const paint = () => {
      const { lost } = this.lookUp(now);
      score.replaceChildren(
        h("div", null, h("b", null, nothing.toFixed(0)), h("span", null, "days lost if nobody does anything")),
        h("div", null, h("b", null, lost.toFixed(0)), h("span", null, "days lost with your choices")),
        h("div", null, h("b", null, (nothing - lost).toFixed(0)), h("span", null, "days saved")),
      );
    };
    const row = (key, text, on, off) => h("li", null, h("label", null, h("span", null, text), h("input", { type: "checkbox", role: "switch", checked: now[key] !== off, onchange: (e) => { now[key] = e.target.checked ? on : off; paint(); } })));
    const slowest = mine.slowest ?? 4.6, first = mine.first ?? 32;
    paint();
    this.body.append(
      score,
      h("p", { class: "small" }, `Averages of ${this.data.story.runs} saved runs of one made-up factory with 100 practice trams. Switch a job off to see what it was worth.`),
      h("ul", { class: "toggles" },
        row("nc", "NC Cell: line-stoppers first", true, false),
        row("quality", "Quality: cause found, 30% fewer repeat faults", true, false),
        row("shared", "Global Single Instance: 80% fewer stock errors", true, false),
        row("slowest", `Lean: slowest station down to ${slowest.toFixed(1)} days`, slowest, null),
        row("first", `Product Introduction: new door from tram ${first}`, first, null)),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "button", onclick: () => this.onReplay() }, "Watch a saved run"),
        h("button", { type: "button", class: "button", onclick: () => this.build() }, "Start again")),
      h("div", { class: "learn", id: "learn" },
        h("h3", null, "What I would want to learn at Dandenong"),
        h("ul", null, LEARN.map(([team, question]) => h("li", null, h("b", null, team), question)))),
    );
    this.foot.replaceChildren(h("a", { class: "primary", href: "#experiment" }, "See which fix is worth the most"));
  }
}

const LEARN = [
  ["NC Cell", "Who decides which case is worked next, and what happens to the small cases that keep getting pushed back?"],
  ["Quality", "How long does it take from the first drifting part to the day someone notices?"],
  ["Global Single Instance", "When every site moves to one system, what do people stop doing by hand, and what do they miss?"],
  ["Lean", "What makes a station slow in real life? In my model work can move anywhere, which I doubt is true."],
  ["Product Introduction", "How do you pick the tram where a new part starts when drawings, parts and people are ready on different days?"],
];
