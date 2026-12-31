# The kit: what a page script can import

Each entry in `scenes` is one ES module for one page. It may import only from "kit", "three", "cannon-es" and "planck". Put `const canvas = document.getElementById(...)` first and stop quietly if something is missing. Words, links and forms stay in the HTML. Start the scene on the last line: constants further down do not exist yet when an earlier line runs. If a scene fails, show the still and report it with console.error, never quietly.

## Motion
- `clamp(x,a,b)`, `mix(a,b,t)`, `part(x,a,b)` (0 to 1 between a and b), `ease(t)`, `random(seed)` returns `r(a,b)`, `calm()` is true with reduced motion.
- `loop(el, (seconds, dt) => boolean|void)` runs while el is on screen. Return false to sleep; `.wake()` starts it again. With reduced motion it draws one frame and dt is 0.
- `scrub(section, p => {...})` gives 0 to 1 as a tall section scrolls by. The section needs a sticky child: `.ride{height:500svh} .ride>.stage{position:sticky;top:0;height:100svh}`.
- `windows(elements, p)` fades elements in and out by their `data-in` and `data-out` (0 to 1). Without scripts they must simply stack, so add the pinned css under a class that the script sets.
- `pointer(el)` returns `{x,y,inside}`, -1 to 1.

## 3D
- `const s = stage(canvas, { view, mood, lens, background, frame })`. It lights the scene, fits shadows, keeps the view on every screen, pauses off screen. It returns null without WebGL: always write `if (s) {...}`.
  - `view`: `{ at:[x,y,z], width, height, turn, tilt, side, lift }` or `(aspect) => view`. width and height are the region that must stay visible. `side: 0.2` moves the subject right to leave room for words on the left; on phones (aspect < 1) use `lift: 0.2` and place words below.
  - `mood`: "studio", "day", "evening" or "night". `lens`: 22 to 30 looks like product photography.
  - `background`: a colour, or leave it out for a transparent canvas over the page's own colour.
  - `s.add(object, x, y, z)`, `s.scene`, `s.camera`, `s.key`, `s.fill`, `s.point(view)`, `s.wake()`, `s.ray(event)`, `s.spot(x,y,z)` (px, to place a real button over an object).
- `between(viewA, viewB, t)` for camera moves on scroll.
- Materials: `finish(kind, colour, repeat)` with kind clay, plaster, wood, paper, cloth, gloss, metal, glass or rubber.
- Shapes: `block(w,h,d,mat,radius)`, `ball(r,mat)`, `rod(r,h,mat,topR)`, `turned([[radius,height],...],mat)` for bottles, lamps, bells, `tube([[x,y,z],...],r,mat)`, `cut(shape => {...},depth,mat)` for an outline cut from a sheet, `backdrop(mat)` for a seamless floor and wall, `many(mesh, [{at,turn,size,color}])` for crowds, `printed(w,h, g => {...})` for a texture drawn on a canvas, such as a label.
- Group parts with `new THREE.Group()`. Build recognisable objects out of 8 to 40 parts. A bare sphere, cube or ring is not a subject.

## Physics
- `const w = solids({ gravity, bounce, grip })` in metres. `w.fixed({shape:"box",size:[40,1,40]},0,-0.5,0)` for floors and walls; `w.add(mesh, {shape:"ball",r}|{shape:"box",size}|{shape:"rod",r,h}, mass)`. Give a mesh its position before adding it. Return `w.step(dt)` from the stage's frame. `w.grab(s)` lets people pick things up without trapping the page. With reduced motion call `w.settle()` once.
- `tumble(box, elements, { gravity, bounce, from:"above"|"place" })` gives ordinary HTML elements weight. Lay them out in css first. Returns `{ start, toss }`. Mark circles with data-round.

## Light and colour fields
- `shader(canvas, fragment, { name: () => number }, scale)`. The fragment defines `vec3 paint(vec2 uv)`; uv is centred, 1 unit is the height. Available: time, mouse, size, `hash(vec2)`, `noise(vec2)`, `fbm(vec2)`. Make something that could exist: light through a window, silk, water. Keep it darker or plainer where words sit.

## Limits
- One 3D canvas per page, about 200 objects, one shadow-casting light (the stage has it).
- Set the canvas size in css, never in the script. Give the canvas aria-hidden="true", or role="img" and a label if it says something.
- Give canvases `touch-action: pan-y` if they react to touch.
