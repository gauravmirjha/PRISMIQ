import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { random } from "./motion";

type Finish = "clay" | "plaster" | "wood" | "paper" | "cloth" | "gloss" | "metal" | "glass" | "rubber";
const textures = new Map<string, THREE.Texture>();

/** Surface detail drawn once in code: soft lumps, fine tooth, grain or weave. */
function relief(kind: "lumps" | "tooth" | "grain" | "weave"): THREE.Texture {
  const had = textures.get(kind);
  if (had) return had;
  const n = 256, c = document.createElement("canvas"), g = c.getContext("2d")!, r = random(7);
  c.width = c.height = n;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, n, n);
  // Every mark is drawn nine times, so the picture repeats without a seam.
  const mark = (x: number, y: number, draw: () => void) => { for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { g.save(); g.translate(x + dx, y + dy); draw(); g.restore(); } };
  if (kind === "lumps") for (let i = 0; i < 130; i++) { const s = r(10, 46), v = r() > 0.5 ? 255 : 0; mark(r(0, n), r(0, n), () => { const f = g.createRadialGradient(0, 0, 0, 0, 0, s); f.addColorStop(0, `rgba(${v},${v},${v},.13)`); f.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = f; g.fillRect(-s, -s, s * 2, s * 2); }); }
  if (kind === "grain") for (let i = 0; i < 420; i++) { const v = r() > 0.5 ? 255 : 0, y = r(0, n), w = r(0.4, 2.2); g.fillStyle = `rgba(${v},${v},${v},${r(0.04, 0.2)})`; g.fillRect(0, y, n, w); }
  if (kind === "weave") for (let y = 0; y < n; y += 8) for (let x = 0; x < n; x += 8) { const up = (x + y) / 8 % 2; g.fillStyle = up ? "rgba(255,255,255,.34)" : "rgba(0,0,0,.34)"; if (up) g.fillRect(x, y + 1, 8, 6); else g.fillRect(x + 1, y, 6, 8); }
  if (kind !== "weave") { const d = g.getImageData(0, 0, n, n), k = kind === "tooth" ? 46 : 14; for (let i = 0; i < d.data.length; i += 4) { const v = r(-k, k); d.data[i]! += v; d.data[i + 1]! += v; d.data[i + 2]! += v; } g.putImageData(d, 0, 0); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  textures.set(kind, t);
  return t;
}

/** A material by name. Roughness, reflections and surface relief are already balanced for the stage's light. */
export function finish(kind: Finish, color: string, repeat = 1): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.85 });
  const bump = (t: Parameters<typeof relief>[0], s: number) => { const map = relief(t).clone(); map.repeat.set(repeat, repeat); map.needsUpdate = true; m.bumpMap = map; m.bumpScale = s; };
  switch (kind) {
    case "clay": m.roughness = 0.74; m.sheen = 0.25; m.sheenRoughness = 0.7; bump("lumps", 2.2); break;
    case "plaster": m.roughness = 0.96; bump("lumps", 1.6); break;
    case "paper": m.roughness = 1; bump("tooth", 0.5); m.side = THREE.DoubleSide; break;
    case "wood": m.roughness = 0.62; m.clearcoat = 0.12; m.clearcoatRoughness = 0.5; bump("grain", 1.1); break;
    case "cloth": m.roughness = 1; m.sheen = 1; m.sheenRoughness = 0.5; m.sheenColor.set(color).lerp(new THREE.Color("#fff"), 0.35); bump("weave", 1.3); break;
    case "gloss": m.roughness = 0.28; m.clearcoat = 1; m.clearcoatRoughness = 0.1; break;
    case "rubber": m.roughness = 0.55; break;
    case "metal": m.metalness = 1; m.roughness = 0.24; m.envMapIntensity = 2.4; break;
    case "glass": m.roughness = 0.06; m.transparent = true; m.opacity = 0.34; m.envMapIntensity = 2; m.clearcoat = 1; m.depthWrite = false; break;
  }
  return m;
}

const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
/** A box whose edges catch the light. Sharp edges are what makes simple 3D look cheap. */
export const block = (w: number, h: number, d: number, m: THREE.Material, r = Math.min(w, h, d) * 0.12) => mesh(new RoundedBoxGeometry(w, h, d, 4, Math.min(r, Math.min(w, h, d) / 2.001)), m);
export const ball = (r: number, m: THREE.Material) => mesh(new THREE.SphereGeometry(r, 48, 32), m);
export const rod = (r: number, h: number, m: THREE.Material, top = r) => mesh(new THREE.CylinderGeometry(top, r, h, 48), m);
/** A turned shape such as a bottle, vase, lamp or bell: pairs of distance from the axis and height. */
export const turned = (points: [number, number][], m: THREE.Material, smooth = true) => {
  const p = points.map(([x, y]) => new THREE.Vector2(x, y));
  return mesh(new THREE.LatheGeometry(smooth ? new THREE.SplineCurve(p).getPoints(points.length * 8) : p, 72), m);
};
/** A bent tube through points: wire, rail, pipe, branch, handle. */
export const tube = (points: [number, number, number][], r: number, m: THREE.Material, closed = false) =>
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed), points.length * 14, r, 14, closed), m);
/** A flat outline cut from a sheet with softened edges. The outline uses SVG-like units: x right, y up. */
export function cut(draw: (s: THREE.Shape) => void, depth: number, m: THREE.Material, bevel = depth * 0.2) {
  const s = new THREE.Shape();
  draw(s);
  return mesh(new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 28 }).translate(0, 0, bevel), m);
}
/** A floor that curves up into a wall, as in a photographer's studio, so no horizon line shows. */
export function backdrop(m: THREE.Material, width = 60, depth = 14, height = 26, bend = 5) {
  const p: [number, number][] = [[depth * 1.6, 0], [-depth + bend, 0]];
  for (let i = 1; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; p.push([-depth + bend - Math.sin(a) * bend, bend - Math.cos(a) * bend]); }
  p.push([-depth, height]);
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  let run = 0;
  p.forEach(([z, y], i) => {
    if (i) run += Math.hypot(z - p[i - 1]![0], y - p[i - 1]![1]);
    pos.push(-width / 2, y, z, width / 2, y, z);
    uv.push(0, run / 8, width / 8, run / 8);
    if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  });
  const g = new THREE.BufferGeometry().setIndex(index).setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)).setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  m.side = THREE.DoubleSide;
  const o = mesh(g, m);
  o.castShadow = false;
  return o;
}
/** Many copies of one shape in a single draw: crowds, tiles, leaves, bricks. */
export function many(source: THREE.Mesh, places: { at: [number, number, number]; turn?: [number, number, number]; size?: number; color?: string }[]) {
  const o = new THREE.InstancedMesh(source.geometry, source.material, places.length), d = new THREE.Object3D(), c = new THREE.Color();
  places.forEach((p, i) => { d.position.set(...p.at); d.rotation.set(...(p.turn ?? [0, 0, 0])); d.scale.setScalar(p.size ?? 1); d.updateMatrix(); o.setMatrixAt(i, d.matrix); if (p.color) o.setColorAt(i, c.set(p.color)); });
  o.castShadow = o.receiveShadow = true;
  o.frustumCulled = false;
  return o;
}
/** Words or drawings on an object: draw on a canvas of w by h px and use it as a picture. */
export function printed(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c), paint = () => { const g = c.getContext("2d")!; g.clearRect(0, 0, w, h); draw(g); t.needsUpdate = true; };
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  paint();
  void document.fonts.ready.then(paint); // Again once the page's typeface is there.
  return t;
}
