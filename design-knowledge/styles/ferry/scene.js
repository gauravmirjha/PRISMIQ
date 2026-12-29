import * as THREE from "three";
import { ball, block, calm, cut, finish, many, mix, part, random, rod, stage, turned } from "kit";

const canvas = document.getElementById("island"), hour = document.getElementById("hour"), clock = document.getElementById("clock"), sea = document.querySelector(".sea");
const view = (a) => a < 1 ? { at: [0, 0.9, 0], width: 7.4, height: 9, turn: 0.5, tilt: 0.42, lift: 0.2 } : { at: [0, 0.95, 0], width: 10, height: 7.1, turn: 0.5, tilt: 0.36, side: 0.2 };
const s = stage(canvas, { view, mood: "day", lens: 24, frame });
let t0 = 0;
if (s) {
  const { scene } = s, r = random(5);
  const grass = finish("clay", "#6fa35c", 3), rock = finish("clay", "#c9a37c", 2), white = finish("clay", "#fbf4e6"), red = finish("clay", "#d4442a"), dark = finish("clay", "#274550"), sand = finish("clay", "#f0d6a0", 2), wood = finish("wood", "#a86f45");
  // The island: soft slabs, each a little smaller and set off centre.
  const slab = (rx, rz, h, y, m, seed) => { const q = random(seed), g = cut((c) => { const p = Array.from({ length: 11 }, (_, i) => { const a = i / 11 * Math.PI * 2, k = q(0.84, 1.1); return new THREE.Vector2(Math.cos(a) * rx * k, Math.sin(a) * rz * k); }); c.setFromPoints(new THREE.SplineCurve([...p, p[0]]).getPoints(90)); }, h, m, h * 0.36); g.rotation.x = -Math.PI / 2; g.position.y = y; scene.add(g); return g; };
  slab(3.5, 2.5, 0.5, -0.36, sand, 3); slab(2.8, 1.95, 0.7, -0.05, rock, 8); slab(2.62, 1.75, 0.42, 0.42, grass, 8);
  slab(1.25, 0.95, 0.62, 0.7, rock, 12).position.set(-1.05, 0.7, -0.25); slab(1.16, 0.86, 0.3, 1.14, grass, 12).position.set(-1.05, 1.14, -0.25);
  // The lighthouse
  const tower = new THREE.Group(); tower.position.set(-1.1, 1.42, -0.3); scene.add(tower);
  tower.add(turned([[0.5, 0], [0.45, 0.3], [0.39, 1.1], [0.33, 1.9], [0.32, 2.05]], white));
  for (const y of [0.42, 1.18]) { const k = 0.455 - y * 0.063, b = rod(k + 0.008, 0.36, red, k - 0.012); b.position.y = y + 0.1; tower.add(b); }
  const gallery = rod(0.46, 0.09, dark); gallery.position.y = 2.08; tower.add(gallery);
  const lampMat = new THREE.MeshBasicMaterial({ color: "#fff2b8" }), lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.34, 24), lampMat); lamp.position.y = 2.3; tower.add(lamp);
  const glass = rod(0.25, 0.4, finish("glass", "#dff4f2")); glass.position.y = 2.32; tower.add(glass);
  const cap = turned([[0.36, 0], [0.3, 0.1], [0.12, 0.27], [0, 0.32]], red); cap.position.y = 2.52; tower.add(cap); const knob = ball(0.05, dark); knob.position.y = 2.87; tower.add(knob);
  const door = block(0.2, 0.36, 0.1, dark, 0.04); door.position.set(0.1, 0.18, 0.46); tower.add(door);
  // Beams of light, seen only at night
  const beamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 } }, vertexShader: "varying float d;void main(){d=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "varying float d;uniform float k;void main(){gl_FragColor=vec4(1.,.9,.6,pow(d,2.2)*.5*k);}" });
  const beams = new THREE.Group(); beams.position.y = 2.3; tower.add(beams);
  for (const a of [0, Math.PI]) { const g = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.85, 5, 32, 1, true).translate(0, -2.5, 0), beamMat); g.rotation.z = Math.PI / 2; const h = new THREE.Group(); h.rotation.y = a; h.add(g); beams.add(h); }
  // Cottages, trees, a jetty
  const windowMat = new THREE.MeshBasicMaterial({ color: "#6d8791" });
  const house = (x, z, w, turn, wall) => { const g = new THREE.Group(), b = block(w, 0.42, 0.44, wall, 0.05); b.position.y = 0.21; g.add(b); const roof = cut((c) => { c.moveTo(-0.3, 0); c.lineTo(0.3, 0); c.lineTo(0, 0.3); }, w + 0.1, red, 0.03); roof.rotation.y = Math.PI / 2; roof.position.set(-w / 2 - 0.05, 0.4, 0); g.add(roof); for (const k of [-0.24, 0.24]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.14), windowMat); q.position.set(k * w, 0.23, 0.226); g.add(q); } const ch = block(0.09, 0.26, 0.09, white, 0.02); ch.position.set(w * 0.28, 0.66, 0); g.add(ch); g.position.set(x, 0.82, z); g.rotation.y = turn; scene.add(g); };
  house(0.7, 0.15, 0.86, 0.35, white); house(1.5, -0.5, 0.66, -0.2, finish("clay", "#f3c65f")); house(0.35, -0.95, 0.6, 0.15, finish("clay", "#9fc6d6"));
  const tree = ball(0.2, finish("clay", "#3f7a55")), trunk = rod(0.035, 0.3, wood), spots = [[1.95, 0.35], [2.05, 0.02], [1.35, 0.75], [-0.05, 0.85], [-0.25, -1.2], [-2.0, 0.5], [1.1, -1.1], [2.2, -0.45]].map(([x, z]) => ({ x, z, k: r(0.75, 1.3) }));
  scene.add(many(tree, spots.map((p) => ({ at: [p.x, 0.86 + 0.34 * p.k, p.z], size: p.k }))), many(trunk, spots.map((p) => ({ at: [p.x, 0.92, p.z], size: 1 }))));
  for (let i = 0; i < 8; i++) { const p = block(0.2, 0.05, 0.52, wood, 0.015); p.position.set(1.0 + i * 0.03, 0.2, 1.85 + i * 0.23); p.rotation.y = Math.PI / 2 - 0.13; scene.add(p); if (i % 3 === 1) for (const k of [-0.24, 0.24]) { const q = rod(0.035, 0.7, wood); q.position.set(1.0 + i * 0.03 + k, 0.05, 1.85 + i * 0.23); scene.add(q); } }
  // The sea: a clay sheet pushed into slow waves
  const water = new THREE.Mesh(new THREE.PlaneGeometry(60, 60, 150, 150).rotateX(-Math.PI / 2), finish("clay", "#5fb0b4", 12)); water.receiveShadow = true; water.position.y = -0.12; scene.add(water);
  const base = water.geometry.attributes.position.array.slice();
  // The ferry
  const boat = new THREE.Group(); scene.add(boat);
  const hull = cut((c) => { c.moveTo(-0.85, -0.3); c.quadraticCurveTo(-0.92, 0, -0.85, 0.3); c.lineTo(0.45, 0.3); c.quadraticCurveTo(0.95, 0.2, 1.05, 0); c.quadraticCurveTo(0.95, -0.2, 0.45, -0.3); }, 0.34, dark, 0.06); hull.rotation.x = -Math.PI / 2; boat.add(hull);
  const deck = block(1.05, 0.26, 0.42, white, 0.05); deck.position.set(-0.2, 0.44, 0); const bridge = block(0.36, 0.22, 0.34, white, 0.05); bridge.position.set(0.08, 0.66, 0); const funnel = rod(0.1, 0.34, red); funnel.position.set(-0.36, 0.72, 0); boat.add(deck, bridge, funnel);
  for (let i = 0; i < 5; i++) { const q = new THREE.Mesh(new THREE.CircleGeometry(0.055, 20), windowMat); q.position.set(-0.6 + i * 0.2, 0.45, 0.216); boat.add(q); }
  // Clouds
  const cloudMat = finish("clay", "#ffffff"), clouds = [[-3.4, 4.1, -2.6, 0.75], [2.6, 4.7, -3.4, 1], [4.6, 3.7, -0.6, 0.6]].map(([x, y, z, k]) => { const g = new THREE.Group(); for (const [dx, dy, q] of [[-0.55, 0, 0.36], [0, 0.14, 0.52], [0.55, 0, 0.4], [0.95, -0.06, 0.25]]) { const b = ball(q, cloudMat); b.position.set(dx, dy, 0); b.scale.z = 0.8; g.add(b); } g.position.set(x, y, z); g.scale.setScalar(k); scene.add(g); return g; });
  if (canvas.clientWidth < canvas.clientHeight) clouds[0].visible = clouds[2].visible = false; // No room beside the name on a phone.
  // One mood for the whole scene at each hour, blended as a set.
  const C = (h) => new THREE.Color(h), hours = [[6, "#f0b9a0", "#ffb38a", 2.6, "#d9b3c9", 0.8, "#6ea5ae"], [9, "#a9dce0", "#fff0d2", 3.8, "#d4ecf5", 1.2, "#5fb0b4"], [15, "#9ad3dc", "#fff4dc", 4, "#d4ecf5", 1.25, "#56abb2"], [18.6, "#f3a977", "#ff9a55", 4, "#c79bb0", 0.9, "#6f97a5"], [20.5, "#3d4f86", "#93a6ee", 1.3, "#5868a6", 0.8, "#38609a"], [22, "#1f2c57", "#8ea6ff", 1.1, "#3b4b86", 0.75, "#28497c"]];
  scene.background = C("#a9dce0"); scene.fog = new THREE.Fog("#a9dce0", 16, 42);
  const tmp = C("#fff");
  function light(h) {
    let i = 0; while (i < hours.length - 2 && h > hours[i + 1][0]) i++;
    const a = hours[i], b = hours[i + 1], t = part(h, a[0], b[0]), col = (k, into) => into.set(a[k]).lerp(tmp.set(b[k]), t);
    col(1, scene.background); scene.fog.color.copy(scene.background); col(2, s.key.color); s.key.intensity = mix(a[3], b[3], t); col(4, s.fill.color); s.fill.intensity = mix(a[5], b[5], t); col(6, water.material.color);
    const day = part(h, 5, 20), ang = mix(-1.15, 1.2, day), hi = Math.max(0.34, Math.sin(day * Math.PI)), p = s.key.target.position; s.key.position.set(p.x + Math.sin(ang) * 12, p.y + hi * 13, p.z + 7);
    const dark = part(h, 18.8, 20.4); beamMat.uniforms.k.value = dark; windowMat.color.set("#6d8791").lerp(tmp.set("#ffd274"), dark); lampMat.color.set("#e9efe6").lerp(tmp.set("#ffe9a0"), dark);
    sea.classList.toggle("night", h > 19.6); document.body.classList.toggle("night", h > 19.6);
    clock.value = `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor(h % 1 * 12) * 5).padStart(2, "0")}`;
  }
  light(+hour.value); hour.addEventListener("input", () => { light(+hour.value); s.wake(); });
  t0 = { water, base, boat, beams, clouds };
  // Everything that moves casts and catches light
  frame(calm() ? 7 : 0);
}
function frame(t) {
  if (!t0) return;
  const away = s.camera.position.length(); s.scene.fog.near = away * 0.95; s.scene.fog.far = away * 2.4; // The haze starts behind the island on every screen.
  const { water, base, boat, beams, clouds } = t0, p = water.geometry.attributes.position, wave = (x, z) => Math.sin(x * 0.9 + t * 0.9) * 0.05 + Math.sin(z * 1.25 - t * 0.7 + x * 0.4) * 0.045 + Math.sin((x - z) * 2.3 + t * 1.3) * 0.018;
  for (let i = 0; i < p.count; i++) p.array[i * 3 + 1] = wave(base[i * 3], base[i * 3 + 2]);
  p.needsUpdate = true; water.geometry.computeVertexNormals();
  const a = t * 0.13 + 0.85, x = Math.cos(a) * 4.6, z = Math.sin(a) * 3.7; boat.position.set(x, wave(x, z) - 0.14, z); boat.rotation.set(Math.sin(t * 1.1) * 0.045, Math.atan2(-Math.cos(a) * 3.7, -Math.sin(a) * 4.6), Math.sin(t * 0.9) * 0.04);
  beams.rotation.y = t * 0.55; clouds.forEach((c, i) => { c.position.x += Math.sin(t * 0.1 + i) * 0.0009; });
}
