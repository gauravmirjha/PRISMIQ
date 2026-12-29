import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { loop } from "./motion";

/** Sky, sun, bounce and exposure belong together, so a mood is one word. */
const MOODS = {
  studio: { key: "#fff4e6", keyPower: 3.1, sky: "#ffffff", ground: "#b9aea0", fill: 0.9, room: 0.55, exposure: 1, from: [-0.55, 0.95, 0.8] },
  day: { key: "#fff1d6", keyPower: 3.9, sky: "#cfe3f5", ground: "#c9b796", fill: 1.15, room: 0.35, exposure: 1, from: [0.7, 0.85, 0.55] },
  evening: { key: "#ffb06a", keyPower: 4.4, sky: "#8a93c9", ground: "#a86b4b", fill: 0.85, room: 0.22, exposure: 1.02, from: [-0.95, 0.34, 0.5] },
  night: { key: "#9db7ff", keyPower: 1.5, sky: "#33406e", ground: "#1a1a2c", fill: 0.8, room: 0.12, exposure: 1.2, from: [0.5, 0.9, 0.3] },
} as const;
export type Mood = keyof typeof MOODS;

export interface View {
  /** Middle of what must stay visible. */
  at: [number, number, number];
  /** Size of the region that must fit, in scene units. */
  width: number; height: number;
  /** Camera turn and tilt in radians. */
  turn?: number; tilt?: number;
  /** Moves the subject sideways (-0.3 to 0.3 of the screen, plus is right) or up, to leave room for words. */
  side?: number; lift?: number;
}

/**
 * A lit scene with a photographer's lens. It keeps the region in view on every screen, fits the
 * shadow to it, pauses off screen, and lowers the resolution instead of stuttering.
 * Returns null when the browser has no 3D; the page must read well without it.
 */
export function stage(canvas: HTMLCanvasElement, o: {
  view: View | ((aspect: number) => View); mood?: Mood; lens?: number; background?: string; frame?: (t: number, dt: number) => boolean | void;
}) {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: !o.background, powerPreference: "high-performance" }); } catch { return null; }
  const m = MOODS[o.mood ?? "studio"];
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(o.lens ?? 27, 1, 0.1, 400);
  if (o.background) scene.background = new THREE.Color(o.background);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = m.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = m.room;
  const key = new THREE.DirectionalLight(m.key, m.keyPower), fill = new THREE.HemisphereLight(m.sky, m.ground, m.fill);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 5;
  key.shadow.normalBias = 0.03;
  scene.add(key, key.target, fill);

  let view: View | null = null, W = 0, H = 0, dpr = Math.min(devicePixelRatio || 1, 1.75), slow = 0, seen = 0;
  const point = (v: View) => {
    view = v;
    const { at: [x, y, z], turn = 0, tilt = 0.1, side = 0, lift = 0 } = v, aspect = W / H || 1;
    const room = 1 - Math.abs(side) * 2 * 0.55; // Words take this share of the width.
    const tall = Math.max(v.height / (1 - Math.abs(lift)), v.width / (aspect * room));
    const far = tall / 2 / Math.tan((camera.fov * Math.PI) / 360);
    camera.position.set(x + Math.sin(turn) * Math.cos(tilt) * far, y + Math.sin(tilt) * far, z + Math.cos(turn) * Math.cos(tilt) * far);
    camera.lookAt(x, y, z);
    if (side || lift) camera.setViewOffset(W, H, -side * W, lift * H, W, H); else camera.clearViewOffset();
    const r = Math.max(tall, tall * aspect) * 0.62;
    key.target.position.set(x, y, z);
    key.position.set(x + m.from[0] * r * 2, y + m.from[1] * r * 2, z + m.from[2] * r * 2);
    Object.assign(key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.1, far: r * 6 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.0002 * Math.max(1, r / 6);
  };
  const size = () => {
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (!W || !H) return;
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    point(typeof o.view === "function" ? o.view(W / H) : view ?? o.view);
  };
  size();
  const running = loop(canvas, (t, dt) => {
    const more = o.frame?.(t, dt);
    renderer.render(scene, camera);
    if (seen++ > 8 && dt > 0.032) slow++; else if (slow) slow -= 0.25;
    if (slow > 14 && dpr > 0.7) { dpr = Math.max(0.7, dpr * 0.75); slow = 0; seen = 0; size(); }
    return more;
  });
  new ResizeObserver(() => { size(); running.wake(); }).observe(canvas);
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  return {
    scene, camera, renderer, key, fill,
    /** Moves the camera to another view, for example a mix of two views during a scrub. */
    point,
    /** Draws again after something changed while the loop was asleep. */
    wake: running.wake,
    add<T extends THREE.Object3D>(thing: T, x = 0, y = 0, z = 0): T {
      thing.position.set(x, y, z);
      thing.traverse((c) => { if (c instanceof THREE.Mesh) { c.castShadow = !(c.material as THREE.Material).transparent; c.receiveShadow = true; } });
      scene.add(thing);
      return thing;
    },
    /** Ray from the camera through a pointer event. */
    ray(e: { clientX: number; clientY: number }) {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
      return ray;
    },
    /** Where a scene point lands on the page, in px from the canvas corner. */
    spot(x: number, y: number, z: number) {
      const v = new THREE.Vector3(x, y, z).project(camera);
      return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H };
    },
  };
}
export type Stage = NonNullable<ReturnType<typeof stage>>;

/** Blends two views, for camera moves tied to scrolling. */
export function between(a: View, b: View, t: number): View {
  const n = (x = 0, y = 0) => x + (y - x) * t;
  return {
    at: [n(a.at[0], b.at[0]), n(a.at[1], b.at[1]), n(a.at[2], b.at[2])], width: n(a.width, b.width), height: n(a.height, b.height),
    turn: n(a.turn, b.turn), tilt: n(a.tilt ?? 0.1, b.tilt ?? 0.1), side: n(a.side, b.side), lift: n(a.lift, b.lift),
  };
}
