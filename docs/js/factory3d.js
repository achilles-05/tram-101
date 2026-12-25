// The factory floor: eight stations in a U, one tram in each, and the camera.
// It can play the story of Tram 101 or replay a run saved by the simulation.

import * as THREE from "three";
import { Tram, makeDoor, tint, merge, COLOURS } from "./tram3d.js";

const PITCH = 23;
const ROW = 9;
const TRAVERSER_X = 52;
const FLOOR = { x0: -50, x1: 64, z0: -21, z1: 22 };
const SKY = 0xdde4e7;

export const STATION_NAMES = ["Frame", "Body", "Paint", "Bogies", "Wiring", "Doors", "Interior", "Testing"];
const stationAt = (k) => (k < 4 ? { x: -34.5 + PITCH * k, z: -ROW } : { x: 34.5 - PITCH * (k - 4), z: ROW });

const SPOTS = {
  trolley: [11.5, 1.42, 13.4],
  hold: [6.2, 1.42, 17.6],
  truck: [29.3, 2.05, 17.4],
};

const VIEWS = {
  overview: { target: [-4, 0, 3], az: -31, el: 33, dist: 156 },
  door: { target: [11.5, 1.5, 11], az: 16, el: 17, dist: 30 },
  hold: { target: [8.6, 1.3, 15.4], az: 24, el: 19, dist: 27 },
  gauge: { target: [6.4, 1.5, 17.6], az: -10, el: 13, dist: 17 },
  store: { target: [21.5, 1.4, 15.5], az: 12, el: 22, dist: 44 },
  lean: { target: [3, 0, 3], az: 9, el: 40, dist: 142 },
  change: { target: [2, 0, 2], az: -24, el: 33, dist: 150 },
  stop: { target: [-64, 1.6, 9], az: -38, el: 14, dist: 44 },
  replay: { target: [-2, 0, 5], az: -22, el: 42, dist: 158 },
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const inOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const linear = (t) => t;
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const tube = (r, h, x, y, z, n = 14) => new THREE.CylinderGeometry(r, r, h, n).translate(x, y, z);

// Where a tram is on its way through the line. Whole numbers are stations.
function pathPoint(s) {
  if (s <= 0) return { x: -34.5 + s * PITCH, z: -ROW };
  const k = Math.floor(s), t = s - k;
  if (k === 3 && t > 0) {
    const side = TRAVERSER_X - 34.5, total = side * 2 + ROW * 2, d = t * total;
    if (d < side) return { x: 34.5 + d, z: -ROW };
    if (d < side + ROW * 2) return { x: TRAVERSER_X, z: -ROW + (d - side) };
    return { x: TRAVERSER_X - (d - side - ROW * 2), z: ROW };
  }
  if (s >= 7) return { x: -34.5 - (s - 7) * 30, z: ROW };
  const a = stationAt(k), b = stationAt(Math.min(7, k + 1));
  return { x: lerp(a.x, b.x, t), z: a.z };
}

export class FactoryView {
  constructor(canvas, labels, { calm = false } = {}) {
    this.canvas = canvas;
    this.labelLayer = labels;
    this.calm = calm;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 190, 420);
    this.camera = new THREE.PerspectiveCamera(27, 1, 1, 1200);
    this.eye = { ...VIEWS.overview, target: new THREE.Vector3(...VIEWS.overview.target) };
    this.orbit = { az: 0, el: 0, wantAz: 0, wantEl: 0 };
    this.cover = { right: 0, bottom: 0 }; // where the picture should sit
    this.shift = null; // where it sits now, on its way there
    this.idling = false;
    this.act = 0;
    this.follow = null;
    this.tweens = [];
    this.fast = false;
    this.clock = 0;
    this.labels = [];
    this.mode = "story";
    this.beat = 6.72;
    this.stopped = false;

    this.light();
    this.floor();
    this.equipment();
    this.people();
    this.outdoors();
    this.trams();
    this.storyProps();
    this.effects();
    this.stationLabels();
    this.dragToLook();
    this.applyBeat();
  }

  // Building the scene ------------------------------------------------------

  light() {
    this.scene.add(new THREE.HemisphereLight(0xf6faff, 0xb4c0c7, 1.8));
    const sun = (this.sun = new THREE.DirectionalLight(0xfff8ee, 2.45));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.05;
    sun.shadow.radius = 3;
    this.scene.add(sun, sun.target);
  }

  solid(parts, options = {}) {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, ...options });
    const mesh = new THREE.Mesh(merge(parts), material);
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  floor() {
    const { x0, x1, z0, z1 } = FLOOR;
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const table = new THREE.Mesh(new THREE.PlaneGeometry(700, 500), new THREE.ShadowMaterial({ opacity: 0.13 }));
    table.rotation.x = -Math.PI / 2;
    table.position.y = -1.6;
    table.receiveShadow = true;
    this.scene.add(table);

    const flat = (width, depth, x, z, colour, y = 0.012) => tint(box(width, 0.012, depth, x, y, z), colour);
    const parts = [
      tint(box(w, 1.5, d, cx, -0.75, cz), 0xcfd6d9),
      flat(18.4, 36.5, TRAVERSER_X, 0, 0xaeb8bd),
      ...[-6, 0, 6].flatMap((dx) => [-0.3, 0.3].map((o) => flat(0.14, 36, TRAVERSER_X + dx + o, 0, 0x86929a, 0.024))),
    ];
    for (const z of [-ROW, ROW]) {
      for (const side of [-0.74, 0.74]) parts.push(tint(box(x0 * -1 + 42.6, 0.07, 0.11, (x0 + 42.6) / 2, 0.035, z + side), 0x7d8991));
    }
    for (let k = 0; k < 8; k++) {
      const { x, z } = stationAt(k);
      parts.push(flat(PITCH - 1.2, 8.6, x, z, 0xe6eaeb, 0.008));
      for (const s of [-1, 1]) parts.push(flat(PITCH - 1.2, 0.12, x, z + s * 4.3, 0xffffff), flat(0.12, 8.6, x + s * (PITCH - 1.2) / 2, z, 0xffffff));
    }
    // hold area
    const hx = 6.2, hz = 17.6;
    parts.push(flat(6.4, 5, hx, hz, 0xf3dcd8, 0.01));
    for (const s of [-1, 1]) parts.push(flat(6.4, 0.18, hx, hz + s * 2.5, 0xc92a1e), flat(0.18, 5, hx + s * 3.2, hz, 0xc92a1e));
    this.solid(parts, { roughness: 0.9 }).castShadow = false;

    const paintText = (text, x, z, width, colour = "#aab4b9", ratio = 4) => {
      const canvas = document.createElement("canvas");
      canvas.width = 1024; canvas.height = 1024 / ratio;
      const g = canvas.getContext("2d");
      g.font = `700 ${canvas.height * 0.86}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
      g.fillStyle = colour; g.textBaseline = "middle";
      g.fillText(text, 0, canvas.height * 0.55, 1024);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width / ratio), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x + width / 2, 0.03, z);
      this.scene.add(mesh);
    };
    for (let k = 0; k < 8; k++) {
      const { x, z } = stationAt(k);
      paintText(`${k + 1} ${STATION_NAMES[k]}`, x - 10.6, z + 3.2, 7.2);
    }
    paintText("HOLD", 3.4, 19.2, 4.4, "#c92a1e");
  }

  equipment() {
    const steel = 0xb4bfc5, pale = 0xeef1f1, blue = 0x6f94a5, dark = 0x4d5961, wood = 0xcdb08a, yellow = 0xd9ad3a;
    const p = [];
    const put = (g, c) => p.push(tint(g, c).toNonIndexed ? (g.index ? tint(g, c).toNonIndexed() : tint(g, c)) : g);

    // back wall with windows
    put(box(114, 6.4, 0.5, 7, 3.2, -21), pale);
    for (let i = 0; i < 12; i++) put(box(7.4, 2.4, 0.2, -44 + i * 9.4, 4.1, -20.7), 0xb8d0da);
    for (let i = 0; i < 13; i++) put(box(0.5, 7, 0.9, -48.8 + i * 9.4, 3.5, -20.8), steel);

    const portal = (x, z, height = 6.2, half = 3.7, colour = steel) => {
      for (const s of [-1, 1]) put(box(0.34, height, 0.34, x, height / 2, z + s * half), colour);
      put(box(0.42, 0.42, half * 2 + 0.34, x, height, z), colour);
    };
    for (let k = 0; k < 8; k++) {
      const { x, z } = stationAt(k);
      if (k !== 2) { portal(x - 8.6, z); portal(x + 8.6, z); }
      if (k !== 2) put(box(17.6, 0.24, 0.24, x, 6.3, z - 3.4), steel);
    }
    // hoist beams over body, bogies and doors
    for (const k of [1, 3, 5]) {
      const { x, z } = stationAt(k);
      put(box(17.6, 0.3, 0.3, x, 6.05, z), yellow);
      put(box(0.9, 0.5, 0.8, x + 3, 5.7, z), dark);
      put(box(0.05, 1.3, 0.05, x + 3, 4.9, z), dark);
    }
    // paint booth
    { const { x, z } = stationAt(2);
      for (const sx of [-10.3, 0, 10.3]) for (const s of [-1, 1]) put(box(0.26, 5.4, 0.26, x + sx, 2.7, z + s * 3.9), blue);
      for (const s of [-1, 1]) put(box(20.9, 0.26, 0.26, x, 5.4, z + s * 3.9), blue);
      for (const sx of [-6, 0, 6]) { put(tube(1.05, 0.5, x + sx, 5.8, z - 1), steel); put(tube(0.8, 0.12, x + sx, 6.1, z - 1), dark); }
    }
    // working platforms behind the trams
    for (const k of [4, 5, 6, 7]) {
      const { x, z } = stationAt(k);
      put(box(15, 0.14, 1.2, x, 1.05, z - 2.55), blue);
      for (let i = 0; i < 6; i++) put(box(0.1, 1.05, 0.1, x - 7.2 + i * 2.88, 0.52, z - 3.05), dark);
      put(box(15, 0.07, 0.07, x, 2.05, z - 3.1), yellow);
      for (let i = 0; i < 6; i++) put(box(0.06, 1, 0.06, x - 7.2 + i * 2.88, 1.55, z - 3.1), yellow);
    }
    // jacks at the bogie station and spare bogies
    { const { x, z } = stationAt(3);
      for (const sx of [-6.4, 6.4]) for (const s of [-1, 1]) { put(box(0.5, 2.6, 0.5, x + sx, 1.3, z + s * 2.15), yellow); put(box(0.8, 0.12, 0.9, x + sx, 0.06, z + s * 2.2), dark); }
      for (const sx of [-4, 0, 4]) { put(box(2.2, 0.26, 1.5, x + sx, 0.46, z + 5.9), dark); for (const w of [-0.7, 0.7]) put(new THREE.CylinderGeometry(0.31, 0.31, 1.6, 14).rotateX(Math.PI / 2).translate(x + sx + w, 0.31, z + 5.9), 0x9aa5ac); }
    }
    // cable drums at wiring
    { const { x, z } = stationAt(4);
      [[-5, 0xff7a1a], [-3, 0x2f7fd0], [-1, 0xff7a1a], [1, 0x2f7fd0]].forEach(([dx, c]) => {
        put(new THREE.CylinderGeometry(0.62, 0.62, 0.9, 18).rotateX(Math.PI / 2).translate(x + dx, 0.85, z + 5.6), c);
        for (const s of [-0.5, 0.5]) put(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 20).rotateX(Math.PI / 2).translate(x + dx, 0.85, z + 5.6 + s), wood);
      });
    }
    // seats waiting at interior, crates and a desk at testing
    { const { x, z } = stationAt(6);
      for (let i = 0; i < 6; i++) { const sx = x - 5 + i * 1.5; put(box(1.3, 0.14, 1.2, sx, 0.07, z + 5.7), wood); for (const s of [-0.3, 0.3]) { put(box(0.5, 0.12, 0.5, sx + s, 0.5, z + 5.6), COLOURS.door); put(box(0.5, 0.6, 0.1, sx + s, 0.8, z + 5.35), COLOURS.door); } }
    }
    { const { x, z } = stationAt(7);
      put(box(2.6, 0.9, 1, x - 3, 0.45, z + 5.8), pale); put(box(1.1, 0.75, 0.1, x - 3.5, 1.35, z + 5.8), dark); put(box(1.1, 0.75, 0.1, x - 2.3, 1.35, z + 5.8), dark);
      put(box(20, 0.06, 0.06, x, 4.75, z), dark);
    }
    // steel for the frames and body panels
    { const a = stationAt(0), b = stationAt(1);
      for (let i = 0; i < 5; i++) put(box(8, 0.16, 0.3, a.x - 3, 0.12 + (i % 2) * 0.2, a.z + 5.4 + i * 0.32), 0x8a959c);
      for (let i = 0; i < 4; i++) put(box(5, 2, 0.1, b.x + 2, 1.1, b.z + 5.4 + i * 0.35), 0xa7b1b8);
    }
    // parts store: shelves with boxes, and a rack for doors
    for (const x of [19.4, 23.4]) {
      for (const sx of [-1.7, 1.7]) for (const s of [-0.5, 0.5]) put(box(0.1, 3, 0.1, x + sx, 1.5, 18.6 + s), blue);
      for (const y of [0.35, 1.35, 2.35]) {
        put(box(3.6, 0.08, 1.15, x, y, 18.6), steel);
        for (let i = 0; i < 4; i++) if ((x + i + y * 10) % 5 > 0.7) put(box(0.62, 0.42 + ((i * 7 + y * 4) % 3) * 0.1, 0.7, x - 1.25 + i * 0.84, y + 0.3, 18.6), i % 3 === 1 ? 0xdfe4e5 : wood);
      }
    }
    // desk of the NC handler, posts of the hold area
    put(box(2, 0.1, 0.9, 11.6, 0.95, 18.8), wood); for (const s of [-0.85, 0.85]) put(box(0.1, 0.9, 0.8, 11.6 + s, 0.45, 18.8), dark);
    put(box(0.8, 0.5, 0.06, 11.4, 1.3, 18.7), dark);
    for (const sx of [-3.2, 3.2]) for (const sz of [-2.5, 2.5]) { put(tube(0.07, 1.05, 6.2 + sx, 0.52, 17.6 + sz, 8), 0xc92a1e); }
    this.solid(p);

    const pane = new THREE.MeshStandardMaterial({ color: 0xcfe4ec, transparent: true, opacity: 0.28, roughness: 0.2, depthWrite: false, side: THREE.DoubleSide });
    const { x, z } = stationAt(2);
    const booth = new THREE.Mesh(merge([box(20.6, 5.2, 0.05, x, 2.7, z - 3.9), box(20.6, 0.05, 7.8, x, 5.4, z)]), pane);
    this.scene.add(booth);

    // one signal light per station
    this.signals = STATION_NAMES.map((_, k) => {
      const at = stationAt(k);
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.75, 16), new THREE.MeshBasicMaterial({ color: 0x1e9b5a }));
      lamp.position.set(at.x - 8.6, 6.8, at.z + 3.7);
      this.scene.add(lamp);
      return lamp;
    });

    this.traverser = new THREE.Mesh(new THREE.BoxGeometry(18.2, 0.12, 3.4), new THREE.MeshStandardMaterial({ color: 0xd9ad3a, roughness: 0.8 }));
    this.traverser.position.set(TRAVERSER_X, 0.05, -ROW);
    this.traverser.receiveShadow = this.traverser.castShadow = true;
    this.scene.add(this.traverser);

    this.robots = [0, 1].flatMap((k) => [-5.5, 0.6, 6.2].map((dx, i) => {
      const at = stationAt(k);
      const base = new THREE.Group(), lower = new THREE.Group(), upper = new THREE.Group();
      const paint = new THREE.MeshStandardMaterial({ color: 0x6f94a5, roughness: 0.55 });
      const part = (g, parent) => { const m = new THREE.Mesh(g, paint); m.castShadow = true; parent.add(m); };
      part(tube(0.42, 0.6, 0, 0.3, 0), base); part(box(0.36, 1.7, 0.36, 0, 0.85, 0), lower); part(box(0.26, 0.26, 1.6, 0, 0, -0.8), upper);
      lower.position.y = 0.55; upper.position.y = 1.7;
      lower.add(upper); base.add(lower);
      base.position.set(at.x + dx, 0, at.z + 2.7);
      this.scene.add(base);
      return { base, lower, upper, station: k, phase: i * 2.1 + k, tip: new THREE.Vector3() };
    }));
  }

  people() {
    const figure = (x, z, vest = 0xf26a2e, turn = 0) => [
      tint(new THREE.CapsuleGeometry(0.17, 0.5, 3, 8).translate(0, 0.45, 0), 0x55626b),
      tint(new THREE.CapsuleGeometry(0.24, 0.42, 3, 10).translate(0, 1.12, 0), vest),
      tint(new THREE.SphereGeometry(0.17, 12, 8).translate(0, 1.66, 0), 0xe9e2d6),
      tint(new THREE.SphereGeometry(0.19, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.7, 0), 0xffffff),
    ].map((g) => g.rotateY(turn).translate(x, 0, z));
    const spots = [
      [-30, -4.2], [-38, -3.8], [-14, -3.6], [-7, -4.4], [14, -3.4], [31, -3.2], [38, -4], [29, 13.1], [36.4, 12.9], [37.3, 13.2],
      [15.4, 13.2], [-8, 13], [-15.4, 13.4], [-32, 13.8], [-37, 14.9], [22.4, 15.9], [46, 14], [58, -15], [0, 0.4], [1.1, 0.2],
    ];
    this.solid(spots.flatMap(([x, z], i) => figure(x, z, i % 4 === 3 ? 0xd9e021 : 0xf26a2e, i)));
    this.handler = this.solid(figure(0, 0, 0xc92a1e));
    this.handler.position.set(9.9, 0, 18);
  }

  outdoors() {
    const p = [];
    const put = (g, c) => p.push(tint(g.index ? g.toNonIndexed() : g, c));
    put(box(38, 1.5, 21, -69, -0.75, 11.5), 0xc4d1bd);
    put(box(38, 0.02, 4.4, -69, 0.01, ROW), 0xcfd6d9);
    for (const s of [-0.74, 0.74]) put(box(38, 0.07, 0.11, -69, 0.035, ROW + s), 0x7d8991);
    put(box(20, 0.32, 2.6, -66, 0.16, 5.6), 0xe3e6e6);
    put(box(6, 0.14, 2, -66, 2.7, 5), 0x4d5961);
    for (const x of [-68.6, -63.4]) put(box(0.14, 2.4, 0.14, x, 1.5, 4.4), 0x4d5961);
    put(box(5.2, 1.6, 0.06, -66, 1.7, 4.3), 0xb8d0da);
    put(box(3, 0.1, 0.5, -66, 0.8, 4.8), 0xcdb08a);
    put(tube(0.06, 3, -59, 1.8, 5.4, 8), 0x4d5961);
    for (const [x, z, s] of [[-54.5, 2.6, 0.9], [-59.5, 2.4, 1.1], [-72.6, 2.7, 1.2], [-77.6, 3.2, 0.9], [-82.8, 2.9, 1.15], [-85.6, 19.6, 0.9]]) {
      put(tube(0.16 * s, 1.6 * s, x, 0.8 * s, z, 8), 0x9a8468);
      put(new THREE.SphereGeometry(1.35 * s, 10, 8).scale(1, 1.15, 1).translate(x, 2.7 * s, z), 0x8fae86);
      put(new THREE.SphereGeometry(0.95 * s, 10, 8).translate(x + 0.7 * s, 3.6 * s, z + 0.3), 0x9dbb92);
    }
    for (let i = 0; i < 15; i++) put(new THREE.SphereGeometry(0.75, 9, 7).scale(1.25, 0.8, 1).translate(-86 + i * 2.4, 0.35, 20.9 - (i % 2) * 0.25), i % 2 ? 0x8fae86 : 0x9dbb92);
    // factory gate
    for (const z of [4.4, 13.6]) put(box(0.6, 6.4, 0.6, -50, 3.2, z), 0xb4bfc5);
    put(box(0.8, 0.9, 10, -50, 6.2, ROW), 0xeef1f1);
    this.solid(p);
    const stopSign = this.textPlate("101", 1.5, 1.5, "#1b2229", "#ffb000", 150);
    stopSign.position.set(-59, 3.4, 5.44);
    this.scene.add(stopSign);
  }

  textPlate(text, w, h, background, ink, size) {
    const canvas = document.createElement("canvas");
    canvas.width = 256; canvas.height = (256 * h) / w;
    const g = canvas.getContext("2d");
    g.fillStyle = background; g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = ink; g.font = `700 ${size}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, 128, canvas.height * 0.54);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  }

  trams() {
    this.hero = new Tram({ hero: true });
    this.pool = Array.from({ length: 10 }, () => new Tram());
    for (const tram of [this.hero, ...this.pool]) this.scene.add(tram.group);
  }

  storyProps() {
    this.door = makeDoor();
    this.door.visible = false;
    this.scene.add(this.door);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.5, 2.2, 0.2)), new THREE.LineBasicMaterial({ color: 0xc92a1e }));
    this.door.add(edges);
    this.alarm = edges;

    const trolley = [box(1.9, 0.1, 1, 0, 0.22, 0), box(0.08, 1, 0.9, -0.92, 0.7, 0)].map((g) => tint(g, 0x6f94a5));
    for (const x of [-0.7, 0.7]) for (const z of [-0.4, 0.4]) trolley.push(tint(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10).rotateX(Math.PI / 2).translate(x, 0.12, z), 0x30383f));
    this.trolley = this.solid(trolley);
    this.trolley.visible = false;

    const t = [];
    const put = (g, c) => t.push(tint(g, c));
    put(box(6.4, 0.3, 2.5, -0.6, 0.72, 0), 0x4d5961);
    put(box(6.4, 0.12, 2.5, -0.6, 3.5, 0), 0xf4f5f3);
    put(box(6.4, 2.7, 0.08, -0.6, 2.2, -1.22), 0xf4f5f3);
    put(box(0.08, 2.7, 2.5, 2.56, 2.2, 0), 0xf4f5f3);
    put(box(2, 1.5, 2.4, 3.7, 1.45, 0), 0x6f94a5);
    put(box(1.3, 0.9, 2.3, 3.45, 2.5, 0), 0x27343d);
    put(box(1.4, 0.1, 2.4, 3.4, 3, 0), 0x6f94a5);
    for (const x of [-2.9, -1.8, 3.6]) for (const z of [-1.05, 1.05]) put(new THREE.CylinderGeometry(0.46, 0.46, 0.34, 16).rotateX(Math.PI / 2).translate(x, 0.46, z), 0x30383f);
    this.truck = this.solid(t);
    this.truck.position.set(30, 0, 17.4);

    // the two jobs that can move in the Lean step
    this.crates = ["Door cables", "Cable test"].map((name) => {
      const crate = this.solid([tint(box(1.6, 1.1, 1.4, 0, 0.65, 0), 0xffb000), tint(box(1.7, 0.1, 1.5, 0, 0.05, 0), 0xcdb08a)]);
      crate.visible = false;
      this.addLabel(name, "tag tag-job", () => [crate.position.x, crate.position.y + 1.5, crate.position.z], () => crate.visible);
      return crate;
    });
  }

  effects() {
    const N = 90;
    this.sparks = Array.from({ length: N }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3() }));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3).fill(-9999), 3));
    this.sparkPoints = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xff8a1f, size: 0.26, sizeAttenuation: true }));
    this.sparkPoints.frustumCulled = false;
    const m = new THREE.BufferGeometry();
    m.setAttribute("position", new THREE.BufferAttribute(new Float32Array(70 * 3).fill(-9999), 3));
    this.mist = new THREE.Points(m, new THREE.PointsMaterial({ color: 0xffb000, size: 0.3, transparent: true, opacity: 0.55, depthWrite: false }));
    this.mist.frustumCulled = false;
    this.scene.add(this.sparkPoints, this.mist);
  }

  stationLabels() {
    STATION_NAMES.forEach((name, k) => {
      const { x, z } = stationAt(k);
      this.addLabel(`${k + 1} ${name}`, "tag tag-station", () => [x, z > 0 ? 7.4 : 8.6, z], () => this.eye.dist > 100);
    });
    this.heroLabel = this.addLabel("Tram 101", "tag tag-hero", () => {
      const p = this.hero.group.position;
      return [p.x, 4.6, p.z];
    }, () => this.mode === "story" && this.hero.group.visible && this.eye.dist > 36);
    this.doorLabel = this.addLabel("", "tag tag-door", () => {
      const p = this.door.position;
      return [p.x, p.y + 1.75, p.z];
    }, () => this.door.visible && this.doorLabel.el.textContent !== "");
  }

  addLabel(text, className, where, when) {
    const el = document.createElement("div");
    el.className = className;
    el.textContent = text;
    this.labelLayer.append(el);
    const label = { el, where, when };
    this.labels.push(label);
    return label;
  }

  // Camera ------------------------------------------------------------------

  dragToLook() {
    let last = null;
    this.canvas.addEventListener("pointerdown", (e) => { last = [e.clientX, e.clientY]; this.canvas.setPointerCapture(e.pointerId); });
    this.canvas.addEventListener("pointermove", (e) => {
      if (!last) return;
      this.orbit.wantAz = clamp(this.orbit.wantAz - (e.clientX - last[0]) * 0.22, -65, 65);
      this.orbit.wantEl = clamp(this.orbit.wantEl + (e.clientY - last[1]) * 0.14, -12, 40);
      last = [e.clientX, e.clientY];
    });
    for (const type of ["pointerup", "pointercancel"]) this.canvas.addEventListener(type, () => { last = null; });
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.size = { w, h };
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // The part of the canvas that the panel covers, so the scene can sit in what is left.
  setCover(right, bottom = 0) {
    this.cover = { right, bottom };
  }

  placeCamera(dt) {
    const { w, h } = this.size;
    if (!this.shift || this.calm) this.shift = { ...this.cover };
    const near = 1 - Math.exp(-dt * 5), shift = this.shift;
    shift.right += (this.cover.right - shift.right) * near;
    shift.bottom += (this.cover.bottom - shift.bottom) * near;
    const freeW = w - shift.right, freeH = h - shift.bottom;
    const o = this.orbit, ease = 1 - Math.exp(-dt * 8);
    o.az += (o.wantAz - o.az) * ease;
    o.el += (o.wantEl - o.el) * ease;
    const az = THREE.MathUtils.degToRad(this.eye.az + o.az);
    const el = THREE.MathUtils.degToRad(clamp(this.eye.el + o.el, 5, 80));
    const wide = freeW / h;
    const back = Math.max(1, (this.eye.dist > 90 ? 1.72 : 1.25) / wide) * (h / freeH);
    const d = this.eye.dist * back;
    const t = this.eye.target;
    this.scene.fog.near = Math.max(190, d + 30); // a narrow screen needs a camera further back
    this.scene.fog.far = Math.max(420, d + 260);
    this.camera.position.set(t.x + d * Math.cos(el) * Math.sin(az), t.y + d * Math.sin(el), t.z + d * Math.cos(el) * Math.cos(az));
    this.camera.lookAt(t);
    this.camera.setViewOffset(w, h, shift.right / 2, shift.bottom / 2, w, h);

    const reach = clamp(this.eye.dist * 0.5, 20, 82);
    const shadow = this.sun.shadow.camera;
    shadow.left = shadow.bottom = -reach;
    shadow.right = shadow.top = reach;
    shadow.near = 10; shadow.far = 240;
    shadow.updateProjectionMatrix();
    this.sun.target.position.copy(t);
    this.sun.position.set(t.x - 44, t.y + 92, t.z + 58);
  }

  flyTo(name, seconds = 1.8) {
    const view = typeof name === "string" ? VIEWS[name] : name;
    const from = { ...this.eye, target: this.eye.target.clone() };
    const target = new THREE.Vector3(...view.target);
    this.follow = null;
    this.orbit.wantAz = this.orbit.wantEl = 0;
    return this.play(seconds, (t) => {
      this.eye.target.lerpVectors(from.target, target, t);
      this.eye.az = lerp(from.az, view.az, t);
      this.eye.el = lerp(from.el, view.el, t);
      this.eye.dist = lerp(from.dist, view.dist, t);
    }, inOut, "camera");
  }

  // Time --------------------------------------------------------------------

  // Only one movement at a time on each channel. A new one ends the old one.
  end(...channels) {
    for (const t of this.tweens) if (!t.dead && channels.includes(t.channel)) { t.dead = true; t.done(); }
  }

  play(seconds, step, ease = inOut, channel = null) {
    if (channel) this.end(channel);
    if (this.calm) seconds = 0.001;
    return new Promise((done) => this.tweens.push({ seconds, step, ease, done, channel, at: 0 }));
  }

  wait(seconds) { return this.play(seconds, () => {}, linear); }

  skip() { this.fast = true; }

  tick(dt) {
    this.clock += dt;
    for (const t of [...this.tweens]) {
      if (t.dead) continue;
      t.at = this.fast ? t.seconds : t.at + dt;
      const u = clamp(t.at / t.seconds, 0, 1);
      t.step(t.ease(u));
      if (u >= 1) { t.dead = true; t.done(); }
    }
    this.tweens = this.tweens.filter((t) => !t.dead);

    if (this.mode === "replay") this.applyReplay();
    else if (this.idling) { this.beat = (this.beat + dt / 8) % 10; this.applyBeat(); }
    if (this.follow) {
      const p = this.hero.group.position;
      this.eye.target.lerp(new THREE.Vector3(p.x + this.follow.dx, 1.4, p.z + this.follow.dz), 1 - Math.exp(-dt * 5));
    }
    this.animateDetails(dt);
    this.placeCamera(dt);
    this.renderer.render(this.scene, this.camera);
    this.placeLabels();
  }

  placeLabels() {
    const v = new THREE.Vector3(), spots = [];
    for (const label of this.labels) {
      const on = label.when();
      label.el.classList.toggle("on", on);
      if (!on) continue;
      v.set(...label.where()).project(this.camera);
      spots.push({ el: label.el, wide: label.el.textContent.length * 7 + 20, x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h });
    }
    // labels that would overlap move up, the lowest one keeps its place
    spots.sort((a, b) => b.y - a.y);
    spots.forEach((spot, i) => {
      for (const below of spots.slice(0, i)) if (Math.abs(spot.x - below.x) < (spot.wide + below.wide) / 2 && spot.y > below.y - 30) spot.y = below.y - 30;
      spot.el.style.transform = `translate(${spot.x}px, ${spot.y}px) translate(-50%, -100%)`;
    });
  }

  // The moving line -----------------------------------------------------------

  // On the title screen the line keeps moving. Tram 101 leaves, then comes back
  // as the next frame, ten beats later.
  idle() {
    this.stopped = false;
    this.idling = !this.calm;
    this.applyBeat();
  }

  // A beat is one step of the line. In the first part every tram moves on one
  // station, in the rest the stations do their work.
  applyBeat() {
    const MOVE = 0.42;
    const n = Math.floor(this.beat), phase = this.beat - n;
    const moving = phase < MOVE;
    const s = moving ? n - 1 + inOut(phase / MOVE) : n;
    const work = moving ? 0 : (phase - MOVE) / (1 - MOVE);
    this.working = !moving && work < 0.98 && !this.stopped;
    this.traverserAt = null;

    const place = (tram, offset) => {
      const at = s + offset, build = clamp(n + offset + work, 0, 8);
      tram.group.visible = at > -0.6 && at < 7.98;
      if (!tram.group.visible) return;
      this.put(tram, at, build);
    };
    for (const tram of this.pool) tram.group.visible = false;
    for (let o = -9; o <= 8; o++) if (o !== 0 && s + o > -0.6 && s + o < 7.98) place(this.pool[(o + 100) % 10], o);
    this.hero.group.visible = s > -0.6 && s < 8.7;
    this.put(this.hero, s, clamp(n + work, 0, 8));
    this.moveTraverser();
    if (!this.stopped) this.setSignals(STATION_NAMES.map(() => "go"));
  }

  put(tram, s, build) {
    const { x, z } = pathPoint(s);
    tram.group.position.set(x, s > 3.02 && s < 3.98 && Math.abs(x - TRAVERSER_X) < 9 ? 0.06 : 0, z);
    if (s > 3 && s < 4 && Math.abs(x - TRAVERSER_X) < 1) this.traverserAt = z;
    if (Math.abs(tram.build - build) > 1e-4) tram.setBuild(build);
  }

  moveTraverser() {
    const goal = this.traverserAt ?? -ROW;
    this.traverser.position.z += this.traverserAt === null ? (goal - this.traverser.position.z) * 0.08 : goal - this.traverser.position.z;
  }

  setSignals(states) {
    const colours = { go: 0x1e9b5a, wait: 0xffb000, stop: 0xd92d20 };
    states.forEach((state, k) => { this.signals[k].material.color.setHex(colours[state]); });
    this.signalStates = states;
  }

  animateDetails(dt) {
    const t = this.clock, flash = Math.sin(t * 7) > -0.2;
    this.signalStates?.forEach((state, k) => { if (state === "stop") this.signals[k].material.color.setHex(flash ? 0xd92d20 : 0x7a2019); });
    this.alarm.material.opacity = 1;
    this.alarm.visible = this.doorBad && flash;

    for (const r of this.robots) {
      const busy = this.working && !this.calm;
      const a = busy ? t * 2.2 + r.phase : r.phase;
      r.base.rotation.y = Math.sin(a * 0.6) * 0.7;
      r.lower.rotation.x = -0.25 + Math.sin(a) * 0.18;
      r.upper.rotation.x = 0.25 + Math.cos(a * 1.3) * 0.25;
      r.upper.localToWorld(r.tip.set(0, 0, -1.65));
    }
    this.animateSparks(dt);

    // the handler looks around while the case waits
    if (this.mode === "story") this.handler.rotation.y = Math.sin(t * 0.7) * 0.6;
  }

  animateSparks(dt) {
    const positions = this.sparkPoints.geometry.attributes.position;
    this.sparks.forEach((s, i) => {
      s.life -= dt;
      if (s.life <= 0) {
        const robot = this.robots[i % this.robots.length];
        if (this.working && !this.calm && Math.random() < 0.25 && Math.sin(this.clock * 3 + robot.phase * 2) > -0.3) {
          s.p.copy(robot.tip);
          s.v.set((Math.random() - 0.5) * 4, Math.random() * 3.2, (Math.random() - 0.2) * 3);
          s.life = 0.25 + Math.random() * 0.4;
        } else s.p.y = -9999;
      }
      s.v.y -= 11 * dt;
      s.p.addScaledVector(s.v, dt);
      positions.setXYZ(i, s.p.x, s.p.y, s.p.z);
    });
    positions.needsUpdate = true;

    const mist = this.mist.geometry.attributes.position;
    const inBooth = [this.hero, ...this.pool].find((tram) => tram.group.visible && tram.build > 2.13 && tram.build < 2.88);
    const booth = stationAt(2);
    this.mist.visible = Boolean(inBooth) && !this.stopped;
    if (this.mist.visible) {
      this.mist.material.color.setHex(inBooth === this.hero ? COLOURS.amber : 0xffffff);
      for (let i = 0; i < mist.count; i++) {
        const side = i % 2 ? 1 : -1;
        mist.setXYZ(i, booth.x + inBooth.sweep.value + (Math.random() - 0.3) * 1.4, 0.5 + Math.random() * 2.8, booth.z + side * (1.45 + Math.random() * 1.3));
      }
      mist.needsUpdate = true;
    }
  }

  // Story moves ---------------------------------------------------------------

  // Every new scene ends the one before it, so two of them never fight over the door.
  begin() {
    const act = ++this.act;
    return () => act === this.act;
  }

  nameDoor(text, good = false) {
    this.doorLabel.el.textContent = text;
    this.doorLabel.el.classList.toggle("good", good);
  }

  runTo(beat, seconds, ease = linear) {
    const from = this.beat;
    return this.play(seconds, (t) => { this.beat = lerp(from, beat, t); this.applyBeat(); }, ease, "line");
  }

  async rewind() {
    const on = this.begin();
    this.end("door", "truck", "swing");
    this.mode = "story";
    this.idling = this.stopped = this.doorBad = false;
    this.door.visible = this.trolley.visible = false;
    this.hideCrates();
    this.nameDoor("");
    this.flyTo({ target: [-34.5, 1.4, -9], az: 30, el: 35, dist: 47 }, 2.1);
    await this.runTo(0.42, 2, inOut);
    if (on()) this.follow = { dx: 2, dz: 0 };
  }

  async buildTram101(onStation) {
    const on = this.begin();
    for (let k = 0; k < 6; k++) {
      if (!on()) return;
      onStation(k);
      const end = k === 5 ? 5.9 : k + 1;
      const from = { az: this.eye.az, el: this.eye.el }, to = { az: [10, 24, 30, 22, 14, 14][k], el: [35, 32, 28, 24, 20, 18][k] };
      this.play(1.6, (t) => { this.eye.az = lerp(from.az, to.az, t); this.eye.el = lerp(from.el, to.el, t); }, inOut, "swing");
      await this.runTo(end, (end - this.beat) * 2.35);
    }
    if (!on()) return;
    this.stopped = true;
    this.working = false;
    this.setSignals(["wait", "wait", "wait", "wait", "wait", "stop", "go", "go"]);
  }

  setDoor(spot, turn = 0) {
    this.door.position.set(...(Array.isArray(spot) ? spot : SPOTS[spot]));
    this.door.rotation.set(0, turn, 0);
  }

  moveDoor(to, seconds, { lift = 0, turn = 0 } = {}) {
    const from = this.door.position.clone(), goal = new THREE.Vector3(...(Array.isArray(to) ? to : SPOTS[to]));
    const turnFrom = this.door.rotation.y;
    return this.play(seconds, (t) => {
      this.door.position.lerpVectors(from, goal, t);
      this.door.position.y += Math.sin(t * Math.PI) * lift;
      this.door.rotation.y = lerp(turnFrom, turn, t);
    }, inOut, "door");
  }

  slot() {
    const p = this.hero.group.position, s = this.hero.storyDoorSlot;
    return [p.x + s.x, s.y, p.z + s.z];
  }

  async doorDoesNotFit() {
    const on = this.begin();
    this.door.visible = this.trolley.visible = true;
    this.trolley.position.set(11.5, 0, 13.4);
    this.setDoor([24, 1.42, 13.4]);
    this.flyTo("door", 1.6);
    const roll = this.play(1.5, (t) => { this.trolley.position.x = lerp(24, 11.5, t); }, inOut);
    await Promise.all([this.moveDoor("trolley", 1.5), roll]);
    const [x, y, z] = this.slot();
    if (on()) await this.moveDoor([x, y, z + 0.32], 0.8);
    if (on()) this.doorBad = true;
    for (const dx of [0.12, -0.12, 0.08, 0]) if (on()) await this.moveDoor([x + dx, y, z + 0.32], 0.12);
    if (!on()) return;
    this.nameDoor("Does not fit");
    await this.moveDoor("trolley", 0.7);
  }

  async holdDoor() {
    const on = this.begin();
    this.doorBad = true;
    this.flyTo("hold", 1.4);
    this.trolley.visible = false;
    await this.moveDoor("hold", 1.3, { lift: 1.6, turn: -0.35 });
    if (on()) this.nameDoor("On hold");
  }

  // The last steps can be opened directly, so each one puts the scene in the right state.
  ensureStopped({ door = "hold" } = {}) {
    this.begin();
    this.end("door", "truck", "line", "swing");
    this.idling = false;
    this.hideCrates();
    if (!this.stopped || Math.floor(this.beat) !== 5) {
      this.beat = 5.9;
      this.stopped = true;
      this.applyBeat();
      this.working = false;
    }
    this.mode = "story";
    this.setSignals(["wait", "wait", "wait", "wait", "wait", "stop", "go", "go"]);
    this.trolley.visible = false;
    if (door === "hold") {
      this.door.visible = this.doorBad = true;
      this.truck.visible = true; this.truck.position.x = 30;
      this.setDoor("hold", -0.35);
      this.nameDoor("On hold");
    } else {
      this.door.visible = this.doorBad = false;
      this.nameDoor("");
    }
  }

  async doorLeaves(label) {
    const on = this.begin();
    await this.moveDoor("truck", 1.4, { lift: 1.4, turn: 0 });
    if (!on()) return;
    this.nameDoor(label);
    await this.wait(0.35);
    if (!on()) return;
    await this.play(1.7, (t) => {
      this.truck.position.x = 30 + 33 * t * t;
      this.door.position.x = SPOTS.truck[0] + 33 * t * t;
    }, linear, "truck");
    if (!on()) return;
    this.truck.visible = this.door.visible = this.doorBad = false;
    this.nameDoor("");
  }

  async newDoorArrives() {
    const on = this.begin();
    this.truck.visible = this.door.visible = true;
    this.doorBad = false;
    this.door.rotation.set(0, 0, 0);
    await this.play(1.6, (t) => {
      this.truck.position.x = 63 - 33 * t;
      this.door.position.set(SPOTS.truck[0] + 33 * (1 - t), SPOTS.truck[1], SPOTS.truck[2]);
    }, (t) => 1 - (1 - t) ** 2, "truck");
    if (on()) this.nameDoor("New door", true);
  }

  async fitDoor() {
    const on = this.begin();
    this.flyTo("door", 1.5);
    const [x, y, z] = this.slot();
    await this.moveDoor([x, y, z + 2.6], 1.5, { lift: 1.2 });
    if (on()) await this.moveDoor([x, y, z], 0.8);
    if (!on()) return;
    this.nameDoor("It fits", true);
    await this.wait(0.7);
    if (!on()) return;
    this.nameDoor("");
    this.hero.group.attach(this.door);
  }

  async rollOut(onStation) {
    const on = this.begin();
    this.stopped = false;
    this.follow = { dx: 0, dz: 2 };
    const start = { ...this.eye };
    this.play(5, (t) => { this.eye.az = lerp(start.az, -26, t); this.eye.dist = lerp(start.dist, 46, t); this.eye.el = lerp(start.el, 17, t); }, inOut, "swing");
    onStation(6);
    await this.runTo(7, 1.6);
    if (!on()) return;
    onStation(7);
    await this.runTo(8, 2.4);
    if (!on()) return;
    onStation(8);
    this.flyTo("stop", 3);
    const from = this.hero.group.position.x;
    await this.play(3.4, (t) => {
      this.beat = 8 + 0.42 * t;
      this.applyBeat();
      this.hero.group.position.x = lerp(from, -64.5, t);
      this.hero.setBuild(8);
    }, inOut, "line");
    if (!on()) return;
    this.stopped = true;
    this.working = false;
  }

  dropDoorFromTram() {
    if (this.door.parent !== this.scene) this.scene.attach(this.door);
  }

  crateSpot(i, k) {
    const { x, z } = stationAt(k);
    return new THREE.Vector3(x + 5.4 + i * 2, 0, z + 5.2);
  }

  showCrates(stations) {
    this.crates.forEach((crate, i) => { crate.visible = true; crate.position.copy(this.crateSpot(i, stations[i])); });
  }

  hideCrates() {
    for (const crate of this.crates) crate.visible = false;
  }

  moveCrate(i, to) {
    const crate = this.crates[i], from = crate.position.clone(), goal = this.crateSpot(i, to);
    return this.play(1.2, (t) => {
      crate.position.lerpVectors(from, goal, t);
      crate.position.y += Math.sin(t * Math.PI) * 9;
    }, inOut, `crate ${i}`);
  }

  // Replay of a saved run -------------------------------------------------------

  startReplay(run) {
    this.begin();
    this.mode = "replay";
    this.run = run;
    this.day = 0;
    this.idling = this.stopped = false;
    this.follow = null;
    this.hero.group.visible = false;
    this.door.visible = this.trolley.visible = false;
    this.hideCrates();
    this.flyTo("replay", 1.4);
  }

  applyReplay() {
    const { arrive, leave, stops, handler } = this.run, day = this.day, MOVE = 0.9;
    this.traverserAt = null;
    for (const tram of this.pool) tram.group.visible = false;
    const states = Array(8).fill("go");
    for (let i = 0; i < arrive.length; i++) {
      if (arrive[i][0] - 0.1 > day) break;
      if (leave[i][7] + MOVE * 1.4 < day) continue;
      let k = 0;
      while (k < 7 && arrive[i][k + 1] <= day) k++;
      const out = day > leave[i][7];
      const tram = this.pool[i % 10];
      const since = day - (out ? leave[i][7] : arrive[i][k]);
      const move = clamp(since / MOVE, 0, 1);
      const s = out ? 7 + inOut(clamp(since / (MOVE * 1.4), 0, 1)) : k - 1 + inOut(move);
      const span = Math.max(0.1, leave[i][k] - arrive[i][k] - MOVE);
      tram.group.visible = s > -0.6 && s < 7.98;
      if (tram.group.visible) this.put(tram, s, out ? 8 : k + clamp((since - MOVE) / span, 0, 1));
      if (!out && day > (i + k + 1) * 5 && leave[i][k] - day > 0) states[k] = "wait";
    }
    for (const [, k, from, to] of stops) if (from <= day && day < to) states[k] = "stop";
    this.setSignals(states);
    this.moveTraverser();
    this.working = true;

    // the one NC handler walks to the case being worked on
    let job = null;
    for (const h of handler) { if (h[0] > day) break; job = h; }
    const at = job && day < job[0] + job[2] ? stationAt(job[1]) : { x: 9.9, z: 14.6 };
    const p = this.handler.position, goal = [at.x + 1.6, at.z + 3.4];
    p.x += (goal[0] - p.x) * 0.12;
    p.z += (goal[1] - p.z) * 0.12;
  }

  stopReplay() {
    this.mode = "story";
    this.handler.position.set(9.9, 0, 18);
  }
}
