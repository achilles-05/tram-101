// The last thirty doors, the batch records behind them, and the 8D report. All made up.

import { h, s, scale, tip } from "./dom.js";

export const TARGET = 750;
export const LIMIT = 1.5;
export const OFF = [
  0.1, -0.3, 0.2, 0.0, -0.1, 0.3, -0.2, 0.1, -0.4, 0.2, -0.1, 0.4, -0.2, 0.1, -0.3,
  0.2, 0.0, -0.3, 0.3, -0.1, 0.4, 0.5, 0.7, 0.6, 0.9, 1.0, 1.1, 1.3, 1.4, 1.8,
];
export const DRIFT_BATCH = 5;

export const RECORDS = {
  "Steel lot": ["A", "A", "B", "B", "B", "B"],
  Shift: ["Day", "Night", "Day", "Night", "Day", "Night"],
  "Jig stop": ["Old", "Old", "Old", "Old", "New", "New"],
};

const mm = (off) => (TARGET + off).toFixed(1);

export function doorChart({ onBatch, solved = false, width = 388, height = 214 } = {}) {
  const x = scale(1, 30, width * 0.235, width - 8), y = scale(-2.1, 2.3, height - 26, 8);
  const half = (x(2) - x(1)) / 2;
  const chart = s("svg", { class: "chart", viewBox: `0 0 ${width} ${height}`, role: "group", "aria-label": "Width of the last 30 doors. The widths climb from batch 5 and door 30 is over the limit." });

  if (solved) chart.append(s("rect", { x: x(21) - half, y: 8, width: x(30) - x(21) + 2 * half, height: height - 34, fill: "#fff3d6" }));
  for (let b = 1; b < 6; b++) chart.append(s("line", { class: "grid", x1: x(b * 5) + half, x2: x(b * 5) + half, y1: 8, y2: height - 26 }));
  for (const [off, label] of [[LIMIT, "751.5"], [0, "750"], [-LIMIT, "748.5"]]) {
    const dashed = off !== 0;
    chart.append(
      s("line", { x1: x(1) - half, x2: x(30) + half, y1: y(off), y2: y(off), stroke: dashed ? "#505c66" : "#b9c3c9", "stroke-width": dashed ? 1.5 : 1, "stroke-dasharray": dashed ? "6 4" : null }),
      s("text", { x: x(1) - half - 6, y: y(off) + 4, "text-anchor": "end", class: dashed ? "strong" : "" }, label),
    );
  }
  chart.append(s("text", { x: x(1) - half + 5, y: y(LIMIT) - 6 }, "Limit"), s("text", { x: x(1) - half + 5, y: y(-LIMIT) + 16 }, "Limit"));
  chart.append(s("polyline", { points: OFF.map((off, i) => `${x(i + 1)},${y(off)}`).join(" "), fill: "none", stroke: "#1b6a88", "stroke-width": 2, "stroke-linejoin": "round" }));
  OFF.forEach((off, i) => chart.append(s("circle", { cx: x(i + 1), cy: y(off), r: i === 29 ? 6 : 4, fill: off > LIMIT ? "#c0271b" : "#1b6a88", stroke: "#fff", "stroke-width": 1.5 })));
  chart.append(s("text", { x: x(30) + half, y: y(1.8) - 11, "text-anchor": "end", class: "strong" }, "Tram 101"));

  for (let b = 1; b <= 6; b++) {
    const first = (b - 1) * 5;
    const zone = s("rect", {
      class: "hit", x: x(first + 1) - half, y: 0, width: 10 * half, height, rx: 4,
      tabindex: onBatch ? 0 : null, role: onBatch ? "button" : null, "aria-label": `Batch ${b}`,
    });
    if (onBatch) {
      zone.addEventListener("click", () => onBatch(b));
      zone.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onBatch(b); } });
      zone.addEventListener("pointerenter", () => { zone.style.fill = "rgb(27 106 136 / 0.1)"; });
      zone.addEventListener("pointerleave", () => { zone.style.fill = ""; });
    }
    tip(zone, `Batch ${b}`, `${OFF.slice(first, first + 5).map(mm).join(", ")} mm`);
    chart.append(s("text", { x: x(first + 3), y: height - 7, "text-anchor": "middle" }, onBatch || solved ? `Batch ${b}` : `${b}`), zone);
  }
  return chart;
}

// Each line is short on the page and longer in the printed report.
export const EIGHT_D = [
  ["D1", "Team", "NC Cell, Quality, door station and supplier", "One person each from the NC Cell, Quality, the door station and the door supplier."],
  ["D2", "Problem", "Door 30 is 751.8 mm wide. The limit is 751.5 mm.", "Door 30, for Tram 101, is 751.8 mm wide. The drawing allows 748.5 to 751.5 mm. The door does not fit, so the line has stopped."],
  ["D3", "Contain", "Door on hold. Doors 21 to 29 measured again, all inside the limits.", "Door 30 is on hold and marked. Doors 21 to 29 were measured again and all are inside the limits, so no other tram is affected."],
  ["D4", "Cause", "New jig stop before batch 5, never set back to zero.", "The supplier changed the stop on the welding jig before batch 5 and did not set it back to zero. It then moved a little with almost every door. The steel lot changed at batch 3 and the shift changes every batch, so neither fits the start of the drift."],
  ["D5", "Fix", "Set the stop to zero and pin it in place.", "Set the stop to zero, then pin it so that it cannot move."],
  ["D6", "Check", "The next five doors are within 0.4 mm of 750 mm.", "The next five doors were measured before they were sent. All are within 0.4 mm of 750 mm."],
  ["D7", "Prevent", "Alert when seven doors in a row are over 750 mm. Here that was door 27.", "Measure the first door after any change to the jig. Raise an alert when seven doors in a row are wider than 750 mm. In this case the alert would have come at door 27, three doors before the bad one."],
  ["D8", "Close", "Tell the team what was found, then close the case.", "Tell everyone who touched the case what was found, thank them, and close it."],
];

export function print8D(decision) {
  const what = { return: "returned to the supplier", scrap: "scrapped", repair: "sent to repair" }[decision] ?? "on hold";
  document.getElementById("print").replaceChildren(
    h("h1", null, "8D report: door too wide, Tram 101"),
    h("p", null, `Case NC-30. The door was ${what}. Printed ${new Date().toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })}.`),
    h("p", null, "This is a made-up example from a student project. It is not connected with Alstom."),
    h("table", null, h("tbody", null, EIGHT_D.map(([no, name, , text]) => h("tr", null, h("th", null, `${no} ${name}`), h("td", null, text))))),
    doorChart({ solved: true, width: 660, height: 250 }),
  );
  document.body.classList.add("printing");
  window.addEventListener("afterprint", () => document.body.classList.remove("printing"), { once: true });
  window.print();
}
