// A tram made from simple shapes, in metres. It is an invented design.
// setBuild(0..8) shows how far the tram has got: one whole number per station.

import * as THREE from "three";

export const TRAM_LENGTH = 18.4;
export const COLOURS = {
  metal: 0x9fa9b1,
  practice: 0xf4f5f3,
  amber: 0xffb000,
  ink: 0x1b2229,
  glass: 0x27343d,
  door: 0x14535c,
  practiceDoor: 0xc3cbd0,
};

const HALF_WIDTH = 1.3;
const DOOR = { width: 1.38, height: 2.03, y: 1.427 };
const DOOR_X = [-6.2, 0, 6.2];
const WINDOWS = [[-5.25, -3.45], [-2.6, -0.95], [0.95, 2.6], [3.45, 5.25]];

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const softBox = (w, h, d, x, y, z, r = 0.06) => new THREE.RoundedBoxGeometry(w, h, d, 2, r).translate(x, y, z);
const between = (x0, x1, h, d, y, z) => box(x1 - x0, h, d, (x0 + x1) / 2, y, z);

export function tint(geometry, colour) {
  const c = new THREE.Color(colour);
  const n = geometry.attributes.position.count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) data.set([c.r, c.g, c.b], i * 3);
  geometry.setAttribute("color", new THREE.BufferAttribute(data, 3));
  return geometry;
}

export function merge(parts) {
  return THREE.mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}

// Extrudes a side view (x, y points) across the width of the tram.
function acrossWidth(points, halfWidth, bevel = 0.05) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const depth = 2 * (halfWidth - bevel);
  return new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6,
  }).translate(0, 0, -depth / 2);
}

const mirrorX = (g) => {
  const m = g.clone().scale(-1, 1, 1);
  // flipping an axis turns the triangles inside out, so swap two corners of each
  const flat = m.index ? m.toNonIndexed() : m;
  for (const name of Object.keys(flat.attributes)) {
    const a = flat.attributes[name], s = a.itemSize, v = a.array;
    for (let t = 0; t < a.count; t += 3) {
      for (let k = 0; k < s; k++) {
        const i = (t + 1) * s + k, j = (t + 2) * s + k;
        [v[i], v[j]] = [v[j], v[i]];
      }
    }
  }
  return flat;
};

const bothEnds = (g) => [g.index ? g.toNonIndexed() : g, mirrorX(g)];
const bothSides = (make) => [make(1), make(-1)];

function roofPiece(x0, x1) {
  const w = HALF_WIDTH, r = 0.32, y0 = 2.62, y1 = 3.12;
  const s = new THREE.Shape();
  s.moveTo(-w, y0); s.lineTo(w, y0); s.lineTo(w, y1 - r);
  s.quadraticCurveTo(w, y1, w - r * 1.4, y1); s.lineTo(-w + r * 1.4, y1);
  s.quadraticCurveTo(-w, y1, -w, y1 - r); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: x1 - x0, bevelEnabled: false, curveSegments: 5 })
    .rotateY(Math.PI / 2).translate(x0, 0, 0);
}

let shared; // the shapes are built once and used by every tram
function shapes() {
  if (shared) return shared;

  const frame = merge([
    ...[[-8.7, -3.3], [-2.7, 2.7], [3.3, 8.7]].flatMap(([a, b]) => [
      ...bothSides((s) => between(a, b, 0.18, 0.16, 0.42, s * 1.05)),
      ...Array.from({ length: 6 }, (_, i) => box(0.14, 0.12, 2.1, a + 0.1 + (i * (b - a - 0.2)) / 5, 0.42, 0)),
      between(a, b, 0.05, 2.3, 0.53, 0),
    ]),
  ]);

  const trestles = merge([-7.4, -4.2, 0, 4.2, 7.4].flatMap((x) => [
    box(0.12, 0.34, 1.9, x, 0.17, 0), box(0.5, 0.05, 2.1, x, 0.32, 0),
  ]));

  const wallRuns = [[-7.3, -6.9], [-5.5, -3.2], [-2.8, -0.7], [0.7, 2.8], [3.2, 5.5], [6.9, 7.3]];
  const walls = merge(bothSides((s) => merge([
    ...wallRuns.map(([a, b]) => between(a, b, 0.92, 0.09, 0.79, s * HALF_WIDTH)),
    ...[[-7.3, -3.2], [-2.8, 2.8], [3.2, 7.3]].map(([a, b]) => between(a, b, 0.3, 0.09, 2.6, s * HALF_WIDTH)),
    ...[[-6.9, -5.5], [-0.7, 0.7], [5.5, 6.9]].map(([a, b]) => between(a, b, 0.09, 0.09, 0.36, s * HALF_WIDTH)),
    ...[-7.1, -5.38, -3.32, -2.7, -0.82, 0.82, 2.7, 3.32, 5.38, 7.1].map((x) => box(0.24, 1.3, 0.09, x, 1.85, s * HALF_WIDTH)),
  ])));

  const cabSide = [[-7.25, 0.34], [-8.95, 0.34], [-9.12, 0.62], [-9.14, 1.3], [-8.62, 2.72], [-8.3, 3.02], [-7.25, 3.06]];
  const cabs = merge(bothEnds(acrossWidth(cabSide, HALF_WIDTH, 0.06)));
  const roof = merge([roofPiece(-7.3, -3.2), roofPiece(-2.8, 2.8), roofPiece(3.2, 7.3)]);

  const screenSide = [[-9.19, 1.42], [-8.74, 2.68], [-8.5, 2.68], [-8.5, 1.42]];
  const screens = merge([
    ...bothEnds(acrossWidth(screenSide, HALF_WIDTH - 0.14, 0.03)),
    ...[-8.05, 8.05].flatMap((x) => bothSides((s) => box(0.85, 1.05, 0.05, x, 1.95, s * (HALF_WIDTH + 0.03)))),
  ]);

  const bellows = merge([-3, 3].flatMap((x) => Array.from({ length: 4 }, (_, i) =>
    softBox(0.09, 2.55, 2.42 - (i % 2) * 0.12, x - 0.17 + i * 0.113, 1.74, 0, 0.04))));

  const bogies = merge([-6.6, 0, 6.6].flatMap((x) => [
    ...bothSides((s) => softBox(2.3, 0.24, 0.16, x, 0.34, s * 0.98, 0.05)),
    softBox(0.5, 0.22, 1.8, x, 0.36, 0, 0.05),
  ]));
  const wheels = merge([-6.6, 0, 6.6].flatMap((x) => [-0.78, 0.78].flatMap((dx) =>
    bothSides((s) => new THREE.CylinderGeometry(0.31, 0.31, 0.14, 20).rotateX(Math.PI / 2).translate(x + dx, 0.31, s * 0.74)))));

  const cable = (y, z, colour) => tint(box(16.2, 0.07, 0.07, 0, y, z), colour).toNonIndexed();
  const cables = merge([
    cable(2.54, 1.14, 0xff7a1a), cable(2.44, 1.16, 0x2f7fd0), cable(2.54, -1.14, 0xff7a1a), cable(2.44, -1.16, 0x2f7fd0),
    ...[-6.8, -4.4, -1.8, 1.8, 4.4, 6.8].map((x) => tint(box(0.06, 1.9, 0.06, x, 1.5, 1.12), 0x2f7fd0).toNonIndexed()),
  ]);

  const roofGear = merge([
    softBox(2.2, 0.36, 1.7, -5.4, 3.3, 0), softBox(1.5, 0.3, 1.5, -1.6, 3.27, 0),
    softBox(1.5, 0.3, 1.5, 1.6, 3.27, 0), softBox(2.2, 0.36, 1.7, 5.6, 3.3, 0),
  ]);
  const arm = (len, angle, x, y) => box(len, 0.05, 0.07, len / 2, 0, 0).rotateZ(angle).translate(x, y, 0);
  const pantograph = merge([
    box(0.9, 0.08, 0.9, 0, 0, 0), arm(1.0, 2.45, 0.35, 0.05), arm(1.15, 0.62, -0.42, 0.69),
    box(0.08, 0.05, 1.5, 0.52, 1.38, 0), box(0.3, 0.05, 1.3, 0.52, 1.4, 0),
  ]);

  const glass = merge(bothSides((s) => merge(WINDOWS.map(([a, b]) => between(a, b, 1.2, 0.04, 1.85, s * (HALF_WIDTH + 0.02))))));

  const leaf = (dx) => {
    const w = DOOR.width / 2 - 0.02, h = DOOR.height, t = 0.09;
    return [
      box(w, 0.62, t, dx, -h / 2 + 0.31, 0), box(w, 0.2, t, dx, h / 2 - 0.1, 0),
      box(0.1, h, t, dx - w / 2 + 0.05, 0, 0), box(0.1, h, t, dx + w / 2 - 0.05, 0, 0),
    ];
  };
  const door = merge([...leaf(-DOOR.width / 4), ...leaf(DOOR.width / 4)]);
  const doorGlass = merge([-1, 1].map((s) => box(DOOR.width / 2 - 0.16, 1.32, 0.05, (s * DOOR.width) / 4, 0.19, 0)));

  const seat = (x, z, face) => [
    softBox(0.5, 0.12, 0.5, x, 0.98, z, 0.05), softBox(0.1, 0.62, 0.5, x + face * 0.24, 1.3, z, 0.04), box(0.1, 0.4, 0.3, x, 0.74, z),
  ];
  const seats = merge([-5.0, -4.0, -2.2, -1.3, 1.3, 2.2, 4.0, 5.0].flatMap((x, i) =>
    [0.85, -0.85].flatMap((z) => seat(x, z, i % 2 ? 1 : -1))));
  const poles = merge([-5.3, -3.6, -0.75, 0.75, 3.6, 5.3].flatMap((x) =>
    bothSides((s) => new THREE.CylinderGeometry(0.03, 0.03, 2, 6).translate(x, 1.55, s * 0.45))));

  const lamps = merge(bothEnds(merge(bothSides((s) =>
    new THREE.CylinderGeometry(0.12, 0.12, 0.05, 16).rotateZ(Math.PI / 2).translate(-9.21, 0.92, s * 0.92)))));
  const ceiling = box(15.6, 0.04, 0.5, 0, 2.58, 0);

  shared = {
    frame, trestles, walls, cabs, roof, screens, bellows, bogies, wheels, cables, roofGear, pantograph,
    glass, door, doorGlass, seats, poles, lamps, ceiling,
  };
  return shared;
}

// Body paint that sweeps along the tram. Ahead of the sweep the body is bare metal.
function bodyMaterial(colour, sweep) {
  const material = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5, metalness: 0.05 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSweep = sweep;
    shader.uniforms.uMetal = { value: new THREE.Color(COLOURS.metal) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vAlong;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlong = position.x;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vAlong;\nuniform float uSweep;\nuniform vec3 uMetal;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(uMetal, diffuseColor.rgb, smoothstep(vAlong - 0.35, vAlong + 0.35, uSweep));");
  };
  material.customProgramCacheKey = () => "tram-body";
  return material;
}

const plain = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.05, ...extra });
const common = {
  frame: plain(0x6f7a83), trestles: plain(0xd6a62a), dark: plain(0x30383f), wheels: plain(0x8d979e, { metalness: 0.35, roughness: 0.4 }),
  cables: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
  gear: plain(0xdfe4e6), panto: plain(0x4a545c),
  glass: plain(COLOURS.glass, { transparent: true, opacity: 0.55, roughness: 0.15 }),
  screen: plain(COLOURS.ink, { roughness: 0.18 }),
  poles: plain(0xffc53d),
};

function numberPlate(text, background, ink) {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 96;
  const g = canvas.getContext("2d");
  if (background) { g.fillStyle = background; g.fillRect(0, 0, 256, 96); }
  g.fillStyle = ink;
  g.font = "700 88px 'Barlow Condensed', 'Arial Narrow', sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, 128, 53);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const outCubic = (t) => 1 - (1 - t) ** 3;

export class Tram {
  constructor({ hero = false } = {}) {
    const g = shapes();
    this.hero = hero;
    this.group = new THREE.Group();
    this.sweep = { value: -12 };
    this.body = bodyMaterial(hero ? COLOURS.amber : COLOURS.practice, this.sweep);
    this.doorPaint = plain(hero ? COLOURS.door : COLOURS.practiceDoor, { roughness: 0.45 });
    this.lampGlow = new THREE.MeshBasicMaterial({ color: 0x4b545b });
    this.ceilingGlow = new THREE.MeshBasicMaterial({ color: 0xb8c0c4 });
    this.parts = [];

    const add = (geometry, material, from, to, offset, parent = this.group) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = material !== common.glass;
      mesh.receiveShadow = true;
      parent.add(mesh);
      this.parts.push({ mesh, from, to, offset, home: mesh.position.clone() });
      return mesh;
    };

    add(g.frame, common.frame, 0.1, 0.55, [0, 0, 5]);
    this.trestles = add(g.trestles, common.trestles, 0.02, 0.1, [0, 0, 0]);
    add(g.walls, this.body, 1.1, 1.5, [0, 3.4, 0]);
    add(g.cabs, this.body, 1.4, 1.72, [0, 3.4, 0]);
    add(g.roof, this.body, 1.6, 1.92, [0, 3.4, 0]);
    add(g.bellows, common.dark, 1.75, 1.95, [0, 2.4, 0]);
    add(g.bogies, common.dark, 3.1, 3.55, [-4, 0, 0]);
    add(g.wheels, common.wheels, 3.1, 3.55, [-4, 0, 0]);
    add(g.cables, common.cables, 4.05, 4.45, [-9, 0, 0]);
    add(g.roofGear, common.gear, 4.4, 4.8, [0, 3.2, 0]);
    this.pantograph = add(g.pantograph, common.panto, 4.7, 4.95, [0, 3, 0]);
    this.pantograph.position.set(3.6, 3.16, 0);
    this.parts.at(-1).home.set(3.6, 3.16, 0);
    add(g.screens, common.screen, 5.05, 5.3, [0, 1.6, 0]);
    add(g.glass, common.glass, 5.1, 5.4, [0, 1.6, 0]);
    add(g.seats, plain(hero ? COLOURS.door : 0x9aa5ac), 6.1, 6.55, [0, -0.6, 0]);
    add(g.poles, common.poles, 6.4, 6.7, [0, 1, 0]);
    add(g.ceiling, this.ceilingGlow, 6.6, 6.8, [0, 0, 0]).castShadow = false;
    add(g.lamps, this.lampGlow, 5.6, 5.8, [0, 0, 0]).castShadow = false;

    // Six doors. On Tram 101 the middle door that faces the visitor belongs to the story.
    for (const x of DOOR_X) for (const side of [1, -1]) {
      const own = hero && x === 0 && side === 1;
      const door = makeDoor(this.doorPaint);
      door.position.set(x, DOOR.y, side * HALF_WIDTH);
      if (own) { this.storyDoorSlot = door.position.clone(); continue; }
      this.group.add(door);
      this.parts.push({ mesh: door, from: 5.45, to: 5.8, offset: [0, 0, side * 2.6], home: door.position.clone() });
    }

    if (hero) {
      const plate = new THREE.MeshStandardMaterial({ map: numberPlate("101", null, "#1b2229"), transparent: true, roughness: 0.5 });
      for (const [x, side] of [[-4.35, 1], [4.35, 1], [-4.35, -1], [4.35, -1]]) {
        const mesh = add(new THREE.PlaneGeometry(1.75, 0.66), plate, 2.93, 2.99, [0, 0, 0]);
        mesh.position.set(x, 0.8, side * (HALF_WIDTH + 0.052));
        if (side < 0) mesh.rotation.y = Math.PI;
        mesh.castShadow = false;
        this.parts.at(-1).home.copy(mesh.position);
      }
      const sign = new THREE.MeshBasicMaterial({ map: numberPlate("101", "#120f0a", "#ffb000") });
      this.signs = [-1, 1].map((end) => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.42), sign);
        mesh.position.set(end * 8.71, 2.82, 0);
        mesh.rotation.set(0, end * Math.PI / 2, 0);
        mesh.rotateX(-0.42);
        this.group.add(mesh);
        return mesh;
      });
    }
    this.setBuild(0);
  }

  setBuild(b) {
    this.build = b;
    for (const { mesh, from, to, offset, home } of this.parts) {
      const t = clamp01((b - from) / (to - from));
      mesh.visible = b > from;
      if (!mesh.visible) continue;
      const left = 1 - outCubic(t);
      mesh.position.set(home.x + offset[0] * left, home.y + offset[1] * left, home.z + offset[2] * left);
    }
    this.trestles.visible = b > 0.02 && b < 3.55;
    this.sweep.value = -10.5 + 21 * clamp01((b - 2.12) / 0.78);
    const lit = clamp01((b - 7.15) / 0.2);
    this.lampGlow.color.setHex(0x4b545b).lerp(new THREE.Color(0xfff3cf), lit);
    this.ceilingGlow.color.setHex(0xb8c0c4).lerp(new THREE.Color(0xfff6dc), lit);
    this.signs?.forEach((sign) => { sign.visible = b > 7.3; });
  }
}

export function makeDoor(paint = plain(COLOURS.door, { roughness: 0.45 })) {
  const g = shapes();
  const door = new THREE.Group();
  const panel = new THREE.Mesh(g.door, paint);
  panel.castShadow = panel.receiveShadow = true;
  door.add(panel, new THREE.Mesh(g.doorGlass, common.glass));
  return door;
}
