"use client";

import { useEffect, useRef } from "react";
import { Mesh, Program, Renderer, Triangle } from "ogl";

// Light rays from the top of the screen, tinted with the playing song's cover color: the
// background visualizer. Adapted from the LightRays component (WebGL via ogl): it stays put
// (no mouse following), drifts slowly when paused, and only draws while it's on screen.

type Props = {
  /** The rays' color, e.g. the cover's main color. Changes fade over about a second. */
  color: string;
  /** Music is playing: livelier rays. */
  active: boolean;
  /** Stop drawing (e.g. something covers it). */
  paused?: boolean;
  className?: string;
};

const hexToRgb = (hex: string): [number, number, number] => {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [1, 1, 1];
};

const VERT = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform float iTime;
uniform vec2 iResolution;
uniform vec2 rayPos;
uniform vec3 raysColor;
uniform float raysSpeed;
uniform float pulse;

float noise(vec2 st) { return fract(sin(dot(st, vec2(12.9898, 78.233))) * 43758.5453123); }

float rayStrength(vec2 source, vec2 dir, vec2 coord, float seedA, float seedB, float speed) {
  vec2 toCoord = coord - source;
  float cosAngle = dot(normalize(toCoord), dir) + 0.05 * sin(iTime * 1.5 + length(toCoord) * 0.005);
  float spread = pow(max(cosAngle, 0.0), 1.0 / 1.1);
  float dist = length(toCoord);
  float maxDist = max(iResolution.x, iResolution.y) * 1.8;
  float falloff = clamp((maxDist - dist) / maxDist, 0.0, 1.0);
  float base = clamp(
    (0.5 + 0.2 * sin(cosAngle * seedA + iTime * speed)) + (0.3 + 0.2 * cos(-cosAngle * seedB + iTime * speed * 0.8)),
    0.0, 1.0);
  return base * falloff * spread;
}

void main() {
  vec2 coord = gl_FragCoord.xy;
  vec2 dir = vec2(0.0, -1.0);
  float r1 = rayStrength(rayPos, dir, coord, 45.2, 31.4, 0.8 * raysSpeed);
  float r2 = rayStrength(rayPos, dir, coord, 28.5, 19.8, 1.2 * raysSpeed);
  float r3 = rayStrength(rayPos, dir, coord, 12.1, 56.2, 0.5 * raysSpeed);
  float c = pow(r1 * 0.4 + r2 * 0.4 + r3 * 0.2, 0.7) * 1.5 * pulse;
  vec3 col = raysColor * c * (0.97 + 0.03 * noise(coord * 0.01 + iTime * 0.05));
  gl_FragColor = vec4(col, c);
}
`;

export default function LightRays({ color, active, paused = false, className = "" }: Props) {
  const box = useRef<HTMLDivElement>(null);
  // Read by the draw loop, so changing them never rebuilds the WebGL scene.
  const target = useRef(hexToRgb(color));
  target.current = hexToRgb(color);
  const live = useRef(active);
  live.current = active;
  const stopped = useRef(paused);
  stopped.current = paused;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let renderer: Renderer;
    try {
      renderer = new Renderer({ dpr: Math.min(window.devicePixelRatio, 1.5), alpha: true, premultipliedAlpha: false });
    } catch {
      return; // no WebGL: the plain background stays
    }
    const gl = renderer.gl;
    gl.canvas.style.width = "100%";
    gl.canvas.style.height = "100%";
    gl.canvas.style.display = "block";
    el.appendChild(gl.canvas);

    const rgb = [...target.current] as [number, number, number];
    const uniforms = {
      iTime: { value: 0 },
      iResolution: { value: [1, 1] },
      rayPos: { value: [0, 0] },
      raysColor: { value: rgb },
      raysSpeed: { value: 1 },
      pulse: { value: 1 },
    };
    const program = new Program(gl, { vertex: VERT, fragment: FRAG, uniforms, transparent: true });
    const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });

    const place = () => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      const w = el.clientWidth * renderer.dpr;
      const h = el.clientHeight * renderer.dpr;
      uniforms.iResolution.value = [w, h];
      uniforms.rayPos.value = [0.5 * w, 1.2 * h]; // just above the top edge (GL's y points up)
    };
    const resize = new ResizeObserver(place);
    resize.observe(el);
    place();

    // Draw only while visible on screen and in a visible tab.
    let onScreen = true;
    const seen = new IntersectionObserver(([e]) => (onScreen = e.isIntersecting));
    seen.observe(el);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let raf = 0;
    let clock = 0;
    let last = performance.now();
    let speed = live.current ? 1 : 0.25;
    let glow = live.current ? 1 : 0.7;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (stopped.current || !onScreen || document.hidden) return;
      // Ease toward the new song's color and the playing/paused mood.
      const k = 1 - Math.exp(-dt * 3);
      for (let i = 0; i < 3; i++) rgb[i] += (target.current[i] - rgb[i]) * k;
      speed += ((live.current ? 1 : 0.25) - speed) * k;
      glow += ((live.current ? 1 : 0.7) - glow) * k;
      clock += still ? 0 : dt * speed;
      uniforms.iTime.value = clock;
      uniforms.raysSpeed.value = 1.4;
      uniforms.pulse.value = glow * (live.current && !still ? 0.92 + 0.08 * Math.sin(clock * 3.2) : 1);
      renderer.render({ scene: mesh });
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      seen.disconnect();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      gl.canvas.remove();
    };
  }, []);

  return <div ref={box} aria-hidden className={`pointer-events-none overflow-hidden ${className}`} />;
}
