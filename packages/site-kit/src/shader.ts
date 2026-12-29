import { loop, pointer } from "./motion";

const HEAD = `precision highp float;uniform vec2 size,mouse;uniform float time;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return v;}
`;

/**
 * A moving picture drawn by the graphics chip. The fragment defines vec3 paint(vec2 uv), with uv from
 * the middle and 1 unit = the height. It can read time, mouse (-1 to 1) and size, and call hash, noise and fbm.
 * Extra numbers are passed as uniforms. A little noise is added so smooth areas do not show bands.
 */
export function shader(canvas: HTMLCanvasElement, fragment: string, numbers: Record<string, () => number> = {}, scale = 1) {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const make = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`); return s; };
  const program = gl.createProgram()!;
  gl.attachShader(program, make(gl.VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0,1);}"));
  gl.attachShader(program, make(gl.FRAGMENT_SHADER, `${HEAD}${Object.keys(numbers).map((n) => `uniform float ${n};`).join("")}\n${fragment}\nvoid main(){vec2 uv=(gl_FragCoord.xy-.5*size)/size.y;vec3 c=paint(uv);gl_FragColor=vec4(c+(hash(gl_FragCoord.xy+fract(time))-.5)/200.,1);}`));
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  const at = (n: string) => gl.getUniformLocation(program, n), aim = pointer(canvas.parentElement ?? canvas);
  let k = Math.min(devicePixelRatio || 1, 1.5) * scale, slow = 0, seen = 0, mx = 0, my = 0;
  const size = () => { canvas.width = Math.max(1, canvas.clientWidth * k); canvas.height = Math.max(1, canvas.clientHeight * k); gl.viewport(0, 0, canvas.width, canvas.height); };
  size();
  const run = loop(canvas, (t, dt) => {
    mx += ((aim.inside ? aim.x : 0) - mx) * Math.min(1, dt * 4); my += ((aim.inside ? aim.y : 0) - my) * Math.min(1, dt * 4);
    gl.uniform2f(at("size"), canvas.width, canvas.height);
    gl.uniform2f(at("mouse"), mx, my);
    gl.uniform1f(at("time"), t + 12);
    for (const [n, read] of Object.entries(numbers)) gl.uniform1f(at(n), read());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (seen++ > 8 && dt > 0.032) slow++;
    if (slow > 12 && k > 0.35) { k *= 0.7; slow = 0; seen = 0; size(); }
  });
  new ResizeObserver(() => { size(); run.wake(); }).observe(canvas);
  return run;
}
