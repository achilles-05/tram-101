// Starts the page: loads the saved results, sets up the 3D view and the sections.

import { h, choice, slider } from "./dom.js";
import { FactoryView } from "./factory3d.js";
import { Story, STOPS } from "./story.js";
import { showExperiment } from "./experiment.js";
import { showCheck } from "./check.js";

const $ = (id) => document.getElementById(id);
const load = (name) => fetch(`data/${name}`).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); });
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const narrow = matchMedia("(max-width: 900px)");

const caption = {
  show(text, onSkip) {
    $("caption").hidden = false;
    this.set(text);
    $("skip-build").onclick = onSkip;
    $("skip-build").focus({ preventScroll: true }); // the button that started this is gone
  },
  set(text) { $("caption-text").textContent = text; },
  hide() { $("caption").hidden = true; },
};

function routeMap(onPick) {
  const items = STOPS.map((name, i) => h("li", null, h("button", { type: "button", onclick: () => onPick(i), "aria-label": i < 5 ? `Stop ${i + 1}: ${name}` : name }, name)));
  $("route").replaceChildren(...items);
  return (stop) => items.forEach((li, i) => {
    li.className = i < stop ? "done" : i === stop ? "now" : "";
    li.firstChild.toggleAttribute("aria-current", i === stop);
  });
}

// Loop that only draws while the factory is on screen.
function run(view) {
  let last = performance.now(), visible = true, slow = 0;
  new IntersectionObserver((entries) => { visible = entries.at(-1).isIntersecting; }).observe($("view")); // several can arrive at once
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (visible) {
      view.tick(dt);
      // drop the sharpness a step if the computer cannot keep up
      slow = dt > 0.034 ? slow + 1 : Math.max(0, slow - 2);
      if (slow > 45 && view.pixelRatio > 1) { view.pixelRatio = Math.max(1, view.pixelRatio - 0.5); view.resize(); slow = 0; }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function replayBar(view, replay, onClose) {
  const bar = $("replay");
  let playing = false, saved = replay.nothing, speed = 9;
  const end = () => saved.leave.at(-1)[7] + 2;
  const stats = h("div", { class: "stats" });
  const dial = slider({ min: 0, max: 100, step: 0.1, value: 0, "aria-label": "Day" }, (v) => { view.day = v; });
  const play = h("button", { type: "button", class: "button", onclick: () => { if (view.day >= end()) view.day = 0; playing = !playing; paintPlay(); } });
  const paintPlay = () => { play.textContent = playing ? "Pause" : "Play"; };
  const which = choice([["nothing", "Do nothing"], ["all_five", "All five fixes"]], "nothing", (name) => { saved = replay[name]; open(); }, "Saved run");
  const close = h("button", { type: "button", class: "button", onclick: () => { bar.hidden = true; $("factory").classList.remove("replaying"); view.stopReplay(); onClose(); } }, "Close");
  const cell = () => { const b = h("b", null, "0"); return b; };
  const cells = [cell(), cell(), cell()];
  stats.append(...["day", "trams out", "days behind plan"].map((text, i) => h("div", null, cells[i], h("span", null, text))));
  bar.append(which, stats, h("div", null, dial), h("div", { class: "actions", style: "margin:0" }, play, close));

  const open = () => {
    view.startReplay(saved);
    dial.max = end();
    playing = true;
    paintPlay();
  };
  let last = performance.now();
  const step = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!bar.hidden) {
      if (playing) { view.day = Math.min(end(), view.day + dt * speed); if (view.day >= end()) { playing = false; paintPlay(); } }
      dial.value = view.day; dial.refill();
      const out = saved.leave.filter((row) => row[7] <= view.day).length;
      cells[0].textContent = Math.floor(view.day);
      cells[1].textContent = out;
      cells[2].textContent = out ? Math.max(0, Math.round(saved.leave[out - 1][7] - (out + 7) * replay.takt)) : 0;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return () => { bar.hidden = false; $("factory").classList.add("replaying"); open(); play.focus({ preventScroll: true }); };
}

async function start() {
  // The sections below the factory load on their own, so one failure does not stop the rest.
  const section = (id, file, show) => load(file).then((data) => show($(id), data)).catch((error) => {
    console.error(error);
    $(id).append(h("p", { class: "note" }, "This part did not load. Please reload the page."));
  });
  section("experiment-body", "experiment.json", showExperiment);
  section("check-body", "eclass.json", showCheck);
  const [story, replay] = await Promise.all([load("story.json"), load("replay.json")]);
  await Promise.all([document.fonts.load("700 80px 'Barlow Condensed'"), document.fonts.load("900 40px Doto")]);

  let view;
  try {
    view = new FactoryView($("scene"), $("labels"), { calm });
  } catch (error) {
    console.error(error);
    $("view").replaceChildren(h("p", { class: "made-up" }, "The 3D factory needs WebGL, which this browser does not offer. The experiment and the reality check below work without it."));
    $("start").disabled = true;
    return;
  }

  const paintRoute = routeMap((stop) => { $("intro").hidden = true; view.fast = false; tale.go(stop); });
  // Keeps the factory in the part of the stage that the text or the panel leaves free.
  const cover = () => {
    $("factory").classList.toggle("solo", $("intro").hidden && $("panel").hidden);
    if (narrow.matches) view.setCover(0);
    else if (!$("intro").hidden) view.setCover(-innerWidth * 0.22, -innerHeight * 0.17);
    else view.setCover($("panel").hidden ? 0 : $("panel").offsetWidth + 20);
  };
  const openReplay = replayBar(view, replay, () => { $("panel").hidden = false; cover(); view.idle(); view.flyTo("overview"); });
  const tale = new Story({
    view, data: { story }, panel: $("panel"), caption,
    onStop: (stop) => { paintRoute(stop); $("replay").hidden = true; $("factory").classList.remove("replaying"); cover(); },
    onReplay: () => { $("panel").hidden = true; cover(); openReplay(); scrollTo({ top: 0 }); },
  });

  $("start").addEventListener("click", () => { $("intro").hidden = true; tale.build(); });
  addEventListener("resize", () => { view.resize(); cover(); });
  new ResizeObserver(() => view.resize()).observe($("scene"));
  view.resize();
  cover();
  view.idle();
  run(view);
  window.tram101 = { view, tale, openReplay }; // handy in the console, and used to record the video
}

start().catch((error) => {
  console.error(error);
  $("view").append(h("p", { class: "made-up" }, "The saved results did not load. Please reload the page."));
});
