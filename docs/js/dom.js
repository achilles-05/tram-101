// Small helpers for building HTML, SVG and tooltips.

const SVG = "http://www.w3.org/2000/svg";

function build(el, attrs, children) {
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const h = (tag, attrs, ...children) => build(document.createElement(tag), attrs, children);
export const s = (tag, attrs, ...children) => build(document.createElementNS(SVG, tag), attrs, children);
export const scale = (d0, d1, r0, r1) => (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export const days = (n) => `${n} ${n === 1 ? "day" : "days"}`;

const box = document.getElementById("tip");

// Shows a tooltip on hover and on keyboard focus.
export function tip(el, title, text) {
  const show = (x, y) => {
    box.replaceChildren(h("b", null, title), text ?? "");
    box.hidden = false;
    const { width, height } = box.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - width - 8))}px`;
    box.style.top = `${y - height - 12 < 8 ? y + 18 : y - height - 12}px`;
  };
  const hide = () => { box.hidden = true; };
  el.addEventListener("pointermove", (e) => show(e.clientX, e.clientY));
  el.addEventListener("pointerleave", hide);
  el.addEventListener("blur", hide);
  el.addEventListener("focus", () => {
    if (!el.matches(":focus-visible")) return;
    const r = el.getBoundingClientRect();
    show(r.left + r.width / 2, r.top);
  });
  return el;
}

// Draws a chart at the width it really has, so its text is never scaled down.
export function fit(box, draw) {
  let width = 0;
  const paint = () => {
    const now = Math.round(box.clientWidth);
    if (now && now !== width) { width = now; box.replaceChildren(draw(now)); }
  };
  new ResizeObserver(paint).observe(box);
  return () => { width = 0; paint(); };
}

// A row of buttons where one is pressed.
export function choice(options, current, onPick, label) {
  const row = h("div", { class: "switch", role: "group", "aria-label": label });
  const paint = (value) => row.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", options[i][0] === value));
  row.append(...options.map(([value, text]) => h("button", { type: "button", onclick: () => { paint(value); onPick(value); } }, text)));
  paint(current);
  return row;
}

export function slider(attrs, onInput) {
  const input = h("input", { type: "range", ...attrs });
  const fill = () => input.style.setProperty("--fill", `${((input.value - input.min) / (input.max - input.min)) * 100}%`);
  input.addEventListener("input", () => { fill(); onInput(Number(input.value)); });
  input.refill = fill;
  fill();
  return input;
}
