import * as THREE from "three";
import { ball, calm, finish, printed, random, rod, solids, stage } from "kit";

const canvas = document.getElementById("fruit"), tall = () => canvas.clientWidth < canvas.clientHeight;
let world = null;
const s = stage(canvas, { mood: "studio", lens: 22, view: (a) => a < 1 ? { at: [0, 1.95, 0], width: 3.6, height: 5.2, tilt: 0.16 } : { at: [0, 1.98, 0], width: 6.4, height: 4.7, tilt: 0.16 }, frame: (_, dt) => world?.step(dt) });
if (s) {
  s.key.position.set(-5, 9, 6);
  // A floor that only shows shadows, so the fruit stands on the page itself.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: "#7a1140", opacity: 0.34 })); floor.receiveShadow = true; s.scene.add(floor);
  const FRUIT = [["#ff8a1f", "#ffb347", 0.34], ["#f4d11d", "#fff0a0", 0.27], ["#7fbd35", "#d6ef9a", 0.23], ["#ff7a5c", "#ff8f8a", 0.4]];
  // The cut face, drawn once per fruit: rind, pith, segments.
  const face = ([rind, flesh]) => printed(512, 512, (g) => { const c = 256, disc = (r, f) => { g.fillStyle = f; g.beginPath(); g.arc(c, c, r, 0, 7); g.fill(); }; disc(256, rind); disc(236, "#fff8e8"); for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283, b = a + 0.56; g.fillStyle = flesh; g.beginPath(); g.moveTo(c + Math.cos((a + b) / 2) * 26, c + Math.sin((a + b) / 2) * 26); g.arc(c, c, 212, a + 0.03, b); g.closePath(); g.lineJoin = "round"; g.lineWidth = 14; g.strokeStyle = flesh; g.stroke(); g.fill(); const q = random(i + 3); g.strokeStyle = "rgba(255,255,255,.5)"; g.lineWidth = 3; for (let k = 0; k < 9; k++) { const w = q(a + 0.08, b - 0.06), u = q(60, 140); g.beginPath(); g.moveTo(c + Math.cos(w) * u, c + Math.sin(w) * u); g.lineTo(c + Math.cos(w) * (u + 36), c + Math.sin(w) * (u + 36)); g.stroke(); } } });
  const label = ([rind], name) => printed(1024, 640, (g) => { g.fillStyle = rind; g.fillRect(0, 0, 1024, 640); g.fillStyle = "#2a0f2e"; g.textAlign = "center"; for (const x of [256, 768]) { g.font = '900 250px "Anybody Variable", sans-serif'; g.fillText("Pith", x, 360); g.font = '700 58px "Anybody Variable", sans-serif'; g.fillText(name, x, 460); } });
  const skins = FRUIT.map(([c]) => { const m = finish("gloss", c, 6); m.roughness = 0.46; m.clearcoat = 0.45; m.bumpMap = finish("clay", c, 7).bumpMap; m.bumpScale = 1.4; return m; }), faces = FRUIT.map((f) => new THREE.MeshPhysicalMaterial({ map: face(f), roughness: 0.32, clearcoat: 0.7 })), lid = finish("metal", "#dfe6e8");
  const labels = ["Orange", "Lemon", "Lime", "Grapefruit"].map((n, i) => new THREE.MeshPhysicalMaterial({ map: label(FRUIT[i], n), roughness: 0.34, metalness: 0.25, clearcoat: 0.6 }));
  const pour = () => {
    if (world) for (const b of [...world.world.bodies]) world.world.removeBody(b);
    for (const o of s.scene.children.filter((c) => c.userData.loose)) s.scene.remove(o);
    world = solids({ bounce: 0.3, grip: 0.5 });
    const half = (tall() ? 1.55 : Math.min(5, 2.3 * canvas.clientWidth / canvas.clientHeight)), r = random(Math.floor(Math.random() * 1e6) + 1);
    world.fixed({ shape: "box", size: [40, 1, 40] }, 0, -0.5, 0); for (const x of [-1, 1]) world.fixed({ shape: "box", size: [1, 60, 40] }, x * (half + 0.5), 20, 0); world.fixed({ shape: "box", size: [40, 60, 1] }, 0, 20, -1.35); world.fixed({ shape: "box", size: [40, 60, 1] }, 0, 20, 1.5);
    const n = tall() ? 20 : 26;
    for (let i = 0; i < n; i++) {
      const k = i % 4, R = FRUIT[k][2]; let o, shape, mass;
      if (i % 5 === 2) { o = new THREE.Group(); const body = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 1.02, 48, 1, true), labels[k]); o.add(body); for (const y of [-1, 1]) { const t = rod(y > 0 ? 0.29 : 0.24, 0.07, lid, y > 0 ? 0.24 : 0.29); t.position.y = y * 0.545; o.add(t); } shape = { shape: "rod", r: 0.29, h: 1.15 }; mass = 0.42; }
      else if (i % 5 === 4) { o = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.13, 48), [skins[k], faces[k], faces[k]]); shape = { shape: "rod", r: R, h: 0.13 }; mass = 0.06; }
      else { o = ball(R, skins[k]); if (k === 1) o.scale.x = 1.16; const stem = rod(0.03, 0.02, finish("clay", "#4e6b2c")); stem.position.y = R; o.add(stem); shape = { shape: "ball", r: R }; mass = R * R * R * 5; }
      o.userData.loose = true; s.add(o, r(-half * 0.8, half * 0.8), 3 + i * 0.32, r(-0.6, 0.7)); o.rotation.set(r(0, 6), r(0, 6), r(0, 6)); world.add(o, shape, mass);
    }
    world.grab(s); if (calm()) world.settle(); s.wake();
  };
  pour(); document.getElementById("again").addEventListener("click", pour);
}
