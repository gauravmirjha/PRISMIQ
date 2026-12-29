import * as CANNON from "cannon-es";
import * as planck from "planck";
import * as THREE from "three";
import { calm, loop } from "./motion";
import type { Stage } from "./stage";

const STEP = 1 / 120;

type Solid = { shape: "box"; size: [number, number, number] } | { shape: "ball"; r: number } | { shape: "rod"; r: number; h: number };

/**
 * Rigid bodies for a 3D scene, in metres and kilograms with real gravity. Steps are fixed, so the
 * result does not depend on the screen. Call step(dt) in the stage's frame. It is true while anything moves.
 */
export function solids(o: { gravity?: number; bounce?: number; grip?: number } = {}) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -(o.gravity ?? 9.82), 0), allowSleep: true });
  world.broadphase = new CANNON.SAPBroadphase(world);
  (world.solver as CANNON.GSSolver).iterations = 40;
  Object.assign(world.defaultContactMaterial, { friction: o.grip ?? 0.45, restitution: o.bounce ?? 0.25, contactEquationStiffness: 5e7, contactEquationRelaxation: 4 });
  const pairs: { body: CANNON.Body; mesh: THREE.Object3D; from: CANNON.Vec3; turned: CANNON.Quaternion }[] = [];
  let carry = 0;
  const shapeOf = (s: Solid) => s.shape === "box" ? new CANNON.Box(new CANNON.Vec3(s.size[0] / 2, s.size[1] / 2, s.size[2] / 2)) : s.shape === "ball" ? new CANNON.Sphere(s.r) : new CANNON.Cylinder(s.r, s.r, s.h, 20);
  const pose = (k: number) => { for (const p of pairs) { p.mesh.position.set(p.from.x + (p.body.position.x - p.from.x) * k, p.from.y + (p.body.position.y - p.from.y) * k, p.from.z + (p.body.position.z - p.from.z) * k); p.mesh.quaternion.set(p.turned.x, p.turned.y, p.turned.z, p.turned.w).slerp(new THREE.Quaternion(p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w), k); } };
  const once = () => { for (const p of pairs) { p.from.copy(p.body.position); p.turned.copy(p.body.quaternion); } world.step(STEP); };
  const moving = () => pairs.some((p) => p.body.sleepState !== CANNON.Body.SLEEPING);
  const api = {
    world,
    /** Something that falls. The mesh starts where it already is. Add several shapes for a hollow or odd object. */
    add(mesh: THREE.Object3D, shape: Solid | (Solid & { at?: [number, number, number] })[], mass = 1, extra: { spin?: number; drag?: number } = {}) {
      const body = new CANNON.Body({ mass, position: new CANNON.Vec3(mesh.position.x, mesh.position.y, mesh.position.z), quaternion: new CANNON.Quaternion(mesh.quaternion.x, mesh.quaternion.y, mesh.quaternion.z, mesh.quaternion.w), angularDamping: extra.spin ?? 0.12, linearDamping: extra.drag ?? 0.02, allowSleep: true, sleepSpeedLimit: 0.12, sleepTimeLimit: 0.6 });
      for (const s of Array.isArray(shape) ? shape : [shape]) body.addShape(shapeOf(s), "at" in s && s.at ? new CANNON.Vec3(...(s.at as [number, number, number])) : undefined);
      world.addBody(body);
      pairs.push({ body, mesh, from: body.position.clone(), turned: body.quaternion.clone() });
      return body;
    },
    /** Floors, walls and shelves that never move. Make them thick: at least 0.5. */
    fixed(shape: Solid, x: number, y: number, z: number, turn: [number, number, number] = [0, 0, 0]) {
      const body = new CANNON.Body({ mass: 0, position: new CANNON.Vec3(x, y, z), shape: shapeOf(shape) });
      body.quaternion.setFromEuler(...turn);
      world.addBody(body);
      return body;
    },
    step(dt: number) {
      carry = Math.min(carry + dt, 0.1);
      while (carry >= STEP) { once(); carry -= STEP; }
      pose(carry / STEP);
      return moving();
    },
    /** Runs ahead without drawing, until everything rests. For the first picture and for reduced motion. */
    settle(seconds = 8) { for (let i = 0; i < seconds / STEP && (i < 60 || moving()); i++) once(); pose(1); },
    moving,
    /** Lets people pick things up. A finger that lands beside the objects still scrolls the page. */
    grab(s: Stage, wake: () => void = s.wake) {
      const el = s.renderer.domElement, plane = new THREE.Plane(), hit = new THREE.Vector3();
      const hand = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, collisionFilterGroup: 0, collisionFilterMask: 0 });
      let held: CANNON.PointToPointConstraint | null = null;
      world.addBody(hand);
      const find = (e: { clientX: number; clientY: number }) => { const f = s.ray(e).intersectObjects(pairs.map((p) => p.mesh), true)[0]; return f && { point: f.point, pair: pairs.find((p) => { let hit = false; p.mesh.traverse((c) => { hit ||= c === f.object; }); return hit; })! }; };
      el.addEventListener("touchstart", (e) => { if (find(e.touches[0]!)) e.preventDefault(); }, { passive: false });
      el.addEventListener("pointerdown", (e) => {
        const f = find(e);
        if (!f) return;
        const { body } = f.pair;
        plane.setFromNormalAndCoplanarPoint(s.camera.getWorldDirection(new THREE.Vector3()).negate(), f.point);
        hand.position.set(f.point.x, f.point.y, f.point.z);
        const local = body.pointToLocalFrame(hand.position);
        held = new CANNON.PointToPointConstraint(body, local, hand, new CANNON.Vec3(), body.mass * 60);
        world.addConstraint(held);
        body.angularDamping = 0.7;
        body.wakeUp();
        el.setPointerCapture(e.pointerId);
        el.style.cursor = "grabbing";
        wake();
      });
      el.addEventListener("pointermove", (e) => {
        if (!held) { if (e.pointerType === "mouse") el.style.cursor = find(e) ? "grab" : ""; return; }
        if (s.ray(e).ray.intersectPlane(plane, hit)) hand.position.set(hit.x, hit.y, hit.z);
        held.bodyA.wakeUp();
        wake();
      });
      const drop = () => { if (!held) return; held.bodyA.angularDamping = 0.12; world.removeConstraint(held); held = null; el.style.cursor = ""; };
      el.addEventListener("pointerup", drop);
      el.addEventListener("pointercancel", drop);
    },
  };
  return api;
}

/**
 * Turns ordinary page elements into things with weight. They are laid out by css first, so without
 * script or with reduced motion the finished layout simply stays. Elements marked data-round are round.
 */
export function tumble(box: HTMLElement, items: HTMLElement[], o: { gravity?: number; bounce?: number; grip?: number; from?: "above" | "place"; start?: "seen" | "call" } = {}) {
  const M = 100; // px in one metre
  const world = new planck.World({ gravity: planck.Vec2(0, (o.gravity ?? 1) * 14), allowSleep: true });
  let list: { el: HTMLElement; body: planck.Body; x: number; y: number; w: number; h: number }[] = [], walls: planck.Body | null = null, carry = 0, live = false;
  let grip: planck.MouseJoint | null = null;
  const still = calm();
  const build = () => {
    for (const { body } of list) world.destroyBody(body);
    if (walls) world.destroyBody(walls);
    for (const el of items) el.style.transform = "";
    const b = box.getBoundingClientRect(), W = b.width / M, H = b.height / M, T = 2;
    walls = world.createBody();
    for (const [x, y, w, h] of [[W / 2, H + T, W + 8, T], [-T, 0, T, H * 6 + 20], [W + T, 0, T, H * 6 + 20]] as const) walls.createFixture({ shape: planck.Box(w, h, planck.Vec2(x, y)), friction: 0.6 });
    list = items.map((el, i) => {
      const r = el.getBoundingClientRect(), w = r.width / M, h = r.height / M, x = (r.left - b.left) / M + w / 2, y = (r.top - b.top) / M + h / 2;
      const body = world.createBody({ type: "dynamic", position: planck.Vec2(x, o.from === "place" ? y : y - H - 0.6 - (i % 5) * 0.35), angle: o.from === "place" ? 0 : ((i * 37) % 11 - 5) * 0.06, angularDamping: 0.6, bullet: true });
      const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) / M || 0, h / 2), fixture = { density: 1, friction: o.grip ?? 0.4, restitution: o.bounce ?? 0.32 };
      if ("round" in el.dataset) body.createFixture({ ...fixture, shape: planck.Circle(Math.min(w, h) / 2) });
      else if (radius > h * 0.35 && w > h) { body.createFixture({ ...fixture, shape: planck.Box((w - h) / 2 || 0.01, h / 2) }); for (const s of [-1, 1]) body.createFixture({ ...fixture, shape: planck.Circle(planck.Vec2((s * (w - h)) / 2, 0), h / 2) }); }
      else body.createFixture({ ...fixture, shape: planck.Box(w / 2, h / 2) });
      return { el, body, x, y, w, h };
    });
  };
  const place = () => { for (const { el, body, x, y } of list) { const p = body.getPosition(); el.style.transform = `translate(${((p.x - x) * M).toFixed(2)}px,${((p.y - y) * M).toFixed(2)}px) rotate(${body.getAngle().toFixed(4)}rad)`; } };
  const run = loop(box, (_, dt) => {
    if (!live || still) return false;
    carry = Math.min(carry + dt, 0.1);
    while (carry >= STEP) { world.step(STEP, 10, 6); carry -= STEP; }
    place();
    return Boolean(grip) || list.some((i) => i.body.isAwake());
  });
  const start = () => { if (still || live) return; live = true; build(); place(); run.wake(); };
  if (!still) {
    if (o.start !== "call") new IntersectionObserver(([e], watch) => { if (e!.isIntersecting) { watch.disconnect(); void document.fonts.ready.then(start); } }, { threshold: 0.35 }).observe(box);
    let width = box.clientWidth;
    new ResizeObserver(() => { if (live && Math.abs(box.clientWidth - width) > 2) { width = box.clientWidth; build(); run.wake(); } }).observe(box);
    const at = (e: PointerEvent) => { const b = box.getBoundingClientRect(); return planck.Vec2((e.clientX - b.left) / M, (e.clientY - b.top) / M); };
    for (const el of items) {
      el.style.touchAction = "none"; // Only on the things themselves, so the space around them scrolls.
      el.addEventListener("pointerdown", (e) => {
        const it = list.find((i) => i.el === el);
        if (!live || !it || !walls) return;
        it.body.setAwake(true);
        grip = world.createJoint(planck.MouseJoint({ maxForce: 900 * it.body.getMass(), frequencyHz: 6, dampingRatio: 0.8 }, walls, it.body, at(e)));
        el.setPointerCapture(e.pointerId);
        run.wake();
      });
      el.addEventListener("pointermove", (e) => { grip?.setTarget(at(e)); });
      const drop = () => { if (grip) { world.destroyJoint(grip); grip = null; } };
      el.addEventListener("pointerup", drop);
      el.addEventListener("pointercancel", drop);
    }
  }
  return {
    start,
    /** Throws everything up again. */
    toss(power = 1) { if (still) return; start(); for (const { body } of list) { body.setAwake(true); const k = body.getMass() * power; body.applyLinearImpulse(planck.Vec2((Math.random() - 0.5) * 6 * k, -(5 + Math.random() * 4) * k), body.getWorldCenter(), true); body.applyAngularImpulse((Math.random() - 0.5) * 0.6 * k, true); } run.wake(); },
  };
}
