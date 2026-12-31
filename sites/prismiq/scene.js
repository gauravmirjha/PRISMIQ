/**
 * The opening: one block of glass, one beam of light.
 * planck drops the glass with real gravity. Every frame the beam is traced through it, colour by
 * colour: it bends going in, bends more going out, and part of it bounces off the glass and the floor.
 * The picture itself is ray traced in one shader, so what you see through the glass is refracted too.
 */
import * as THREE from "three";
import { Edge, MouseJoint, Polygon, Vec2, World } from "planck";
import { calm, loop } from "kit";

/* ---- the glass, seen from the end: a triangle with its corners cut ---- */
const SIDE = 1.6, CUT = 0.045, DEEP = 0.52;
const R = SIDE / Math.sqrt(3);
const CORNERS = [90, 210, 330].map((a) => [R * Math.cos((a * Math.PI) / 180), R * Math.sin((a * Math.PI) / 180)]);
const SHAPE = CORNERS.flatMap((c, i) => {
  const before = CORNERS[(i + 2) % 3], after = CORNERS[(i + 1) % 3], k = CUT / SIDE;
  return [before, after].map((o) => [c[0] + (o[0] - c[0]) * k, c[1] + (o[1] - c[1]) * k]);
});

/* ---- the light ---- */
const BEAM = { x: -9, y: 0.74, angle: (10 * Math.PI) / 180, half: 0.03 };
const COLOURS = 64, STRANDS = 7, MOST = 9000;
const RED = 1.44, VIOLET = 1.58; // Wider than real glass, and the page says so.
const FIELD = { x0: -6, x1: 6, y1: 4.2 };
const FLOOR = 768;

const bump = (x, at, w) => Math.exp(-(((x - at) / w) ** 2));
const spectrum = Array.from({ length: COLOURS }, (_, i) => {
  const t = i / (COLOURS - 1);
  return { n: RED + (VIOLET - RED) * t, rgb: [bump(t, 0.1, 0.24) + 0.34 * bump(t, 1, 0.16), bump(t, 0.43, 0.2), bump(t, 0.78, 0.22)] };
});
for (const c of [0, 1, 2]) {
  const sum = spectrum.reduce((s, x) => s + x.rgb[c], 0);
  for (const x of spectrum) x.rgb[c] /= sum;
}

function tracer() {
  const ends = new Float32Array(MOST * 4), tint = new Float32Array(MOST * 4), floor = new Float32Array(FLOOR * 4), soft = new Float32Array(FLOOR * 4);
  const px = new Float64Array(6), py = new Float64Array(6), nx = new Float64Array(6), ny = new Float64Array(6);
  let count = 0;
  const line = (ax, ay, bx, by, rgb, p, far) => {
    if (count >= MOST) return;
    const i = count++ * 4;
    ends[i] = ax; ends[i + 1] = ay; ends[i + 2] = bx; ends[i + 3] = by;
    tint[i] = rgb[0] * p; tint[i + 1] = rgb[1] * p; tint[i + 2] = rgb[2] * p; tint[i + 3] = far;
  };
  const land = (x, rgb, p) => {
    const u = ((x - FIELD.x0) / (FIELD.x1 - FIELD.x0)) * FLOOR - 0.5, i = Math.floor(u), f = u - i;
    if (i < 0 || i >= FLOOR - 1) return;
    for (let c = 0; c < 3; c++) { floor[i * 4 + c] += rgb[c] * p * (1 - f); floor[i * 4 + 4 + c] += rgb[c] * p * f; }
  };
  /** Follows one strand of one colour until almost nothing of it is left. */
  const follow = (x, y, dx, dy, inside, n, rgb, p, depth, far) => {
    let best = 1e9, hit = -1;
    for (let i = 0; i < 6; i++) {
      const against = dx * nx[i] + dy * ny[i];
      if (inside ? against <= 1e-9 : against >= -1e-9) continue;
      const t = ((px[i] - x) * nx[i] + (py[i] - y) * ny[i]) / against;
      if (t < 1e-5 || t >= best) continue;
      const j = (i + 1) % 6, hx = x + dx * t - px[i], hy = y + dy * t - py[i], ex = px[j] - px[i], ey = py[j] - py[i], along = hx * ex + hy * ey;
      if (along < 0 || along > ex * ex + ey * ey) continue;
      best = t; hit = i;
    }
    if (!inside && dy < 0) {
      const t = -y / dy;
      if (t > 1e-5 && t < best) {
        const hx = x + dx * t;
        line(x, y, hx, 0, rgb, p, far);
        land(hx, rgb, p);
        if (depth < 7 && p > 0.02) follow(hx, 0, dx, -dy, false, n, rgb, p * 0.42, depth + 1, far + t);
        return;
      }
    }
    if (hit < 0) { line(x, y, x + dx * 14, y + dy * 14, rgb, p, far); return; }
    const hx = x + dx * best, hy = y + dy * best, side = inside ? -1 : 1, mx = nx[hit] * side, my = ny[hit] * side;
    line(x, y, hx, hy, rgb, p * (inside ? 0.8 : 1), far);
    const cos = -(dx * mx + dy * my), ratio = inside ? n : 1 / n, under = 1 - ratio * ratio * (1 - cos * cos);
    let back = 1;
    if (under > 0) {
      const c2 = Math.sqrt(under), a = inside ? n : 1, b = inside ? 1 : n;
      const rs = (a * cos - b * c2) / (a * cos + b * c2), rp = (a * c2 - b * cos) / (a * c2 + b * cos);
      back = (rs * rs + rp * rp) / 2;
      const through = p * (1 - back);
      if (through > 0.012 && depth < 9) follow(hx, hy, ratio * dx + (ratio * cos - c2) * mx, ratio * dy + (ratio * cos - c2) * my, !inside, n, rgb, through, depth + 1, far + best);
    }
    const bounced = p * back;
    if (bounced > 0.012 && depth < 9) follow(hx, hy, dx + 2 * cos * mx, dy + 2 * cos * my, inside, n, rgb, bounced, depth + 1, far + best);
  };
  return {
    ends, tint, floor: soft,
    get count() { return count; },
    /** p is the glass's place and turn; reach is how far the beam has travelled, for the first moment. */
    run(at, turn) {
      count = 0; floor.fill(0);
      const c = Math.cos(turn), s = Math.sin(turn);
      for (let i = 0; i < 6; i++) { px[i] = at.x + SHAPE[i][0] * c - SHAPE[i][1] * s; py[i] = at.y + SHAPE[i][0] * s + SHAPE[i][1] * c; }
      for (let i = 0; i < 6; i++) { const j = (i + 1) % 6, ex = px[j] - px[i], ey = py[j] - py[i], l = Math.hypot(ex, ey); nx[i] = ey / l; ny[i] = -ex / l; }
      const dx = Math.cos(BEAM.angle), dy = Math.sin(BEAM.angle), y0 = BEAM.y + (BEAM.x + 0.52) * Math.tan(BEAM.angle);
      for (let k = 0; k < STRANDS; k++) {
        const off = ((k + 0.5) / STRANDS - 0.5) * 2 * BEAM.half;
        // Starts above the floor line even where the beam would come from below it.
        const start = Math.max(0, (0.002 - (y0 + off)) / Math.tan(BEAM.angle));
        for (const { n, rgb } of spectrum) follow(BEAM.x + start, y0 + off + start * Math.tan(BEAM.angle), dx, dy, false, n, rgb, 1, 0, 0);
      }
      for (let i = 0; i < FLOOR; i++) for (let q = 0; q < 3; q++) {
        let sum = 0; for (let d = -4; d <= 4; d++) sum += floor[Math.min(FLOOR - 1, Math.max(0, i + d)) * 4 + q] * (5 - Math.abs(d));
        soft[i * 4 + q] = sum / 25;
      }
    },
  };
}

const LINES_VERTEX = `
attribute vec4 ends; attribute vec4 tint; varying vec3 vTint; varying float vSide; varying float vFar;
void main() {
  vec2 a = ends.xy, b = ends.zw, d = b - a; float l = length(d); d /= max(l, 1e-5);
  vec2 n = vec2(-d.y, d.x);
  vec2 p = mix(a, b, position.x) + n * position.y * 0.013;
  vTint = tint.rgb; vSide = position.y; vFar = tint.a + l * position.x;
  gl_Position = vec4((p.x - ${FIELD.x0.toFixed(1)}) / ${(FIELD.x1 - FIELD.x0).toFixed(1)} * 2. - 1., p.y / ${FIELD.y1.toFixed(1)} * 2. - 1., 0., 1.);
}`;
const LINES_FRAGMENT = `
varying vec3 vTint; varying float vSide; varying float vFar;
void main() { gl_FragColor = vec4(vTint * exp(-vSide * vSide * 3.) * .8, 1.); }`;

const PICTURE = `
precision highp float;
uniform sampler2D uField, uGlow, uFloor, uBefore;
uniform vec2 uSize, uJitter, uShift; uniform float uView, uKeep;
uniform vec3 uEye, uLook; uniform vec3 uAt; uniform vec2 uTurn;
const vec3 GREEN = vec3(.01298, .07421, .05127);   // #1E4D40, the page's own wall
const float DEEP = ${DEEP.toFixed(3)}, INNER = ${(R / 2).toFixed(4)}, CORNER = ${(R - CUT * 0.866).toFixed(4)}, CUTZ = .05;

float box(vec2 p, vec2 c, vec2 h, float soft) { vec2 d = abs(p - c) - h; return (1. - smoothstep(-soft, soft, d.x)) * (1. - smoothstep(-soft, soft, d.y)); }

/* The light hanging in the air, on the plane z = 0. */
vec3 air(vec3 o, vec3 d, float far) {
  if (abs(d.z) < 1e-4) return vec3(0);
  float t = -o.z / d.z; if (t < 0. || t > far) return vec3(0);
  vec2 p = (o + d * t).xy, uv = vec2((p.x + 6.) / 12., p.y / ${FIELD.y1.toFixed(1)});
  if (uv.y < 0. || uv.y > 1. || uv.x < 0. || uv.x > 1.) return vec3(0);
  float edge = (1. - smoothstep(.34, .72, uv.y)) * (1. - smoothstep(.86, 1., uv.x)) * max(smoothstep(-3.4, -2.2, p.x), smoothstep(.02, .3, p.y));
  return (textureLod(uField, uv, 0.).rgb + texture2D(uGlow, uv).rgb * .55 * smoothstep(0., .1, uv.y)) * edge;
}

/* How near a point is to the glass, for the shadow beneath it. */
float near(vec3 p) {
  vec2 q = p.xy - uAt.xy; q = vec2(q.x * uTurn.x + q.y * uTurn.y, -q.x * uTurn.y + q.y * uTurn.x);
  float s = max(max(dot(q, vec2(0., -1.)), dot(q, vec2(.8660, .5))), dot(q, vec2(-.8660, .5))) - INNER;
  return length(max(vec2(s, abs(p.z) - DEEP), 0.));
}

/* The room: a green cove, and three soft lamps that are never in the frame. */
vec3 room(vec3 o, vec3 d, float detail) {
  float best = 1e5; vec3 c = GREEN * .35; float t;
  t = (-4.5 - o.z) / d.z; if (t > 0.) {
    best = t; vec3 p = o + d * t; float g = length((p.xy - vec2(1.1, 1.3)) * vec2(.36, .5));
    c = GREEN * (1. + 1.1 * exp(-g * g * 1.6)) * mix(1., .82, smoothstep(2.6, 6., p.y));
  }
  t = -o.y / d.y; if (t > 0. && t < best) {
    best = t; vec3 p = o + d * t; float g = length((p.xz - vec2(.6, .3)) * vec2(.34, .42));
    vec3 f = GREEN * (.92 + .75 * exp(-g * g));
    f = mix(f, c, 1. - smoothstep(-4.4, -1.6, p.z));
    float n = near(p);
    f *= 1. - .66 * exp(-n * 5.5) - .16 * exp(-n * 1.6);
    float u = (p.x + 6.) / 12.;
    vec3 lit = textureLod(uFloor, vec2(u, .5), 0.).rgb;
    float across = exp(-p.z * p.z * 11.);
    f += lit * across * 1.9 + texture2D(uGlow, vec2(u, .03)).rgb * exp(-p.z * p.z * .9) * .12;
    c = f;
  }
  t = (4.6 - o.y) / d.y; if (t > 0. && t < best) { vec3 p = o + d * t; float b = box(p.xz, vec2(-.6, .4), vec2(2.1, 1.5), .8); if (b > 0.) { c = mix(c, vec3(2.6, 2.7, 2.55), b); best = t; } }
  t = (-6. - o.x) / d.x; if (t > 0. && t < best) { vec3 p = o + d * t; float b = box(p.yz, vec2(2.2, 1.2), vec2(1.5, 1.), 1.1); c = mix(c, vec3(1.5, 1.6, 1.5), b); }
  t = (6. - o.x) / d.x; if (t > 0. && t < best) { vec3 p = o + d * t; float b = box(p.yz, vec2(2.4, .2), vec2(1.3, 1.1), .8); c = mix(c, vec3(1.2, 1.25, 1.15), b); }
  t = (9. - o.z) / d.z; if (d.z > 0. && t < best) { vec3 p = o + d * t; c = GREEN * .5 + vec3(1.15, 1.25, 1.2) * box(vec2(p.x + p.y * .45, p.y), vec2(-3.6, 4.), vec2(1.9, 3.4), .5); }
  return c + air(o, d, best);
}

/* The solid: three sides, two ends, and every edge cut so that it catches light. */
void cut(vec3 n, float w, vec3 o, vec3 d, inout float a, inout float b, inout vec3 na, inout vec3 nb) {
  float k = dot(n, d), h = w - dot(n, o);
  if (abs(k) < 1e-6) { if (h < 0.) a = 1e6; return; }
  float t = h / k;
  if (k < 0.) { if (t > a) { a = t; na = n; } } else if (t < b) { b = t; nb = n; }
}
vec3 turned(vec2 v, float z) { return vec3(v.x * uTurn.x - v.y * uTurn.y, v.x * uTurn.y + v.y * uTurn.x, z); }
bool solid(vec3 o, vec3 d, out float a, out float b, out vec3 na, out vec3 nb) {
  a = -1e6; b = 1e6; na = nb = vec3(0); o -= uAt;
  vec3 s0 = turned(vec2(0., -1.), 0.), s1 = turned(vec2(.8660254, .5), 0.), s2 = turned(vec2(-.8660254, .5), 0.);
  cut(s0, INNER, o, d, a, b, na, nb); cut(s1, INNER, o, d, a, b, na, nb); cut(s2, INNER, o, d, a, b, na, nb);
  cut(vec3(0, 0, 1), DEEP, o, d, a, b, na, nb); cut(vec3(0, 0, -1), DEEP, o, d, a, b, na, nb);
  if (a > b) return false;
  cut(-s0, CORNER, o, d, a, b, na, nb); cut(-s1, CORNER, o, d, a, b, na, nb); cut(-s2, CORNER, o, d, a, b, na, nb);
  float e = (INNER + DEEP - CUTZ) * .70710678;
  for (int i = 0; i < 3; i++) {
    vec3 s = i == 0 ? s0 : i == 1 ? s1 : s2;
    cut((s + vec3(0, 0, 1)) * .70710678, e, o, d, a, b, na, nb); cut((s - vec3(0, 0, 1)) * .70710678, e, o, d, a, b, na, nb);
  }
  return a < b;
}
float mirror(float c, float n) {
  float g2 = n * n - 1. + c * c; if (g2 < 0.) return 1.;
  float g = sqrt(g2), a = (g - c) / (g + c), b = (c * (g + c) - 1.) / (c * (g - c) + 1.);
  return .5 * a * a * (1. + b * b);
}
vec3 glass(vec3 o, vec3 d, float t, vec3 n) {
  vec3 p = o + d * t; float f = mirror(-dot(d, n), 1.5);
  vec3 sum = room(p + n * .001, reflect(d, n), 0.) * f, left = vec3(1. - f);
  d = refract(d, n, 1. / 1.5); p -= n * .0005;
  for (int i = 0; i < 6; i++) {
    float a, b; vec3 na, nb; solid(p, d, a, b, na, nb); if (b > 50.) break;
    sum += left * air(p, d, b) * .85;
    left *= exp(-b * vec3(.36, .10, .20));
    p += d * b; f = mirror(dot(d, nb), 1. / 1.5);
    if (f < .999) {
      vec3 go = refract(d, -nb, 1.5), q = p + nb * .001;
      vec3 r = refract(d, -nb, 1.485), v = refract(d, -nb, 1.515);
      if (dot(v, v) < .5) v = go; if (dot(r, r) < .5) r = go;
      vec3 mid = room(q, go, 0.);
      // The three narrow corner cuts are left matt. Polished, each is a tiny window that shows a lamp as a white square.
      float matt = max(dot(nb, turned(vec2(0., 1.), 0.)), max(dot(nb, turned(vec2(-.8660254, -.5), 0.)), dot(nb, turned(vec2(.8660254, -.5), 0.))));
      if (matt > .99) mid = min(mid, GREEN * 1.3);
      // Only the shift between colours is taken from the outer two, so three looks cost little more than one.
      sum += left * (1. - f) * (i < 2 && matt < .99 ? vec3(room(q, r, 0.).r, mid.g, room(q, v, 0.).b) : mid);
    }
    left *= f; if (max(left.g, left.r) < .02) break;
    d = reflect(d, nb); p -= nb * .001;
  }
  return sum;
}

void main() {
  vec2 q = (gl_FragCoord.xy + uJitter) / uSize - .5;
  vec3 w = normalize(uLook - uEye), u = normalize(cross(w, vec3(0, 1, 0))), v = cross(u, w);
  float far = length(uLook - uEye);
  vec3 d = normalize(w * far + u * (q.x * uView * uSize.x / uSize.y - uShift.x) + v * (q.y * uView - uShift.y));
  float a, b; vec3 na, nb, c;
  // Each dot meets the glass once at most: straight on, or in the polished floor. One call keeps the program small and quick to prepare.
  vec3 o = uEye, base = vec3(0); float part = 1.; bool hit = solid(o, d, a, b, na, nb) && a > 0.;
  if (!hit) {
    base = room(uEye, d, 1.); part = 0.;
    float t = -uEye.y / d.y;
    if (t > 0.) { // The floor is polished: the glass and the light show in it, fading with distance.
      vec3 p = uEye + d * t, m = vec3(d.x, -d.y, d.z);
      float shine = (.10 + .5 * pow(1. - m.y, 5.)) * smoothstep(-4., -1., p.z);
      float along = p.x - m.x * p.z / m.z; // The beam's own reflection is left out: it only crossed the words.
      hit = solid(p, m, a, b, na, nb) && a > 0.;
      if (hit) { o = p; d = m; part = shine; base -= GREEN * shine; }
      else base += air(p, m, 1e5) * smoothstep(-.9, .5, along) * .8 * shine;
    }
  }
  c = base; if (hit) c += glass(o, d, a, na) * part;
  c = max(c, 0.);
  c = mix(c, 1. - exp(-(c - .5) * 2.) * .5, step(.5, c));               // Bright light rolls off instead of clipping.
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  vec4 now = vec4(c, 1.);
  gl_FragColor = uKeep > 0. ? mix(now, texture2D(uBefore, gl_FragCoord.xy / uSize), uKeep) : now;
}`;
const SHOW = `
uniform sampler2D uPicture; uniform vec2 uSize;
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main() { gl_FragColor = vec4(texture2D(uPicture, gl_FragCoord.xy / uSize).rgb + (grain(gl_FragCoord.xy) - .5) / 255. * 1.5, 1.); }`;

const BLUR = `
uniform sampler2D uFrom; uniform vec2 uStep; uniform float uLod;
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(384., 134.); vec3 c = vec3(0); float all = 0.;
  for (int i = -14; i <= 14; i++) { float x = float(i), w = exp(-x * x / 5.) + .16 * exp(-x * x / 70.); c += textureLod(uFrom, uv + uStep * x, uLod).rgb * w; all += w; }
  gl_FragColor = vec4(c / all, 1.);
}`;

const PASS = "void main() { gl_Position = vec4(position.xy, 0., 1.); }";
const EYE = new THREE.Vector3(1.75, 1.75, 9.2), LOOK = new THREE.Vector3(0, 0.62, 0);

async function start() {
  const scene = document.getElementById("op-scene"), canvas = document.getElementById("op-canvas");
  const grip = document.getElementById("op-grip"), again = document.getElementById("op-again");
  const still = calm();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!renderer.extensions.has("EXT_color_buffer_float") && !renderer.extensions.has("EXT_color_buffer_half_float")) throw new Error("This computer cannot store the light");
  renderer.autoClear = false;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

  /* ---- gravity ---- */
  const world = new World({ gravity: new Vec2(0, -9.81), allowSleep: true });
  const ground = world.createBody();
  ground.createFixture(new Edge(new Vec2(-20, 0), new Vec2(20, 0)), { friction: 0.7, restitution: 0.1 });
  for (const x of [-1.75, 1.95]) ground.createFixture(new Edge(new Vec2(x, 0), new Vec2(x, 30)), { friction: 0.1, restitution: 0.2 });
  const body = world.createBody({ type: "dynamic", angularDamping: 0.25, linearDamping: 0.02 });
  body.createFixture(new Polygon(SHAPE.map(([x, y]) => new Vec2(x, y))), { density: 2.5, friction: 0.62, restitution: 0.16 });
  const drop = () => { body.setTransform(new Vec2(0.78, 4.4), -0.28); body.setLinearVelocity(new Vec2(0, 0)); body.setAngularVelocity(-1); body.setAwake(true); };
  const hop = (spin) => { body.setAwake(true); body.setLinearVelocity(new Vec2(-body.getPosition().x * 0.6, 5)); body.setAngularVelocity(spin); };
  if (still) { body.setTransform(new Vec2(0, R / 2), 0); body.setAwake(false); } else drop();

  /* ---- the light, drawn into its own picture ---- */
  const light = tracer(), linear = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const field = new THREE.WebGLRenderTarget(2048, 716, { ...linear, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const small = new THREE.WebGLRenderTarget(384, 134, linear), glow = small.clone();
  const strips = new THREE.InstancedBufferGeometry();
  strips.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
  strips.setIndex([0, 1, 2, 0, 2, 3]);
  const ends = new THREE.InstancedBufferAttribute(light.ends, 4).setUsage(THREE.DynamicDrawUsage), tint = new THREE.InstancedBufferAttribute(light.tint, 4).setUsage(THREE.DynamicDrawUsage);
  strips.setAttribute("ends", ends); strips.setAttribute("tint", tint);
  const lines = new THREE.Mesh(strips, new THREE.ShaderMaterial({ vertexShader: LINES_VERTEX, fragmentShader: LINES_FRAGMENT, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
  lines.frustumCulled = false;
  const lightScene = new THREE.Scene().add(lines), camera = new THREE.Camera();
  const floor = new THREE.DataTexture(light.floor, FLOOR, 1, THREE.RGBAFormat, THREE.FloatType);
  const half = new Uint16Array(FLOOR * 4);
  floor.image = { data: half, width: FLOOR, height: 1 }; floor.type = THREE.HalfFloatType; floor.minFilter = floor.magFilter = THREE.LinearFilter;

  /* ---- the picture ---- */
  const haze = { uFrom: { value: null }, uStep: { value: new THREE.Vector2() }, uLod: { value: 0 } };
  let from = new THREE.WebGLRenderTarget(4, 4, linear), to = from.clone();
  const u = {
    uField: { value: field.texture }, uGlow: { value: glow.texture }, uFloor: { value: floor }, uBefore: { value: from.texture }, uSize: { value: new THREE.Vector2() }, uJitter: { value: new THREE.Vector2() },
    uShift: { value: new THREE.Vector2() }, uView: { value: 3.4 }, uKeep: { value: 0 }, uEye: { value: EYE }, uLook: { value: LOOK }, uAt: { value: new THREE.Vector3() }, uTurn: { value: new THREE.Vector2(1, 0) },
  };
  const sheet = new THREE.PlaneGeometry(2, 2);
  const flat = (fragmentShader, uniforms) => { const m = new THREE.Mesh(sheet, new THREE.ShaderMaterial({ vertexShader: PASS, fragmentShader, uniforms, depthTest: false, depthWrite: false })); m.frustumCulled = false; return new THREE.Scene().add(m); };
  const picture = flat(PICTURE, u), out = { uPicture: { value: null }, uSize: { value: new THREE.Vector2() } }, show = flat(SHOW, out), blur = flat(BLUR, haze);

  let scale = 1, kept = 0, wide = 0, high = 0, slow = 0, quick = 0;
  const size = () => {
    wide = scene.clientWidth; high = scene.clientHeight;
    const phone = matchMedia("(max-width: 799px)").matches, ratio = wide / high;
    // On a computer the glass stands right of the words. On a phone it has the space below them.
    u.uView.value = phone ? 3.75 / ratio : Math.max(2.85, Math.min(3.8, 5.92 / ratio), ratio < 1.55 ? 5.8 / ratio : 0);
    u.uShift.value.set(phone ? 0.12 : u.uView.value * ratio * 0.125, phone ? -u.uView.value * 0.1 : -u.uView.value * 0.16);
    sharpen();
  };
  const sharpen = () => {
    const dots = Math.min(devicePixelRatio || 1, 2) * scale, w = Math.max(2, Math.round(wide * dots)), h = Math.max(2, Math.round(high * dots));
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); from.setSize(w, h); to.setSize(w, h);
    u.uSize.value.set(w, h); out.uSize.value.set(w, h); kept = 0;
  };

  /** From a place on the screen to a place in the glass's world, on the plane the light runs in. */
  const place = (e) => {
    const r = canvas.getBoundingClientRect(), qx = (e.clientX - r.left) / r.width - 0.5, qy = 0.5 - (e.clientY - r.top) / r.height;
    const w = LOOK.clone().sub(EYE), d = w.clone(), side = w.clone().cross(new THREE.Vector3(0, 1, 0)).normalize(), up = side.clone().cross(w.normalize());
    d.addScaledVector(side, qx * u.uView.value * (r.width / r.height) - u.uShift.value.x).addScaledVector(up, qy * u.uView.value - u.uShift.value.y);
    const t = -EYE.z / d.z; return new Vec2(EYE.x + d.x * t, Math.max(0.05, EYE.y + d.y * t));
  };
  /** Keeps the area you can hold over the glass itself, so the rest of the page stays free to scroll and select. */
  const follow = () => {
    const c = body.getPosition(), h = scene.clientHeight, pxu = h / u.uView.value, w = LOOK.clone().sub(EYE), far = w.length(); w.normalize();
    const side = w.clone().cross(new THREE.Vector3(0, 1, 0)).normalize(), up = side.clone().cross(w), v = new THREE.Vector3(c.x, c.y, 0).sub(EYE), k = far / v.dot(w);
    const x = scene.clientWidth / 2 + (v.dot(side) * k + u.uShift.value.x) * pxu, y = h / 2 - (v.dot(up) * k + u.uShift.value.y) * pxu, s = 2.1 * pxu;
    grip.style.width = grip.style.height = `${s}px`; grip.style.transform = `translate(${x - s / 2}px, ${y - s / 2}px)`;
  };

  // The graphics chip prepares the picture in the background, so the page never freezes. If that takes a
  // moment the still picture shows, and the live glass then takes over from the same pose with a hop.
  const slowStart = setTimeout(() => root.classList.remove("is-starting"), 700);
  size();
  await Promise.all([lightScene, picture, show, blur].map((s) => renderer.compileAsync(s, camera)));
  clearTimeout(slowStart);
  if (!still && !root.classList.contains("is-starting")) { body.setTransform(new Vec2(0, R / 2), 0); body.setLinearVelocity(new Vec2(0, 0)); body.setAngularVelocity(0); setTimeout(() => { hop(-2.4); run.wake(); }, 700); }

  let left = 0, joint = null, moved = true, passes = 0;
  const STEP = 1 / 120;
  const run = loop(scene, (_, dt) => {
    if (body.isAwake() || joint) {
      left = Math.min(left + dt, 0.05);
      while (left >= STEP) { world.step(STEP, 8, 4); left -= STEP; }
      moved = true;
      // On a slow computer fewer dots are drawn while it moves; once it rests the picture sharpens by itself.
      if (dt > 0.024) slow++; else if (dt > 0) quick++;
      if (slow > 10 && slow > quick && scale > 0.5) { scale *= 0.8; slow = quick = 0; sharpen(); }
    } else if (scale < 1 && !moved) { scale = 1; sharpen(); }
    const rest = !body.isAwake() && !joint;
    if (moved) {
      const p = body.getPosition(), a = body.getAngle();
      light.run(p, a);
      strips.instanceCount = light.count;
      for (const x of [ends, tint]) { x.clearUpdateRanges(); x.addUpdateRange(0, light.count * 4); x.needsUpdate = true; }
      for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(100, light.floor[i]));
      floor.needsUpdate = true;
      renderer.setRenderTarget(field); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(lightScene, camera);
      haze.uFrom.value = field.texture; haze.uLod.value = 2.4; haze.uStep.value.set(1 / 384, 0); renderer.setRenderTarget(small); renderer.render(blur, camera);
      haze.uFrom.value = small.texture; haze.uLod.value = 0; haze.uStep.value.set(0, 1 / 134); renderer.setRenderTarget(glow); renderer.render(blur, camera);
      u.uAt.value.set(p.x, p.y, 0); u.uTurn.value.set(Math.cos(a), Math.sin(a));
      kept = 0; follow(); moved = !rest;
    }
    // While it rests, many slightly shifted pictures are averaged into one clean one. Then nothing runs.
    const j = kept % 32;
    u.uJitter.value.set(kept ? halton(j + 1, 2) - 0.5 : 0, kept ? halton(j + 1, 3) - 0.5 : 0);
    u.uKeep.value = kept / (kept + 1); u.uBefore.value = from.texture;
    renderer.setRenderTarget(to); renderer.render(picture, camera);
    out.uPicture.value = to.texture; renderer.setRenderTarget(null); renderer.render(show, camera);
    [from, to] = [to, from]; kept++; passes++;
    if (passes === 1) root.classList.add("is-live");
    canvas.dataset.rest = rest && kept >= 24 ? "yes" : "no";
    if (still && kept < 24) run.wake(); // Sharpening is not movement, so it goes on when movement is turned off.
    return !rest || kept < 24 || scale < 1;
  });

  new ResizeObserver(() => { size(); moved = true; run.wake(); }).observe(scene);
  canvas.addEventListener("webglcontextlost", () => root.classList.remove("is-live", "is-starting"));
  if (still) return;

  again.addEventListener("click", () => { drop(); moved = true; run.wake(); });
  let tapped = null;
  grip.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    tapped = { x: e.clientX, y: e.clientY };
    if (e.pointerType === "touch") return; // A finger scrolls the page; a tap throws the glass up.
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const p = place(e); body.setAwake(true);
    joint = world.createJoint(new MouseJoint({ maxForce: 900 * body.getMass(), frequencyHz: 3.2, dampingRatio: 0.85 }, ground, body, p));
    run.wake();
  });
  grip.addEventListener("pointermove", (e) => { if (joint) { joint.setTarget(place(e)); body.setAwake(true); run.wake(); } });
  const letGo = (e) => {
    if (joint) { world.destroyJoint(joint); joint = null; body.setAwake(true); }
    const v = body.getLinearVelocity(), fast = Math.hypot(v.x, v.y); if (fast > 7) body.setLinearVelocity(new Vec2((v.x / fast) * 7, (v.y / fast) * 7));
    if (e.type === "pointerup" && tapped && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 8) {
      hop(e.clientX < grip.getBoundingClientRect().left + grip.offsetWidth / 2 ? -2.4 : 2.4);
    }
    tapped = null; moved = true; run.wake();
  };
  grip.addEventListener("pointerup", letGo); grip.addEventListener("pointercancel", letGo);
}
function halton(i, b) { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }

const root = document.getElementById("opening");
root.classList.add("is-starting");
start().catch((e) => {
  root.classList.remove("is-starting", "is-live");
  console.error("The opening did not start:", e);
});
