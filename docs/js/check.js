// The reality check: three public dates from the E Class. More dates can be added
// by hand to data/eclass.json and the chart will show them.

import { h, s, scale, tip, fit } from "./dom.js";

const DAY = 86400000;
const long = (d) => new Date(d).toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const month = (d) => new Date(d).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });

export function showCheck(root, { points, orders }) {
  const known = points.map((p) => ({ ...p, t: Date.parse(p.date) })).sort((a, b) => a.t - b.t);
  const first = known[0], middle = known.find((p) => p.tram === 70), last = known.at(-1);
  const pace = (middle.t - first.t) / DAY / (middle.tram - first.tram);
  const predicted = first.t + pace * (last.tram - first.tram) * DAY;
  const gap = Math.round((last.t - predicted) / DAY / 30.44);

  const draw = (W) => {
    const H = Math.round(Math.max(270, W * 0.52)), RIGHT = W - 88;
    const x = scale(Date.UTC(2013, 0, 1), Date.UTC(2021, 9, 1), 40, RIGHT), y = scale(0, 100, H - 32, 40);
    const svg = s("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `E Class trams over time. A steady pace predicts tram 100 in ${month(predicted)}. It was delivered by ${long(last.t)}.` });
    for (const v of [0, 25, 50, 75, 100]) svg.append(s("line", { class: v ? "grid" : "axis", x1: 40, x2: RIGHT, y1: y(v), y2: y(v) }), s("text", { x: 32, y: y(v) + 4, "text-anchor": "end" }, v));
    for (let year = 2013; year <= 2021; year += 2) svg.append(s("text", { x: x(Date.UTC(year, 0, 1)), y: H - 9, "text-anchor": "middle" }, year));
    svg.append(s("text", { x: 32, y: 18, "text-anchor": "end" }, "Trams"));
    svg.append(
      s("line", { x1: x(first.t), y1: y(first.tram), x2: x(predicted), y2: y(last.tram), stroke: "#505c66", "stroke-width": 1.5, "stroke-dasharray": "6 4" }),
      s("polyline", { points: known.map((p) => `${x(p.t)},${y(p.tram)}`).join(" "), fill: "none", stroke: "#1b6a88", "stroke-width": 2.5, "stroke-linejoin": "round" }),
      s("circle", { cx: x(predicted), cy: y(last.tram), r: 6, fill: "#fff", stroke: "#505c66", "stroke-width": 2 }),
      s("text", { x: x(predicted) - 12, y: y(100) - 13, "text-anchor": "end" }, `Steady pace: ${month(predicted)}`),
      s("text", { x: x(last.t) + 13, y: y(100) - 3, class: "strong" }, "Real: by"),
      s("text", { x: x(last.t) + 13, y: y(100) + 13, class: "strong" }, "1 Oct 2021"),
      s("text", { x: x(middle.t) + 14, y: y(70) + 16, class: "strong" }, "Tram 70"),
      s("text", { x: x(first.t) + 28, y: y(1) - 5, class: "strong" }, "First tram"),
    );
    for (const p of known) {
      const hit = s("circle", { class: "hit", cx: x(p.t), cy: y(p.tram), r: 18, tabindex: 0 });
      tip(hit, `Tram ${p.tram}`, `${p.what} ${long(p.t)}`);
      svg.append(s("circle", { cx: x(p.t), cy: y(p.tram), r: 6, fill: "#1b6a88", stroke: "#fff", "stroke-width": 2 }), hit);
    }
    return svg;
  };
  const chart = h("div");
  fit(chart, draw);

  root.append(h("div", { class: "two" }, chart, h("div", null,
    h("p", null, `The first 70 trams came about ${Math.round(pace)} days apart. Keep that pace and tram 100 arrives in ${month(predicted)}. The real one was delivered by ${long(last.t)}, about ${gap} months later.`),
    h("p", null, `This is a rough check. The trams were ordered in batches (${orders}), and the three dates mark different things: an arrival, a tram in service and a delivery.`),
    h("p", null, "It is also why this project counts days lost in a made-up factory, and never forecasts when real trams will be finished."),
    h("p", { class: "small", style: "margin-top:16px" }, "Sources: ", ...known.flatMap((p, i) => [i ? ", " : "", h("a", { href: p.url }, p.source)]), "."),
  )));
}
