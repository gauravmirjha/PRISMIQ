import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/* A ball run fixed to a painted wall. One press of the button sends a ball through every part of a product. */
export const WALL = { mint: "#B7D8C6", sun: "#F0C445", green: "#124A3A", cream: "#EDEBDD" };
const RED = "#DE2F16", INK = "#10231D";
const V = (x, y, z = 1) => new THREE.Vector3(x, y, z);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const part = (p, a, b) => clamp((p - a) / (b - a));
const ease = (x) => x * x * (3 - 2 * x);

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); } else t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createScene(canvas, { capture = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: capture });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.94;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(WALL.mint);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.4;

  /* ---------- Materials: painted plaster, enamel, steel, brass, glass ---------- */
  const plaster = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = "#808080"; g.fillRect(0, 0, w, h);
    let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 5200; i++) {
      const v = 128 + (rnd() - 0.5) * 70, r = 1 + rnd() * 13;
      g.fillStyle = `rgba(${v},${v},${v},.13)`; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, r, r * (0.3 + rnd()), rnd() * 3, 0, 7); g.fill();
    }
  }, [1, 1]);
  const enamel = (color, roughness = 0.3) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
  const white = enamel("#F6F6F0"), ink = enamel(INK, 0.4), green = enamel("#1B6A52", 0.34), sun = enamel(WALL.sun), mint = enamel("#A5CDB9");
  const steel = new THREE.MeshStandardMaterial({ color: "#C9CFCE", metalness: 1, roughness: 0.22, envMapIntensity: 2.4 });
  const brass = new THREE.MeshStandardMaterial({ color: "#E9B654", metalness: 1, roughness: 0.24, envMapIntensity: 2.8 });
  const red = new THREE.MeshPhysicalMaterial({ color: RED, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12 });
  const glass = new THREE.MeshStandardMaterial({ color: "#DDF1EA", transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.2, depthWrite: false });
  const lampMat = new THREE.MeshStandardMaterial({ color: "#5E6B60", emissive: "#FFE9A8", emissiveIntensity: 0, roughness: 0.3 });

  const add = (geometry, material, x = 0, y = 0, z = 0, parent = scene) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = material !== glass; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const box = (w, h, d, r = 0.12) => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
  const disc = (r, d, n = 48) => new THREE.CylinderGeometry(r, r, d, n).rotateX(Math.PI / 2);
  const lathe = (pts, n = 72) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n).rotateX(Math.PI / 2);
  const screw = (x, y, z, parent) => {
    add(disc(0.12, 0.09, 24), steel, x, y, z, parent);
    const slot = add(new THREE.BoxGeometry(0.17, 0.028, 0.02), ink, x, y, z + 0.046, parent);
    slot.rotation.z = (x * 7 + y * 3) % 3; slot.castShadow = false;
  };

  /* ---------- The wall: six painted fields ---------- */
  const paint = (color, x0, x1, y0, y1) => {
    const map = plaster.clone(); map.repeat.set((x1 - x0) / 5, (y1 - y0) / 5); map.needsUpdate = true;
    add(new THREE.PlaneGeometry(x1 - x0, y1 - y0), new THREE.MeshStandardMaterial({ color, roughness: 0.94, bumpMap: map, bumpScale: 5 }), (x0 + x1) / 2, (y0 + y1) / 2, 0).castShadow = false;
  };
  const MID = 3.55;
  paint(WALL.mint, -70, MID, -3.75, 60); paint(WALL.sun, -70, MID, -11.25, -3.75); paint(WALL.green, -70, MID, -70, -11.25);
  paint(WALL.sun, MID, 80, -3.75, 60); paint(WALL.mint, MID, 80, -11.25, -3.75); paint(WALL.cream, MID, 80, -70, -11.25);

  /* ---------- Rails ---------- */
  const BALL = 0.27;
  function rail(points, posts = [], tension = 0.5) {
    const curve = points instanceof THREE.Curve ? points : new THREE.CatmullRomCurve3(points, false, "catmullrom", tension);
    const n = Math.max(40, Math.round(curve.getLength() * 9)), a = [], b = [], up = V(0, 1, 0);
    for (let i = 0; i <= n; i++) {
      const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n), s = new THREE.Vector3().crossVectors(t, up).normalize();
      const down = new THREE.Vector3().crossVectors(s, t).normalize(); if (down.y > 0) down.negate();
      a.push(p.clone().addScaledVector(s, 0.17).addScaledVector(down, 0.235)); b.push(p.clone().addScaledVector(s, -0.17).addScaledVector(down, 0.235));
    }
    for (const line of [a, b]) add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), n, 0.042, 8), steel);
    for (const u of posts) {
      const i = Math.round(u * n), p = a[i].z < b[i].z ? a[i] : b[i], q = a[i].z < b[i].z ? b[i] : a[i];
      const len = q.z; const rod = add(new THREE.CylinderGeometry(0.036, 0.036, len, 10).rotateX(Math.PI / 2), steel, q.x, q.y - 0.055, len / 2); rod.castShadow = true;
      add(disc(0.15, 0.07, 24), steel, p.x, p.y - 0.055, 0.035);
    }
    return curve;
  }
  class Helix extends THREE.Curve {
    constructor(x, z, y0, y1, r, turns, from) { super(); Object.assign(this, { x, z, y0, y1, r, turns, from }); }
    getPoint(t, o = new THREE.Vector3()) { const a = this.from - t * this.turns * Math.PI * 2; return o.set(this.x + Math.cos(a) * this.r, this.y0 + (this.y1 - this.y0) * t, this.z + Math.sin(a) * this.r); }
  }

  /* ---------- 1. The button ---------- */
  const A = new THREE.Group(); scene.add(A);
  add(box(4.7, 4.5, 1, 0.42), white, 0, 0, 0.5, A);
  for (const [x, y] of [[-2, 1.9], [2, 1.9], [-2, -1.9], [2, -1.9]]) screw(x, y, 1.02, A);
  add(lathe([[1.66, 0], [2.02, 0], [2.06, 0.1], [2.02, 0.3], [1.9, 0.42], [1.76, 0.42], [1.7, 0.34], [1.7, 0]]), steel, 0, 0, 0.98, A);
  add(disc(1.72, 0.04, 64), ink, 0, 0, 1.03, A);
  const cap = add(lathe([[0, 1.02], [0.45, 1.0], [0.85, 0.94], [1.2, 0.83], [1.44, 0.68], [1.58, 0.48], [1.62, 0.25], [1.62, -0.5], [0, -0.5]].reverse(), 96), red, 0, 0, 1.2, A);
  add(lathe([[0, 0.16], [0.1, 0.15], [0.17, 0.1], [0.2, 0]].reverse(), 32), lampMat, 1.72, 1.42, 1.0, A);
  add(new THREE.TorusGeometry(0.22, 0.05, 12, 40), steel, 1.72, 1.42, 1.02, A);
  add(box(0.95, 0.34, 0.8, 0.1), steel, 0.95, -2.3, 0.95, A);

  /* ---------- 2. The screen: outlines that become finished parts ---------- */
  const B = new THREE.Group(); B.position.set(-0.25, -7.5, 0); scene.add(B);
  add(box(3.7, 5.5, 0.62, 0.42), ink, 0, 0, 0.5, B); add(box(3.32, 5.12, 0.1, 0.28), white, 0, 0, 0.82, B);
  for (const [x, y] of [[-1.2, 2.1], [1.2, 2.1], [-1.2, -2.1], [1.2, -2.1]]) add(disc(0.09, 0.4, 16), steel, x, y, 0.2, B);
  const parts = [[0, 2.08, 2.8, 0.34, ink], [0, 0.95, 2.8, 1.55, green], [-0.35, -0.2, 2.1, 0.22, mint], [-0.68, -0.58, 1.44, 0.22, mint], [-0.72, -1.17, 1.36, 0.52, sun], [0.72, -1.17, 1.36, 0.52, sun], [0, -1.98, 2.8, 0.66, red]]
    .map(([x, y, w, h, m]) => {
      const line = [[0, h / 2, w, 0.03], [0, -h / 2, w, 0.03], [-w / 2, 0, 0.03, h], [w / 2, 0, 0.03, h]].map(([dx, dy, lw, lh]) => { const l = add(new THREE.BoxGeometry(lw, lh, 0.02), ink, x + dx, y + dy, 0.88, B); l.castShadow = false; return l; });
      return { solid: add(box(w, h, 0.3, 0.09), m, x, y, 0.9, B), line };
    });
  // A sun and hills, so the picture on the screen is a picture.
  const pic = new THREE.Group(); B.add(pic); pic.position.set(0, 0.95, 1.17);
  add(disc(0.27, 0.06, 32), sun, 0.75, 0.3, 0, pic);
  const hills = new THREE.Shape(); hills.moveTo(-1.32, -0.7); hills.lineTo(-1.32, -0.2); hills.quadraticCurveTo(-0.7, 0.55, -0.05, -0.15); hills.quadraticCurveTo(0.45, 0.2, 1.32, -0.3); hills.lineTo(1.32, -0.7);
  add(new THREE.ExtrudeGeometry(hills, { depth: 0.05, bevelEnabled: false }), mint, 0, 0, -0.02, pic);

  const r1 = rail([V(0.95, -2.35), V(-0.3, -2.95), V(-1.9, -3.3), V(-2.6, -3.62, 1.1), V(-1.9, -3.95, 1.2), V(0.2, -4.2, 1.1), V(1.6, -4.42, 0.95), V(2.28, -4.62, 0.62)], [0.16, 0.62, 0.93]);
  const helix = new Helix(2.3, 1.12, -4.62, -9.9, 0.5, 5, -Math.PI / 2);
  rail(helix, [0.02, 0.4, 0.8]);
  add(new THREE.CylinderGeometry(0.06, 0.06, 6.4, 16), steel, 2.3, -7.3, 1.12);
  const r2 = rail([V(2.3, -9.9, 0.62), V(1.6, -10.3, 0.95), V(-0.2, -10.75, 1.1), V(-1.9, -11.25, 1.1), V(-2.75, -11.85, 1.1), V(-2.3, -12.6, 1.1), V(-1.5, -13.0, 1.1)], [0.25, 0.62]);

  /* ---------- 3. The rules: a wheel that lets one through at a time ---------- */
  const C = V(0, -15, 1.1), WR = 1.62;
  const wheel = new THREE.Group(); wheel.position.copy(C); scene.add(wheel);
  const cog = new THREE.Shape(); const N = 8;
  for (let i = 0; i <= N * 24; i++) {
    const a = (i / (N * 24)) * Math.PI * 2, d = Math.abs(((a / (Math.PI * 2 / N)) % 1) - 0.5) * (Math.PI * 2 / N) * 1.72; // distance to the nearest pocket
    const r = d < 0.36 ? 1.72 - Math.sqrt(0.36 * 0.36 - d * d) * 0.95 : 1.72; cog[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
  }
  for (let i = 0; i < 4; i++) { const h = new THREE.Path(), a = i * Math.PI / 2 + 0.4; h.absarc(Math.cos(a) * 0.82, Math.sin(a) * 0.82, 0.3, 0, Math.PI * 2, true); cog.holes.push(h); }
  add(new THREE.ExtrudeGeometry(cog, { depth: 0.34, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3, curveSegments: 24 }), sun, 0, 0, -0.2, wheel);
  add(disc(0.34, 0.6), steel, 0, 0, 0, wheel); screw(0, 0, 0.32, wheel);
  add(new THREE.CylinderGeometry(0.13, 0.13, 1.1, 20).rotateX(Math.PI / 2), steel, 0, -15, 0.5);
  // The ones that were not allowed in.
  add(box(2.5, 0.12, 0.85, 0.05), white, -2.55, -17.35, 0.85); add(box(0.12, 0.55, 0.85, 0.05), white, -3.8, -17.12, 0.85); add(box(0.12, 0.55, 0.85, 0.05), white, -1.3, -17.12, 0.85); add(box(2.5, 0.55, 0.1, 0.04), white, -2.55, -17.12, 0.42);
  for (const [x, y] of [[-3.45, -17.02], [-2.9, -17.02], [-2.35, -17.02], [-1.75, -17.02], [-3.17, -16.55]]) add(new THREE.SphereGeometry(BALL, 32, 20), steel, x, y, 0.88);
  rail([V(-1.35, -16.15, 1.1), V(-1.8, -16.42, 1.05), V(-2.3, -16.62, 0.95)], [0.4]);

  const r3 = rail([V(1.42, -15.95, 1.1), V(2.6, -16.2, 1.25), V(4.6, -16.3, 1.75), V(6.4, -16.42, 2.35), V(7.5, -16.5, 2.45)], [0.22, 0.52]);

  /* ---------- 4. The records: a cabinet of drawers ---------- */
  const D = new THREE.Group(); D.position.set(9.2, -15.6, 0); scene.add(D);
  add(box(5, 5, 1.5, 0.2), green, 0, 0, 0.75, D);
  const words = ["People", "Orders", "Dates", "Prices", "Notes", "Files", "Teams", "Rooms", "Stock", "Visits", "Plans", "Places"];
  const drawers = [];
  for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) {
    const d = new THREE.Group(); d.position.set(-1.74 + c * 1.16, 1.95 - r * 0.78, 1.5); D.add(d);
    add(box(1.06, 0.68, 0.12, 0.05), white, 0, 0, 0.05, d);
    add(new THREE.BoxGeometry(0.94, 0.05, 1.1), white, 0, -0.27, -0.5, d); for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.04, 0.42, 1.1), white, s * 0.45, -0.08, -0.5, d);
    add(new THREE.SphereGeometry(0.085, 20, 14), brass, 0, -0.17, 0.17, d);
    const label = add(new THREE.PlaneGeometry(0.6, 0.2), new THREE.MeshStandardMaterial({ roughness: 0.8, map: canvasTexture(192, 64, (g, w, h) => { g.fillStyle = "#EDEBDD"; g.fillRect(0, 0, w, h); g.fillStyle = INK; g.font = "600 40px Big, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(words[(r * 4 + c * 5) % words.length], w / 2, h / 2 + 2); }) }), 0, 0.12, 0.115, d);
    label.castShadow = false; drawers.push(d);
  }
  const inDrawer = drawers[4 * 4 + 1], outDrawer = drawers[5 * 4 + 0];
  for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.82, 0.36, 0.02), i % 3 ? white : mint, 0, -0.06, -0.95 + i * 0.07, inDrawer);

  const r4 = rail([V(7.35, -18.0, 2.5), V(6.3, -18.2, 2.1), V(5.2, -18.36, 1.4), V(4.55, -18.45, 0.85)], [0.45]);

  /* ---------- Two glass lifts ---------- */
  const tube = (x, y0, y1) => {
    add(new THREE.CylinderGeometry(0.36, 0.36, y1 - y0, 40, 1, true), glass, x, (y0 + y1) / 2, 0.85).renderOrder = 2;
    for (let y = y0; y <= y1 + 0.01; y += (y1 - y0) / Math.round((y1 - y0) / 2.6)) { add(new THREE.TorusGeometry(0.38, 0.055, 10, 40).rotateX(Math.PI / 2), steel, x, y, 0.85); add(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 10).rotateX(Math.PI / 2), steel, x, y, 0.25); }
  };
  tube(4.45, -18.75, -4.9); tube(5.45, -10.6, 2.6);

  /* ---------- 5. The till ---------- */
  const r5 = rail([V(4.5, -4.85, 0.85), V(5.4, -5.05, 1.15), V(6.9, -5.3, 1.2), V(8.35, -5.55, 1.1)], [0.55]);
  const E = new THREE.Group(); E.position.set(9.2, -7.95, 0); scene.add(E);
  add(box(4.5, 3.1, 1.7, 0.5), white, 0, 0, 0.85, E); add(box(4.9, 0.5, 2.1, 0.16), green, 0, -1.72, 1.05, E);
  add(box(3.5, 1.35, 0.12, 0.16), ink, 0, 0.45, 1.7, E);
  add(lathe([[0.3, -0.35], [0.34, 0], [0.62, 0.42], [0.66, 0.42], [0.42, -0.02], [0.38, -0.35]]).rotateX(-Math.PI / 2), brass, -0.85, 1.75, 1.1, E);
  const letters = canvasTexture(256, 2048, (g, w, h) => {
    g.fillStyle = "#F6F6F0"; g.fillRect(0, 0, w, h); g.fillStyle = INK; g.font = "700 190px Big, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    ["P", "4", "A", "7", "I", "2", "D", "9"].forEach((l, i) => { g.fillText(l, w / 2, h - (i + 0.5) * (h / 8)); g.fillRect(0, i * (h / 8), w, 3); });
  });
  const drums = [0, 1, 2, 3].map((i) => {
    const m = letters.clone(); m.center.set(0.5, 0.5); m.rotation = -Math.PI / 2; m.needsUpdate = true;
    const d = add(new THREE.CylinderGeometry(0.66, 0.66, 0.74, 64, 1, false), [new THREE.MeshStandardMaterial({ map: m, roughness: 0.5 }), steel, steel], -1.23 + i * 0.82, 0.45, 1.36, E);
    d.rotation.z = Math.PI / 2; const h = new THREE.Group(); h.position.copy(d.position); d.position.set(0, 0, 0); E.add(h); h.add(d); return h;
  });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 5; j++) { const k = add(disc(0.17, 0.2, 28), (i + j) % 4 ? mint : sun, -1.3 + j * 0.65, -0.55 - i * 0.4, 1.74, E); k.scale.setScalar(0.95); }
  const r6 = rail([V(6.95, -9.75, 1.75), V(6.4, -10.0, 1.5), V(5.55, -10.3, 0.9)], [0.6]);

  /* ---------- 6. The answer: a bell ---------- */
  const r7 = rail([V(5.5, 2.68, 0.85), V(6.3, 2.5, 1.2), V(7.3, 2.1, 1.35), V(8.0, 1.62, 1.35)], [0.5]);
  const F = new THREE.Group(); F.position.set(9.5, 2.1, 1.35); scene.add(F);
  add(new THREE.CylinderGeometry(0.07, 0.07, 1.6, 16).rotateX(Math.PI / 2), steel, 9.5, 2.25, 0.75); add(disc(0.3, 0.1), steel, 9.5, 2.25, 0.05);
  add(lathe([[0, 0], [0.32, -0.03], [0.6, -0.16], [0.78, -0.42], [0.88, -0.9], [1.0, -1.5], [1.22, -2.0], [1.5, -2.3], [1.54, -2.4], [1.46, -2.42], [1.12, -2.02], [0.9, -1.5], [0.76, -0.9], [0.6, -0.4], [0, -0.2]]).rotateX(-Math.PI / 2), brass, 0, 0, 0, F).material.side = THREE.DoubleSide;
  add(new THREE.TorusGeometry(0.2, 0.06, 12, 32), brass, 0, 0.16, 0, F);
  const clapper = add(new THREE.SphereGeometry(0.27, 28, 20), steel, 0, -2.35, 0, F);
  add(box(2.9, 0.14, 1.1, 0.06), green, 8.9, -2.35, 0.95); add(box(0.14, 0.55, 1.1, 0.06), green, 7.5, -2.12, 0.95); add(box(0.14, 0.55, 1.1, 0.06), green, 10.3, -2.12, 0.95);

  const ball = add(new THREE.SphereGeometry(BALL, 48, 32), red);

  /* ---------- Light ---------- */
  // One warm lamp that travels with the ball, so the wall falls away into shade around it.
  const key = new THREE.SpotLight("#FFF1D8", 3.5, 0, 0.5, 1, 0);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03; key.shadow.radius = 6;
  scene.add(key, key.target);

  /* ---------- The ball's journey, by scroll ---------- */
  const along = (curve, a, b, power = 1) => (p) => curve.getPointAt(Math.pow(part(p, a, b), power));
  const between = (p0, p1, a, b, hop = 0) => (p) => { const u = part(p, a, b); return p0.clone().lerp(p1, u).add(V(0, Math.sin(u * Math.PI) * hop, 0)); };
  const wheelAngle = (p) => { const u = ease(part(p, 0.335, 0.42)); return THREE.MathUtils.lerp(2.32, -0.62, u); };
  const legs = [
    [0.045, along(r1, 0.045, 0.15, 1.15)], [0.15, along(helix, 0.15, 0.27)], [0.27, along(r2, 0.27, 0.33)],
    [0.33, between(r2.getPointAt(1), V(-1.1, -13.8, 1.1), 0.33, 0.335)],
    [0.335, (p) => { const a = wheelAngle(p); return V(Math.cos(a) * WR, -15 + Math.sin(a) * WR, 1.1); }],
    [0.42, along(r3, 0.42, 0.505)], [0.505, between(r3.getPointAt(1), V(8.62, -16.95, 2.15), 0.505, 0.52, 0.12)], [0.52, () => V(8.62, -16.95, 2.15)],
    [0.575, () => V(7.46, -17.72, 2.3)], [0.6, along(r4, 0.6, 0.625)], [0.625, between(V(4.45, -18.5, 0.85), V(4.45, -4.9, 0.85), 0.625, 0.68)],
    [0.68, along(r5, 0.68, 0.71)], [0.71, between(r5.getPointAt(1), V(8.35, -7.4, 1.0), 0.71, 0.722)], [0.722, () => V(8.35, -9, 0.9)],
    [0.765, along(r6, 0.765, 0.785)], [0.785, between(V(5.45, -10.35, 0.85), V(5.45, 2.6, 0.85), 0.785, 0.83)], [0.83, along(r7, 0.83, 0.852, 1.4)],
    [0.852, between(r7.getPointAt(1), V(8.45, 1.0, 1.7), 0.852, 0.856)], [0.856, (p) => { const u = part(p, 0.856, 0.872); return V(8.45 - u * 0.3, 1.0 - 3.02 * u * u, 1.7 - 0.7 * u); }], [0.872, () => V(8.15, -2.02, 1.0)],
  ];

  /* ---------- The camera: [scroll, x, y, height seen, turn, tilt, side] ---------- */
  const wide = [
    [0, 0.05, 0.05, 5.35, -0.56, 0.26, 0.2], [0.05, 0.05, 0.05, 5.35, -0.5, 0.22, 0.2],
    [0.16, 0.25, -7.2, 7.1, -0.3, 0.1, 0.19], [0.27, 0.25, -7.7, 7.1, -0.2, 0.06, 0.19],
    [0.345, -0.4, -15.1, 6.7, -0.3, 0.12, 0.2], [0.42, -0.2, -15.2, 6.7, -0.18, 0.1, 0.2],
    [0.5, 8.6, -15.8, 7.7, 0.36, 0.14, -0.225], [0.59, 8.5, -16, 7.7, 0.26, 0.12, -0.225],
    [0.69, 8.6, -7.7, 7.2, 0.34, 0.1, -0.215], [0.765, 8.7, -7.8, 7.0, 0.24, 0.1, -0.215],
    [0.85, 8.5, 0.35, 7.1, 0.34, 0.02, -0.19], [0.885, 8.6, 0.1, 7.1, 0.28, 0.02, -0.19],
    [0.965, 4.7, -7.7, 24.2, -0.2, 0.05, 0.19], [1, 4.7, -7.7, 23.8, -0.12, 0.03, 0.19],
  ];
  const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 200);
  let W = 1, H = 1, scale = 1, tall = false;
  const shot = (p) => {
    let i = 0; while (i < wide.length - 2 && p > wide[i + 1][0]) i++;
    const a = wide[i], b = wide[i + 1], u = ease(part(p, a[0], b[0]));
    return a.map((x, k) => THREE.MathUtils.lerp(x, b[k], u));
  };
  const centre = new THREE.Vector3();
  function pose(p, press, time) {
    // Pressing
    cap.position.z = 1.2 - 0.42 * press;
    lampMat.emissiveIntensity = 3.2 * part(p, 0.86, 0.875);
    // The screen is finished piece by piece as the ball winds down beside it.
    parts.forEach((q, i) => { const u = ease(part(p, 0.15 + i * 0.013, 0.178 + i * 0.013)); q.solid.scale.set(1, 1, Math.max(0.001, u)); q.solid.visible = u > 0.01; q.solid.position.z = 0.88 + 0.12 * u; for (const l of q.line) l.visible = u < 0.99; });
    const pu = ease(part(p, 0.19, 0.215)); pic.visible = pu > 0.01; pic.scale.set(1, Math.max(0.01, pu), 1); pic.position.y = 0.95 - 0.75 * (1 - pu);
    wheel.rotation.z = wheelAngle(p) - 2.32 + (2.32 - Math.PI / N) ;
    inDrawer.position.z = 1.5 + 1.0 * ease(part(p, 0.47, 0.5)) * (1 - ease(part(p, 0.53, 0.555)));
    outDrawer.position.z = 1.5 + 1.0 * ease(part(p, 0.56, 0.585)) * (1 - ease(part(p, 0.61, 0.635)));
    drums.forEach((d, i) => { const u = 1 - Math.pow(1 - part(p, 0.715 + i * 0.006, 0.742 + i * 0.007), 3); d.rotation.x = DRUM[i] + (1 - u) * (5 + i * 2.2); });
    const ring = part(p, 0.856, 0.93); F.rotation.z = ring > 0 ? Math.sin(ring * 34) * 0.17 * Math.pow(1 - ring, 1.6) : 0; clapper.position.x = F.rotation.z * -2;
    // The ball
    let leg = null; for (const l of legs) if (p >= l[0]) leg = l;
    ball.visible = Boolean(leg) && !(p > 0.555 && p < 0.575) && !(p > 0.722 && p < 0.765);
    if (leg) { ball.position.copy(leg[1](p)); if (p > 0.52 && p < 0.56) ball.position.z = inDrawer.position.z - 0.42; if (p >= 0.575 && p < 0.6) ball.position.z = outDrawer.position.z - 0.3; }
    // The camera
    let [, x, y, h, turn, tilt, side] = shot(p);
    if (tall) { const c = part(p, 0.44, 0.5) * (1 - part(p, 0.61, 0.69)); x += c * 1.0; }
    const over = part(p, 0.885, 0.965), aspect = W / H;
    const seen = tall ? Math.max(11.4, THREE.MathUtils.lerp(p < 0.05 ? 5.9 : THREE.MathUtils.lerp(5.9, 6.3, part(p, 0.05, 0.16)), 17.5, ease(over)) / aspect) : Math.max(h, THREE.MathUtils.lerp(10.6, 34, ease(over)) / aspect);
    const dist = seen / (2 * Math.tan(THREE.MathUtils.degToRad(13)));
    const k = tall ? 0.7 : 1;
    centre.set(x, y, 0.9);
    camera.position.set(x + Math.sin(turn * k) * Math.cos(tilt) * dist, y + Math.sin(tilt) * dist, 0.9 + Math.cos(turn * k) * Math.cos(tilt) * dist);
    camera.lookAt(centre);
    if (api.centred) camera.clearViewOffset(); else if (tall) camera.setViewOffset(W, H, 0, H * 0.235, W, H); else camera.setViewOffset(W, H, -side * W, 0, W, H);
    const r = seen * (tall ? 0.62 : 0.95) + 1;
    key.target.position.copy(centre); key.position.set(x - r * 0.95, y + r * 1.5, r * 1.75 + 3);
    key.angle = Math.atan((r * (tall ? 1.25 : 1.12)) / key.position.distanceTo(centre)); key.shadow.camera.near = 1; key.shadow.camera.far = r * 6 + 14; key.shadow.camera.updateProjectionMatrix();
  }
  const DRUM = [0, 1, 2, 3].map((i) => 0.39 + i * 2 * (Math.PI / 4));

  const api = {
    centred: false,
    size(w, h, dpr) { W = w; H = h; tall = w / h <= 1.35; camera.aspect = w / h; scale = dpr; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); camera.updateProjectionMatrix(); },
    draw(p, press = 0) { pose(p, press); renderer.render(scene, camera); },
    /** Where the button is on screen, for the real button laid over it. */
    spot() { const c = V(0, 0, 1.9).project(camera), e = V(0, 1.7, 1.6).project(camera); return { x: (c.x + 1) / 2 * W, y: (1 - c.y) / 2 * H, r: Math.abs(e.y - c.y) / 2 * H }; },
  };
  return api;
}
