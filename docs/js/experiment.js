// The main experiment: which of the five fixes saves the most days?
// Every slider position is a saved result, so nothing here is estimated.

import { h, s, scale, tip, slider, fit } from "./dom.js";

const FIXES = [
  { id: "nc_cell", name: "NC Cell", says: (v) => `Line-stoppers go first ${v}% of the time`, x: (f) => f.busy * 100, axis: "How busy the NC handler is", unit: "%" },
  { id: "quality", name: "Quality", says: (v) => `${v}% fewer repeat faults`, x: (f) => f.inputs.repeat_fault * 100, axis: "Chance that a fault comes back", unit: "%" },
  { id: "one_system", name: "Global Single Instance", says: (v) => `${v}% fewer stock record errors`, x: (f) => f.shelf, axis: "Days trams wait for missing parts", unit: "" },
  { id: "lean", name: "Lean", says: (v) => `${v}% of the uneven work moved`, x: (f) => f.slowest, axis: "Days of work at the slowest station", unit: "" },
  { id: "introduction", name: "Product Introduction", says: (v) => (v === 100 ? "Build on at once, change doors later" : `Build on after ${100 - v}% of the wait for parts`), x: (f) => f.inputs.lead_days, axis: "Days until the new doors arrive", unit: "" },
];

const quantile = (values, q) => {
  const v = [...values].sort((a, b) => a - b), at = q * (v.length - 1), i = Math.floor(at);
  return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (at - i);
};
const percent = (v) => `${Math.round(v * 100)}%`;

export function showExperiment(root, data) {
  const { factories, levels, default: start } = data;
  const strength = Object.fromEntries(FIXES.map(({ id }) => [id, Math.round(start[id] * 100)]));
  const at = (f, id, key = "saved") => (strength[id] === 0 ? 0 : f[key][id][levels[id].findIndex((level) => Math.round(level * 100) === strength[id])]);
  const verdict = h("p", { class: "verdict", role: "status" });
  const close = h("p", { class: "note" });
  const bars = h("div", { class: "bars" });
  const plots = h("div", { class: "multiples" });
  const ranges = h("div");
  let rows = [];
  const drawRanges = fit(ranges, (width) => rangeChart(rows, width));
  const table = h("div", { class: "scroll-x" });

  const dials = FIXES.map((fix) => {
    const says = h("small", null, fix.says(strength[fix.id]));
    const out = h("output", null, `${strength[fix.id]}%`);
    const input = slider({ min: 0, max: 100, step: Math.round(levels[fix.id][0] * 100), value: strength[fix.id], id: `dial-${fix.id}` }, (v) => {
      strength[fix.id] = v;
      out.textContent = `${v}%`;
      says.textContent = v ? fix.says(v) : "Not used";
      paint();
    });
    return { fix, input, el: h("div", { class: "dial" }, h("label", { for: `dial-${fix.id}` }, fix.name, out), input, says) };
  });
  const reset = h("button", { type: "button", class: "button", onclick: () => {
    for (const { fix, input } of dials) { input.value = Math.round(start[fix.id] * 100); input.dispatchEvent(new Event("input")); }
  } }, "Back to my starting values");

  // Drawn once, then only the colours, the heights and the scale change.
  const W = 208, H = 178, BASE = H - 34, TOP = 10;
  const panels = FIXES.map((fix) => {
    const xs = factories.map(fix.x), lo = Math.min(...xs), hi = Math.max(...xs), x = scale(lo, hi, 34, W - 8);
    const svg = s("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${fix.name}: days saved in each factory` });
    const ticks = [0, 0.5, 1].map((part) => {
      const at = BASE - part * (BASE - TOP), text = s("text", { x: 28, y: at + 4, "text-anchor": "end" });
      svg.append(s("line", { class: part ? "grid" : "axis", x1: 34, x2: W - 8, y1: at, y2: at }), text);
      return { part, text };
    });
    const label = (v) => `${fix.id === "lean" ? v.toFixed(1) : Math.round(v)}${fix.unit}`;
    svg.append(s("text", { x: 34, y: H - 16 }, label(lo)), s("text", { x: W - 8, y: H - 16, "text-anchor": "end" }, label(hi)));
    const dots = factories.map((_, i) => s("circle", { class: "mark", cx: x(xs[i]), r: 3.4 }));
    svg.append(...dots);
    const over = s("rect", { class: "hit", x: 0, y: 0, width: W, height: H });
    svg.append(over);
    tip(over, "");
    over.addEventListener("pointermove", (e) => {
      const r = svg.getBoundingClientRect(), k = W / r.width, mx = (e.clientX - r.left) * k, my = (e.clientY - r.top) * k;
      let near = 0, best = Infinity;
      dots.forEach((dot, i) => { const d = Math.hypot(dot.cx.baseVal.value - mx, dot.cy.baseVal.value - my); if (d < best) { best = d; near = i; } });
      const f = factories[near], box = document.getElementById("tip");
      box.replaceChildren(h("b", null, `Factory ${near + 1}: ${Math.round(at(f, fix.id))} days saved`), `${fix.axis}: ${label(xs[near])}. Lost ${Math.round(f.lost)} days before the fix.`);
    });
    const count = h("p");
    plots.append(h("div", null, h("h4", null, fix.name), count, svg));
    count.textContent = fix.axis;
    return { fix, dots, ticks };
  });

  function paint() {
    const wins = Object.fromEntries(FIXES.map(({ id }) => [id, 0]));
    let tooClose = 0;
    const winners = factories.map((f) => {
      const ranked = FIXES.map(({ id }) => ({ id, saved: at(f, id), error: at(f, id, "error") })).sort((a, b) => b.saved - a.saved);
      if (ranked[0].saved - ranked[1].saved < 2 * Math.hypot(ranked[0].error, ranked[1].error)) tooClose++;
      if (ranked[0].saved > 0) { wins[ranked[0].id]++; return ranked[0].id; }
      return null;
    });
    const most = Math.max(...Object.values(wins)), leader = FIXES.find(({ id }) => wins[id] === most);
    verdict.replaceChildren(h("mark", null, leader.name), ` was the best single fix in ${most} of ${factories.length} factories.`);
    close.textContent = `In ${tooClose} of them the best two fixes were too close to call.`;

    bars.replaceChildren(...FIXES.map((fix) => h("div", { class: `row${fix === leader ? " best" : ""}` },
      h("span", null, fix.name),
      h("div", { class: "track" }, h("div", { class: "fill", style: `width:${(wins[fix.id] / factories.length) * 88}%` }), h("span", null, wins[fix.id])))));

    // all five plots share one scale, and it follows the strengths
    const highest = Math.max(...factories.flatMap((f) => FIXES.map(({ id }) => at(f, id))));
    const top = [40, 80, 120, 160, 200, 300, 400, 500].find((v) => v >= highest) ?? Math.ceil(highest / 100) * 100;
    const y = scale(0, top, BASE, TOP);
    for (const { fix, dots, ticks } of panels) {
      for (const { part, text } of ticks) text.textContent = part * top;
      dots.forEach((dot, i) => {
        const won = winners[i] === fix.id;
        dot.setAttribute("cy", y(Math.max(0, at(factories[i], fix.id))));
        dot.setAttribute("fill", won ? "#1b6a88" : "#c2cbd0");
        dot.setAttribute("fill-opacity", won ? 0.95 : 0.7);
      });
    }

    rows = [
      ...FIXES.map((fix) => ({ name: fix.name, wins: wins[fix.id], days: factories.map((f) => at(f, fix.id)), share: factories.map((f) => at(f, fix.id) / f.lost) })),
      { name: "All five together", wins: null, days: factories.map((f) => f.all_five), share: factories.map((f) => f.all_five / f.lost) },
    ];
    drawRanges();
    table.replaceChildren(h("table", null,
      h("thead", null, h("tr", null, h("th", null, "Fix"), ["Best in", "Days saved (median)", "Share of lost days saved (median)", "Middle 80% of factories"].map((t) => h("th", { class: "num" }, t)))),
      h("tbody", null, rows.map((r) => h("tr", null,
        h("td", null, r.name), h("td", { class: "num" }, r.wins ?? ""), h("td", { class: "num" }, quantile(r.days, 0.5).toFixed(0)),
        h("td", { class: "num" }, percent(quantile(r.share, 0.5))), h("td", { class: "num" }, `${percent(quantile(r.share, 0.1))} to ${percent(quantile(r.share, 0.9))}`))))));
  }

  root.append(
    h("div", { class: "lab" },
      h("div", { class: "card dials" }, h("h3", null, "How strong is each fix?"), h("p", { class: "small" }, "I picked the starting values. Change one and the ranking changes with it."), dials.map((d) => d.el), reset),
      h("div", { class: "card" }, verdict, bars, close,
        h("h3", { style: "margin-top:26px" }, "Share of lost days each fix saves"),
        h("p", { class: "small" }, "The dot is the middle factory. The line covers the middle 80% of factories."), ranges),
      h("div", { class: "card wide" }, h("h3", null, "Where each fix wins"),
        h("p", null, "Every dot is one factory, and its height is the days that fix saved there. Dark dots are the factories where it beat the other four. Each fix does most where its own problem is biggest."), plots),
    ),
    h("p", { class: "note" }, `Every number is an average of ${data.runs} saved runs. A factory faces the same faults and the same empty shelves with every fix, so the difference comes from the fix. I set the input ranges by looking at the factories with no fix at all, before I ran any of the five. All of it is made up, so it shows how to choose a fix, and says nothing about a real factory.`),
    h("details", { style: "margin-top:14px" }, h("summary", null, "Show the numbers as a table"), table),
  );
  paint();
}

function rangeChart(rows, W) {
  const ROW = 30, x = scale(0, 1, W < 480 ? 144 : 180, W - 48), H = rows.length * ROW + 24;
  const svg = s("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Share of lost days saved by each fix. The same numbers are in the table below." });
  for (const v of W < 480 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]) svg.append(s("line", { class: v ? "grid" : "axis", x1: x(v), x2: x(v), y1: 0, y2: H - 22 }), s("text", { x: x(v), y: H - 5, "text-anchor": "middle" }, percent(v)));
  rows.forEach((r, i) => {
    const cy = i * ROW + 15, [lo, mid, hi] = [0.1, 0.5, 0.9].map((q) => Math.max(0, quantile(r.share, q)));
    const all = i === rows.length - 1, colour = all ? "#161c22" : "#1b6a88";
    const hit = s("rect", { class: "hit", x: 0, y: cy - 14, width: W, height: 28 });
    tip(hit, `${r.name}: ${percent(mid)} saved`, `Middle 80% of factories: ${percent(lo)} to ${percent(hi)}`);
    svg.append(
      s("text", { x: 0, y: cy + 5, class: "strong" }, r.name),
      s("line", { x1: x(lo), x2: x(hi), y1: cy, y2: cy, stroke: colour, "stroke-width": 6, "stroke-linecap": "round", "stroke-opacity": 0.28 }),
      s("circle", { cx: x(mid), cy, r: 6.5, fill: colour, stroke: "#fff", "stroke-width": 2 }),
      s("text", { x: x(hi) + 11, y: cy + 5, class: "strong" }, percent(mid)), hit);
  });
  return svg;
}
