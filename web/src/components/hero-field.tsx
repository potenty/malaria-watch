"use client";

import { useEffect, useRef } from "react";

/**
 * The hero's animated field: domain-warped noise shaded as thin-film
 * interference, with the pointer warping the field.
 *
 * Deliberately NOT on the signal ramp. The amber-to-red ramp means "credible
 * evidence above threshold" everywhere else in this product, so a decorative
 * surface must not borrow it — a moving red field behind the headline would
 * read as a map of danger. This stays in teal, cyan, indigo and violet.
 *
 * Performance contract:
 *  - prefers-reduced-motion renders exactly one frame and stops.
 *  - The loop is suspended while the tab is hidden.
 *  - Device pixel ratio is capped; this is a soft gradient, not line art.
 *  - Mounted client-side only, so it never blocks first paint.
 */

const VERT = `#version 100
attribute vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
`;

const FRAG = `#version 100
precision highp float;

uniform vec2  u_resolution;
uniform float u_time;
uniform vec2  u_mouse;

// Value noise and fbm. Cheap, smooth, and enough for a warped field.
vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(dot(hash2(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0)),
        dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
    mix(dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)),
        dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x),
    u.y);
}

float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}

/* Thin-film interference: path difference -> phase -> per-channel cosine.
   Each channel peaks at a different thickness, which is what gives the
   oil-on-water shift rather than a plain hue ramp. */
vec3 filmColour(float thickness) {
  vec3 phase = vec3(1.0, 0.82, 0.68);
  vec3 c = 0.5 + 0.5 * cos(6.28318 * (thickness / phase) + vec3(0.0, 2.1, 4.2));
  return c;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);
  float t = u_time * 0.045;

  // Pointer pulls the field toward it, falling off with distance.
  vec2 toMouse = uv - u_mouse;
  float pull = 1.0 / (1.0 + 7.0 * dot(toMouse, toMouse));

  // Two rounds of domain warping.
  vec2 q = vec2(fbm(uv * 1.5 + vec2(0.0, t)),
                fbm(uv * 1.5 + vec2(5.2, 1.3 - t)));
  vec2 warp = uv * 1.8 + 1.7 * q - 0.55 * toMouse * pull;
  vec2 r = vec2(fbm(warp + vec2(1.7, 9.2) + 0.3 * t),
                fbm(warp + vec2(8.3, 2.8) - 0.3 * t));
  float f = fbm(uv * 1.6 + 2.0 * r);

  // Thickness drives the interference colour.
  float thickness = 0.55 + 0.75 * f + 0.45 * length(r) + 0.30 * pull;
  vec3 film = filmColour(thickness);

  // Constrain the result to the product's cool range: no amber, no red.
  vec3 teal   = vec3(0.176, 0.831, 0.749);
  vec3 cyan   = vec3(0.133, 0.827, 0.933);
  vec3 indigo = vec3(0.388, 0.400, 0.945);
  vec3 violet = vec3(0.659, 0.333, 0.969);

  vec3 col = mix(teal, cyan, film.g);
  col = mix(col, indigo, smoothstep(0.25, 0.95, film.b));
  col = mix(col, violet, 0.40 * smoothstep(0.55, 1.0, film.r * film.b));

  // Sink it into the canvas navy: a faint field, not a light show.
  vec3 base = vec3(0.027, 0.043, 0.078);
  float lum = smoothstep(-0.48, 0.52, f) * (0.62 + 0.58 * pull);
  col = base + col * lum;

  // Vignette, so the headline always has a quiet ground.
  float vig = 1.0 - 0.42 * smoothstep(0.42, 1.30, length(uv * vec2(1.0, 1.25)));
  col *= vig;

  // Ordered dither: kills banding across a large flat gradient.
  float d = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  col += (d - 0.5) / 255.0;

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

    // No WebGL: the CSS gradient underneath stands in. Nothing to do.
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

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    // Target and eased pointer position, so the field lags the cursor.
    const target = { x: 0, y: 0 };
    const eased = { x: 0, y: 0 };

    let width = 0;
    let height = 0;

    const resize = () => {
      // Cap DPR: this is a soft gradient, and a retina-resolution fragment
      // shader over a full viewport is the easiest way to lose the frame rate.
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
    };

    let frame = 0;
    let running = false;
    let startedAt = performance.now();

    const draw = (elapsed: number) => {
      resize();
      eased.x += (target.x - eased.x) * 0.045;
      eased.y += (target.y - eased.y) * 0.045;
      gl.uniform2f(uMouse, eased.x, eased.y);
      gl.uniform1f(uTime, elapsed);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const loop = (now: number) => {
      if (!running) return;
      draw((now - startedAt) / 1000);
      frame = requestAnimationFrame(loop);
    };

    const start = () => {
      if (running || reduced.matches) return;
      running = true;
      startedAt = performance.now() - 1000;
      frame = requestAnimationFrame(loop);
    };

    const stop = () => {
      running = false;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };

    // One static frame first: correct under reduced motion, and it means the
    // field is present even if the loop never starts.
    resize();
    draw(0);

    const onVisibility = () => (document.hidden ? stop() : start());
    const onReducedChange = () => {
      stop();
      resize();
      draw(0);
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
