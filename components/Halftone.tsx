"use client";

import { useEffect, useRef } from "react";

// The sign-in background: a halftone field in the logo's green and pink. The screen is cut into a 34-cell lattice across;
// a slowly drifting, domain-warped fbm is sampled once at each cell's centre and sets the dot
// radius for that whole cell. The pointer (or a touch) raises a smoothed intensity so the dots
// swell under it and settle when it leaves. Reduced motion draws one still frame. Without WebGL
// the fallback (children) shows instead.

const VERT = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

// Shared preamble: hashed value noise, six-octave fbm, two-level domain warp.
const PREAMBLE = `
precision highp float;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) {
    v += amp * vnoise(p);
    p = m * p;
    amp *= 0.5;
  }
  return v;
}
vec2 warp(vec2 p, float t) {
  vec2 q = vec2(fbm(p + vec2(0.0, t * 0.05)), fbm(p + vec2(5.2, 1.3) - t * 0.04));
  vec2 r = vec2(fbm(p + 4.0 * q + vec2(1.7, 9.2) + t * 0.06), fbm(p + 4.0 * q + vec2(8.3, 2.8) - t * 0.05));
  return p + 2.0 * r;
}
`;

const FRAG = `${PREAMBLE}
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPointer;
uniform float uIntensity;

// The app logo's colors: Spotify green and Apple Music pink dots on black.
const vec3 GROUND = vec3(0.0);                          // #000000
const vec3 GREEN = vec3(30.0, 215.0, 96.0) / 255.0;    // #1ED760
const vec3 PINK = vec3(250.0, 45.0, 72.0) / 255.0;     // #FA2D48

void main() {
  vec2 frag = gl_FragCoord.xy;
  float cell = uRes.x / 34.0;
  vec2 centre = (floor(frag / cell) + 0.5) * cell;

  // One fbm sample per cell, at its centre.
  vec2 p = centre / uRes.y * 1.6;
  float field = fbm(warp(p, uTime));

  // Which color each cell takes: a broad, slow field, so green and pink form large regions.
  float hue = step(0.5, fbm(centre / uRes.y * 0.7 + vec2(3.1 + uTime * 0.03, 7.4)));

  // Stronger under the pointer.
  float d = distance(centre, uPointer * uRes);
  float sigma = uRes.y * 0.2;
  float near = exp(-d * d / (2.0 * sigma * sigma)) * uIntensity;

  float v = clamp(smoothstep(0.32, 0.82, field) + near * 0.45, 0.0, 1.0);
  float radius = v * 0.46 * cell;
  float edge = 1.0 - smoothstep(radius - 0.75, radius + 0.75, length(frag - centre));

  vec3 ink = mix(GREEN, PINK, hue);
  vec3 col = mix(GROUND, ink, edge * (0.55 + 0.35 * near));
  gl_FragColor = vec4(col, 1.0);
}
`;

export default function Halftone({ className = "", children }: { className?: string; children?: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fallback = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const gl = el.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
    const showFallback = () => {
      el.style.display = "none";
      if (fallback.current) fallback.current.hidden = false;
    };
    if (!gl) return showFallback();

    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = shader(gl.VERTEX_SHADER, VERT);
    const fs = shader(gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram()!;
    if (!vs || !fs) return showFallback();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return showFallback();
    gl.useProgram(prog);

    // One triangle that covers the screen.
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(prog, "position");
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uPointer = gl.getUniformLocation(prog, "uPointer");
    const uIntensity = gl.getUniformLocation(prog, "uIntensity");

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = () => {
      el.width = Math.round(el.clientWidth * dpr);
      el.height = Math.round(el.clientHeight * dpr);
      gl.viewport(0, 0, el.width, el.height);
      gl.uniform2f(uRes, el.width, el.height);
    };
    size();

    // Pointer: where it is (0..1, GL's y up) and a smoothed intensity that rises while it moves.
    const pointer = { x: 0.5, y: 0.5, want: 0, now: 0 };
    let idle: ReturnType<typeof setTimeout> | undefined;
    const move = (x: number, y: number) => {
      pointer.x = x / window.innerWidth;
      pointer.y = 1 - y / window.innerHeight;
      pointer.want = 1;
      clearTimeout(idle);
      idle = setTimeout(() => (pointer.want = 0), 1200);
    };
    const onMouse = (e: PointerEvent) => move(e.clientX, e.clientY);
    const onLeave = () => (pointer.want = 0);
    window.addEventListener("pointermove", onMouse, { passive: true });
    window.addEventListener("pointerdown", onMouse, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = (t: number) => {
      gl.uniform1f(uTime, t);
      gl.uniform2f(uPointer, pointer.x, pointer.y);
      gl.uniform1f(uIntensity, pointer.now);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    let raf = 0;
    let last = performance.now();
    let clock = 12; // start mid-drift, so the first frame already has shape
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (document.hidden) return;
      clock += dt;
      pointer.now += (pointer.want - pointer.now) * (1 - Math.exp(-dt * (pointer.want ? 6 : 1.5)));
      draw(clock);
    };
    const resize = new ResizeObserver(() => {
      size();
      if (still) draw(clock);
    });
    resize.observe(el);
    if (still) draw(clock);
    else raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(idle);
      resize.disconnect();
      window.removeEventListener("pointermove", onMouse);
      window.removeEventListener("pointerdown", onMouse);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);

  return (
    <div aria-hidden className={`pointer-events-none fixed inset-0 bg-black ${className}`}>
      {/* Shown only when WebGL isn't available. */}
      <div ref={fallback} hidden className="absolute inset-0">
        {children}
      </div>
      <canvas ref={canvas} className="absolute inset-0 block h-full w-full" />
    </div>
  );
}
