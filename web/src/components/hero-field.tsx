"use client";

import { useEffect, useRef } from "react";

/**
 * The hero's field: an abstract dark-ground microscopy view of drifting
 * erythrocyte shapes. A minority carry a faint ring-stage form. Where the
 * pointer passes, nearby cells briefly reveal rings that were not visible a
 * moment earlier.
 *
 * The interaction IS the argument: the parasites were always in the field, and
 * only looking there revealed them. That is what "where is malaria invisible?"
 * means, so the field demonstrates the headline rather than decorating it.
 *
 * Colour discipline. Amber-to-red is reserved across this product for credible
 * evidence above threshold, so the cells are cool and desaturated slate-teal.
 * Only a revealed ring carries warmth, briefly and at low saturation; a field
 * of red cells would read as a map of danger.
 *
 * Performance contract, unchanged from the previous field:
 *  - prefers-reduced-motion renders exactly one frame and never loops.
 *  - The loop suspends while the tab is hidden.
 *  - Device pixel ratio is capped.
 *  - All work happens in an effect, so this never blocks first paint.
 */

const VERT = `#version 100
attribute vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
`;

/* One hash per cell id drives position, drift, size and whether it is
   parasitised, so the field is deterministic and needs no CPU-side state. */
const FRAG = `#version 100
precision highp float;

uniform vec2  u_resolution;
uniform float u_time;
uniform vec2  u_mouse;
uniform float u_reveal;   // 0 when the pointer has never moved

float hash11(float n) { return fract(sin(n) * 43758.5453123); }
vec2  hash21(float n) {
  return fract(sin(vec2(n, n + 1.7)) * vec2(43758.5453123, 22578.1459123));
}

// Soft-edged disc.
float disc(vec2 p, float r, float soft) {
  return 1.0 - smoothstep(r - soft, r + soft, length(p));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);
  float aspect = u_resolution.x / u_resolution.y;

  vec3 col = vec3(0.020, 0.031, 0.055);           // dark ground
  float ringGlow = 0.0;                            // accumulated warm reveal

  // Slow global drift, as though the slide were moving under the objective.
  float t = u_time * 0.016;

  const int COUNT = 58;
  for (int i = 0; i < COUNT; i++) {
    float fi = float(i);
    vec2 seed = hash21(fi * 13.37);

    // Drift: wraps in x, gentle sinusoidal sway in y.
    float speed = 0.35 + 0.65 * hash11(fi * 3.1);
    float x = fract(seed.x + t * speed * 0.55) * 2.2 - 1.1;
    float y = (seed.y * 2.0 - 1.0) * 0.62
            + 0.045 * sin(u_time * 0.11 * speed + fi);
    vec2 centre = vec2(x * aspect * 0.92, y);

    vec2 d = uv - centre;
    float r = 0.052 + 0.040 * hash11(fi * 7.7);

    // Cheap rejection: skip cells far from this fragment.
    if (dot(d, d) > (r + 0.03) * (r + 0.03)) continue;

    // Erythrocyte: disc with a dimmed centre, the biconcave read.
    float body = disc(d, r, 0.016);
    float centreDip = disc(d, r * 0.52, 0.030);
    float shape = body * (1.0 - 0.45 * centreDip);

    // Cool, desaturated. Slight per-cell variation so it is not a stamp.
    vec3 cellCool = mix(vec3(0.118, 0.196, 0.247),
                        vec3(0.157, 0.251, 0.275),
                        hash11(fi * 2.3));
    col += cellCool * shape * 0.80;

    // A rim, which is what actually reads as a cell rather than a dot.
    float rim = disc(d, r, 0.014) - disc(d, r - 0.009, 0.014);
    col += vec3(0.192, 0.337, 0.361) * max(rim, 0.0) * 0.30;

    // A minority are parasitised: roughly one in four.
    float parasitised = step(0.66, hash11(fi * 91.3));
    if (parasitised < 0.5) continue;

    // Ring-stage form: a small annulus, offset toward the cell margin.
    vec2 ringOffset = (hash21(fi * 41.9) * 2.0 - 1.0) * r * 0.40;
    vec2 rd = d - ringOffset;
    float rr = r * 0.38;
    float ring = max(disc(rd, rr, 0.010) - disc(rd, rr * 0.46, 0.010), 0.0);

    // Baseline visibility: faint, so most rings read as "something is there"
    // rather than as a finding.
    float visible = 0.14;

    // Reveal: cells near the pointer surface their ring. The falloff is wide
    // enough to catch a few cells at once, and squared so the edge is soft.
    float prox = 1.0 - smoothstep(0.0, 0.46, length(centre - u_mouse));
    visible += u_reveal * prox * 2.60;

    ringGlow += ring * visible;

    // A faint bloom around a revealed ring, so the reveal reads at a glance
    // and not only to someone hunting for a two-pixel annulus.
    float bloom = max(disc(rd, rr * 2.3, 0.045) - disc(rd, rr, 0.020), 0.0);
    ringGlow += bloom * u_reveal * prox * 0.55;
  }

  // Revealed rings are the one warm element, kept low-saturation and well
  // short of the signal ramp's amber.
  vec3 ringCool = vec3(0.325, 0.498, 0.541);
  vec3 ringWarm = vec3(0.839, 0.682, 0.447);
  // The clamp is a legibility ceiling, not a taste call: a fully revealed ring
  // behind the headline must not push white text below 4.5:1. Swept against
  // measured contrast -- 0.95 keeps the reveal at full strength and lands at
  // 5.37:1 under the mid scrim; the previous 1.6 measured 3.32:1 and failed.
  col += mix(ringCool, ringWarm, clamp(ringGlow * 1.15, 0.0, 1.0))
       * clamp(ringGlow, 0.0, 0.95) * 0.85;

  // Objective vignette, so the headline always has a quiet ground.
  float vig = 1.0 - 0.50 * smoothstep(0.40, 1.30, length(uv * vec2(1.0, 1.22)));
  col *= vig;

  // Ordered dither: kills banding across the large dark ground.
  float dz = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  col += (dz - 0.5) / 255.0;

  gl_FragColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function HeroField() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl =
      (canvas.getContext("webgl", {
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        powerPreference: "low-power",
      }) as WebGLRenderingContext | null) ??
      (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);

    // No WebGL: the CSS ground underneath stands in.
    if (!gl) return;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const program = gl.createProgram();
    if (!vs || !fs || !program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    const loc = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const uResolution = gl.getUniformLocation(program, "u_resolution");
    const uTime = gl.getUniformLocation(program, "u_time");
    const uMouse = gl.getUniformLocation(program, "u_mouse");
    const uReveal = gl.getUniformLocation(program, "u_reveal");

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    const target = { x: 0, y: 0 };
    const eased = { x: 0, y: 0 };
    // Ramps in on first pointer move and decays when the pointer rests, so the
    // reveal reads as an act of looking rather than a permanent spotlight.
    let reveal = 0;
    let revealTarget = 0;
    let lastMove = 0;

    let width = 0;
    let height = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.floor(canvas.clientWidth * dpr);
      const h = Math.floor(canvas.clientHeight * dpr);
      if (w === width && h === height) return;
      width = w;
      height = h;
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uResolution, w, h);
    };

    const onPointer = (event: PointerEvent) => {
      const scale = Math.min(canvas.clientWidth, canvas.clientHeight) || 1;
      target.x = (event.clientX - canvas.clientWidth / 2) / scale;
      target.y = (canvas.clientHeight / 2 - event.clientY) / scale;
      revealTarget = 1;
      lastMove = performance.now();
    };

    let frame = 0;
    let running = false;
    let startedAt = performance.now();

    const draw = (elapsed: number, now: number) => {
      resize();
      eased.x += (target.x - eased.x) * 0.06;
      eased.y += (target.y - eased.y) * 0.06;

      // Fade the reveal out after the pointer has been still for a moment.
      if (revealTarget > 0 && now - lastMove > 900) revealTarget = 0.35;
      reveal += (revealTarget - reveal) * 0.05;

      gl.uniform2f(uMouse, eased.x, eased.y);
      gl.uniform1f(uReveal, reveal);
      gl.uniform1f(uTime, elapsed);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const loop = (now: number) => {
      if (!running) return;
      draw((now - startedAt) / 1000, now);
      frame = requestAnimationFrame(loop);
    };

    const start = () => {
      if (running || reduced.matches) return;
      running = true;
      startedAt = performance.now() - 4000;
      frame = requestAnimationFrame(loop);
    };

    const stop = () => {
      running = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };

    // One static frame first: correct under reduced motion, and it means cells
    // are on screen even if the loop never starts.
    resize();
    draw(4, performance.now());

    const onVisibility = () => (document.hidden ? stop() : start());
    const onReducedChange = () => {
      stop();
      resize();
      draw(4, performance.now());
      if (!reduced.matches && !document.hidden) start();
    };

    if (!reduced.matches) {
      start();
      window.addEventListener("pointermove", onPointer, { passive: true });
    }
    window.addEventListener("resize", resize, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    reduced.addEventListener("change", onReducedChange);

    return () => {
      stop();
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
      reduced.removeEventListener("change", onReducedChange);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buffer);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 h-full w-full"
    />
  );
}
