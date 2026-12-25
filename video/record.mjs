// Films the page for the project video and saves the cover picture.
//
//   npm install        gets playwright-core, which drives the Chrome you already have
//   node record.mjs    writes docs/media/tram-101.mp4 and docs/media/cover.jpg (needs ffmpeg)
//
// The page runs on a clock that this script moves by hand, one frame at a time. A slow computer
// makes the filming slower, never the film. Each scene is filmed on its own page, several at a
// time, and the scenes are joined at the end.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { chromium } from "playwright-core";

const DOCS = resolve(import.meta.dirname, "../docs");
const MEDIA = join(DOCS, "media");
const PREVIEW = process.argv.includes("--preview"); // every 15th frame, as one picture per scene
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const SKIP = PREVIEW ? 15 : 1;
const TICK = 32; // ms of page time per frame: two steps of the page's own 16 ms loop
const VIEW = { width: 1440, height: 810 }, SHARPNESS = 4 / 3; // together 1920 x 1080
const AT_ONCE = 5;
const COLOUR = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"];
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find(existsSync);

// What is drawn on top of the page: captions, a pointer and the closing card -----------------------

const STYLE = `
.stage { height: calc(100svh - var(--bar-h) - 76px) !important; }
#cap { position: fixed; inset: auto 0 0; height: 76px; z-index: 100; background: #161c22; color: #fff; display: flex; align-items: center; justify-content: center; gap: 16px; font: 600 25px/1.2 Barlow; }
#cap b { background: #ffb000; color: #161c22; border-radius: 6px; padding: 5px 11px 6px; font: 700 23px/1 "Barlow Condensed"; }
#mouse { position: fixed; left: 0; top: 0; z-index: 120; width: 30px; height: 30px; pointer-events: none; filter: drop-shadow(0 2px 3px rgb(0 0 0 / .35)); }
#ring { position: fixed; left: 0; top: 0; z-index: 119; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%; border: 5px solid #ffb000; opacity: 0; pointer-events: none; }
#card { position: fixed; inset: 0; z-index: 140; background: #120f0a; color: #fff; display: grid; place-content: center; justify-items: center; gap: 22px; opacity: 0; font: 500 27px/1.35 Barlow; text-align: center; }
#card h1 { font: 900 150px/1 Doto; font-variation-settings: "ROND" 100; color: #ffb000; }
#card small { font-size: 20px; color: #b9b2a5; }
`;

function overlay() {
  const add = (tag, id, html = "") => { const el = document.createElement(tag); el.id = id; el.innerHTML = html; document.body.append(el); return el; };
  const cap = add("div", "cap"), ring = add("div", "ring"), card = add("div", "card", "<h1>TRAM 101</h1><p>achilles-05.github.io/tram-101</p><small>A student project, not connected with Alstom.<br>Every factory number is made up.</small>");
  const mouse = add("div", "mouse", '<svg viewBox="0 0 30 30"><path d="M4 2v21l5.6-5 3.6 8.4 4.2-1.8-3.6-8.2h7.6z" fill="#161c22" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>');
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
  const jobs = new Set(), seen = new WeakMap(), at = { x: 900, y: 420 };
  const go = (seconds, step) => { jobs.add({ seconds, step, t: 0 }); };
  const place = () => { mouse.style.transform = `translate(${at.x - 4}px, ${at.y - 2}px)`; };
  place();
  // the page's own smooth scrolling would run on the real clock
  const reveal = (el) => {
    const box = el.closest(".panel-body");
    if (!box) return false;
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    const by = r.bottom > b.bottom - 16 ? r.bottom - b.bottom + 16 : r.top < b.top ? r.top - b.top - 16 : 0, from = box.scrollTop;
    if (by) go(0.5, (t) => { box.scrollTop = from + by * ease(t); });
    return by !== 0;
  };
  Element.prototype.scrollIntoView = function () { reveal(this); };
  // the page draws on every step of its loop, and the film only needs the last one
  const { renderer } = window.tram101.view, draw = renderer.render.bind(renderer);
  let scene = null;
  renderer.render = (...args) => { scene = args; };
  window.film = {
    reveal,
    step(ms, show = true) {
      if (show && scene) { draw(...scene); scene = null; }
      for (const job of jobs) { job.t += ms / 1000 / job.seconds; job.step(Math.min(1, job.t)); if (job.t >= 1) jobs.delete(job); }
      // CSS transitions and animations also follow the film's clock
      for (const a of document.getAnimations()) {
        if (!seen.has(a)) { seen.set(a, 0); a.pause(); }
        const t = seen.get(a) + ms, end = a.effect.getComputedTiming().endTime;
        seen.set(a, t);
        if (t >= end) a.finish(); else a.currentTime = t;
      }
    },
    say(text, no) { cap.innerHTML = (no ? `<b>${no}</b>` : "") + `<span>${text}</span>`; },
    move(target, seconds) {
      const r = target.getBoundingClientRect(), from = { ...at };
      const to = { x: r.left + Math.min(r.width / 2, 150), y: r.top + r.height * 0.55 };
      go(seconds, (t) => { at.x = from.x + (to.x - from.x) * ease(t); at.y = from.y + (to.y - from.y) * ease(t); place(); });
    },
    press() { go(0.45, (t) => { ring.style.transform = `translate(${at.x}px, ${at.y}px) scale(${0.3 + t})`; ring.style.opacity = t < 1 ? 1 - t : 0; }); },
    slide(input, to, seconds) {
      const from = Number(input.value), low = Number(input.min), high = Number(input.max), step = Number(input.step) || 1;
      let last = from;
      go(seconds, (t) => {
        const v = Math.round((from + (to - from) * ease(t) - low) / step) * step + low, r = input.getBoundingClientRect();
        if (v !== last) { last = v; input.value = v; input.dispatchEvent(new Event("input", { bubbles: true })); }
        at.x = r.left + 12 + (r.width - 24) * ((v - low) / (high - low)); at.y = r.top + r.height * 0.6; place();
      });
    },
    thumb(input, seconds) {
      const r = input.getBoundingClientRect(), from = { ...at };
      const x = r.left + 12 + (r.width - 24) * ((input.value - input.min) / (input.max - input.min)), y = r.top + r.height * 0.6;
      go(seconds, (t) => { at.x = from.x + (x - from.x) * ease(t); at.y = from.y + (y - from.y) * ease(t); place(); });
    },
    scroll(y, seconds) { const from = scrollY; go(seconds, (t) => scrollTo({ top: from + (y - from) * ease(t), behavior: "instant" })); },
    pointer(on) { mouse.style.display = on ? "" : "none"; },
    end(seconds) { go(seconds, (t) => { card.style.opacity = t; }); },
  };
}

// One page being filmed ---------------------------------------------------------------------------

class Film {
  constructor(page, cdp, out) { Object.assign(this, { page, cdp, out, frames: 0, speed: 1 }); }
  async frame() {
    await this.page.clock.runFor(TICK * this.speed);
    const show = this.frames++ % SKIP === 0;
    const y = await this.page.evaluate(([ms, s]) => { window.film.step(ms, s); return scrollY; }, [TICK, show]);
    if (!show) return;
    // without a scale of its own Chrome hands back the picture at 1440 x 810
    const { data } = await this.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 94, optimizeForSpeed: true, clip: { x: 0, y, ...VIEW, scale: SHARPNESS } });
    if (!this.out.write(Buffer.from(data, "base64"))) await new Promise((done) => this.out.once("drain", done));
  }
  async hold(seconds) { for (let i = 0; i < Math.round(seconds * 30); i++) await this.frame(); }
  async until(test, limit = 25) { for (let i = 0; i < limit * 30; i++) { if (await this.page.evaluate(test)) return; await this.frame(); } throw new Error(`waited too long for ${test}`); }
  say(text, no) { return this.page.evaluate(([t, n]) => window.film.say(t, n), [text, no]); }
  call(name, selector, ...rest) { return this.page.locator(selector).first().evaluate((el, [n, r]) => window.film[n](el, ...r), [name, rest]); }
  // Scrolls inside the panel first, if the thing to press is out of sight.
  async reveal(selector) {
    if (await this.page.locator(selector).first().evaluate((el) => window.film.reveal(el))) await this.hold(0.55);
  }
  async click(selector, seconds = 0.7, after = 0.5) {
    await this.reveal(selector);
    await this.call("move", selector, seconds);
    await this.hold(seconds + 0.12);
    await this.page.evaluate(() => window.film.press());
    await this.tap(selector);
    await this.hold(after);
  }
  // chart marks are SVG, which has no click() of its own
  tap(selector) { return this.page.locator(selector).first().evaluate((el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))); }
  async slide(selector, to, seconds) {
    await this.call("thumb", selector, 0.6);
    await this.hold(0.65);
    await this.call("slide", selector, to, seconds);
    await this.hold(seconds);
  }
  async scroll(selector, seconds, gap = 14) {
    const y = await this.page.locator(selector).first().evaluate((el, g) => el.getBoundingClientRect().top + scrollY - document.querySelector(".top").offsetHeight - g, gap);
    await this.page.evaluate(([top, s]) => window.film.scroll(top, s), [y, seconds]);
    await this.hold(seconds);
  }
  // Lets fades and moves finish before the first frame.
  async settle() { for (let i = 0; i < 3; i++) { await this.page.clock.runFor(48); await this.page.evaluate(() => window.film.step(900, false)); } }
  // Does the stops before a scene without filming them.
  async skipTo(stop) {
    const tap = async (selector, ms) => { await this.tap(selector); await this.page.clock.runFor(ms); };
    const stops = [
      ["#route button >> nth=0", "#hold", "#panel .switch button >> nth=1", "[data-id=return]"],
      ["#panel .hit >> nth=4", ".clues button >> nth=2"],
      ["#follow"],
      ["#panel .pairs button >> nth=0", "[data-station='7']", "#panel .pairs button >> nth=1", "[data-station='6']"],
    ];
    for (let i = 0; i < stop; i++) {
      if (i) await tap("#next", 2500);
      if (i === 2) await this.page.waitForFunction(() => !document.querySelector("#follow").disabled);
      for (const selector of stops[i]) await tap(selector, selector === "#follow" ? 7000 : 1800);
    }
    await this.page.evaluate(() => { const next = document.querySelector("#next"); if (next) window.film.move(next, 0.01); });
    await this.settle();
  }
}

// The scenes ----------------------------------------------------------------------------------------

const SCENES = {
  async build(f) {
    await f.say("Alstom is building 100 trams in Dandenong. This is a made-up 101st.");
    await f.hold(3);
    await f.click("#start", 0.9, 0.4);
    await f.page.evaluate(() => window.film.pointer(false));
    await f.say("Tram 101 is welded, painted and fitted out");
    f.speed = 1.75;
    await f.until(() => window.tram101.view.stopped);
    f.speed = 1;
    await f.say("Then its door arrives 0.3 mm too wide");
    await f.until(() => document.querySelector("#hold"));
    await f.hold(0.6);
  },
  async nc(f) {
    await f.page.evaluate(() => document.querySelectorAll("#route button")[0].click());
    await f.page.clock.runFor(4500);
    await f.settle();
    await f.say("The door goes on hold, and line-stoppers go first", "1 NC Cell");
    await f.click("#hold", 0.8, 1.4);
    await f.click("#panel .switch button >> nth=1", 0.7, 1.2);
    await f.say("Nobody can use it as is without engineering sign-off", "1 NC Cell");
    await f.click("[data-id=asis]", 0.7, 1.6);
    await f.click("[data-id=return]", 0.5, 1.1);
  },
  async quality(f) {
    await f.skipTo(1);
    await f.say("Find where the drift starts", "2 Quality");
    await f.click("#next", 0.2, 1.3);
    await f.click("#panel .hit >> nth=4", 0.8, 1.3);
    await f.say("Trace the cause, and the 8D report fills in", "2 Quality");
    await f.click(".clues button >> nth=2", 0.8, 0.9);
    await f.reveal(".eight");
    await f.hold(2);
  },
  async system(f) {
    await f.skipTo(2);
    await f.say("Follow the door through a working SQLite database", "3 Global Single Instance");
    await f.click("#next", 0.2, 1.1);
    await f.page.waitForFunction(() => !document.querySelector("#follow").disabled);
    f.speed = 1.5;
    await f.click("#follow", 0.7, 0.2);
    await f.until(() => /^Next stop/.test(document.querySelector("#next")?.textContent));
    f.speed = 1;
    await f.say("Split it into two systems, and the stock count goes wrong", "3 Global Single Instance");
    await f.click("#panel .switch button >> nth=1", 0.7, 2.7);
  },
  async lean(f) {
    await f.skipTo(3);
    await f.say("Move work off the slowest station", "4 Lean");
    await f.click("#next", 0.2, 1.4);
    await f.click("#panel .pairs button >> nth=0", 0.7, 0.3);
    await f.click("[data-station='7']", 0.7, 0.8);
    await f.click("#panel .pairs button >> nth=1", 0.7, 0.3);
    await f.say("Now every station is faster than takt", "4 Lean");
    await f.click("[data-station='6']", 0.7, 1.6);
  },
  async introduction(f) {
    await f.skipTo(4);
    await f.say("Choose the first tram with the redesigned door", "5 Product Introduction");
    await f.click("#next", 0.2, 1.3);
    await f.slide("#first-tram", 20, 1.4);
    await f.say("Too early and the line waits. Too late and more trams need a retrofit.", "5 Product Introduction");
    await f.hold(1);
    await f.slide("#first-tram", 30, 1);
    await f.hold(1.2);
    await f.click("#next", 0.6, 0.2);
  },
  async rollout(f) {
    await f.skipTo(4);
    await f.page.evaluate(() => { document.querySelector("#next").click(); });
    await f.page.clock.runFor(2500);
    await f.settle();
    await f.page.evaluate(() => { const i = document.querySelector("#first-tram"); i.value = 30; i.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#next").click(); window.film.pointer(false); });
    await f.say("The new door fits, and Tram 101 rolls out");
    f.speed = 1.75;
    await f.until(() => document.querySelector(".score"));
    f.speed = 1;
    const [nothing, mine] = await f.page.locator(".score b").allInnerTexts();
    await f.say(`Doing nothing loses ${nothing} days. Doing all five jobs loses ${mine}.`);
    await f.hold(3.2);
  },
  async experiment(f) {
    await f.page.evaluate(() => { window.film.scroll(document.querySelector("#experiment").offsetTop, 0.01); });
    await f.settle();
    await f.say("Which fix is worth the most? I tried all five in 150 made-up factories.");
    await f.hold(1.3);
    await f.scroll("#experiment-body .lab", 0.8);
    await f.hold(1);
    await f.say("The strengths are my guesses, so each one has a slider");
    await f.slide("#dial-quality", 60, 1.4);
    await f.hold(1.5);
    await f.say("Each fix does most where its own problem is biggest");
    await f.page.evaluate(() => window.film.pointer(false));
    await f.scroll("#experiment-body .wide", 0.9);
    await f.hold(2);
    await f.say("One check on real dates: the E Class took 8 months longer than a steady pace");
    await f.scroll("#check", 1.1, -60);
    await f.hold(2.6);
    await f.page.evaluate(() => window.film.end(0.5));
    await f.hold(3.4);
  },
};

// Filming -------------------------------------------------------------------------------------------

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".wasm": "application/wasm", ".jpg": "image/jpeg" };
const server = createServer((req, res) => {
  const file = join(DOCS, req.url === "/" ? "index.html" : decodeURIComponent(req.url.split("?")[0]));
  if (!file.startsWith(DOCS + sep) || !existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${server.address().port}/`;
const work = mkdtempSync(join(tmpdir(), "tram-101-"));
const browser = await chromium.launch({ executablePath: CHROME, args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
mkdirSync(MEDIA, { recursive: true });

async function open() {
  const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: SHARPNESS });
  page.on("pageerror", (error) => console.error("page error:", error.message));
  await page.clock.install({ time: 0 });
  await page.goto(url);
  await page.waitForFunction(() => window.tram101 && document.querySelector("#experiment-body .wide") && document.querySelector("#check-body svg"));
  await page.clock.pauseAt(60000);
  return page;
}

async function film(name) {
  const page = await open();
  await page.addStyleTag({ content: STYLE });
  await page.evaluate(overlay);
  await page.clock.runFor(1600);
  const output = PREVIEW ? ["-vf", "scale=400:-1,tile=6x6:padding=4", "-frames:v", "1", join(work, `${name}.jpg`)]
    : ["-vf", "scale=in_range=full:in_color_matrix=bt601:out_range=limited:out_color_matrix=bt709,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", ...COLOUR, join(work, `${name}.mp4`)];
  const ffmpeg = spawn("ffmpeg", ["-y", "-v", "error", "-f", "image2pipe", "-framerate", "30", "-c:v", "mjpeg", "-i", "-", ...output], { stdio: ["pipe", "inherit", "inherit"] });
  ffmpeg.stdin.on("error", () => {}); // a preview stops reading when its picture is full
  const f = new Film(page, await page.context().newCDPSession(page), ffmpeg.stdin);
  try { await SCENES[name](f); } finally { ffmpeg.stdin.end(); await new Promise((done) => (ffmpeg.exitCode === null ? ffmpeg.once("close", done) : done())); await page.close(); }
  console.log(`${name.padEnd(13)} ${(f.frames / 30).toFixed(1)} s`);
  return f.frames / 30;
}

async function cover() {
  const page = await open();
  await page.clock.runFor(4000);
  writeFileSync(join(MEDIA, "cover.jpg"), await page.screenshot({ type: "jpeg", quality: 84, scale: "css" }));
  await page.close();
}

const names = Object.keys(SCENES).filter((n) => !ONLY || ONLY.includes(n));
const queue = [...names];
let seconds = 0;
try {
  await cover();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (queue.length) { const length = await film(queue.shift()); seconds += length; } }));
  console.log(`total ${seconds.toFixed(1)} s`);
  if (PREVIEW) console.log(`previews in ${work}`);
  else if (!ONLY) {
    writeFileSync(join(work, "list.txt"), names.map((n) => `file '${n}.mp4'`).join("\n"));
    const join_ = spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-i", join(work, "list.txt"), "-c:v", "libx264", "-preset", "slower", "-tune", "animation", "-crf", "30", "-pix_fmt", "yuv420p", ...COLOUR, "-movflags", "+faststart", join(MEDIA, "tram-101.mp4")], { stdio: "inherit" });
    if (join_.status) throw new Error("ffmpeg could not join the scenes");
    console.log("Wrote docs/media/tram-101.mp4 and docs/media/cover.jpg");
  }
} finally {
  await browser.close();
  server.close();
  if (!PREVIEW) rmSync(work, { recursive: true, force: true });
}
