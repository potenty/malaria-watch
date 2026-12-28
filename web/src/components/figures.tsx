"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Scroll-revealed figures for the landing page.
 *
 * Each figure animates exactly once, on entry, and never re-animates on
 * scroll-back. Three rules hold everywhere in this file:
 *
 *  1. The server renders the FINAL state. Nothing is hidden from a reader
 *     without JavaScript, and nothing depends on an effect to become legible.
 *  2. prefers-reduced-motion renders the final state with no animation at all —
 *     not a faster animation, none.
 *  3. If the element is already in view when the effect runs, it is shown
 *     immediately rather than animated, so nothing flashes above the fold.
 *
 * No parallax, no pinning, no scroll-jacking: the page scrolls normally and the
 * observer only reads position, never writes it.
 */

type Entry = "pending" | "animate" | "done";

/**
 * Returns a ref and the entry state. "pending" means the server markup is on
 * screen untouched; "animate" means run the entry animation now; "done" means
 * show the final state with no transition.
 */
function useEntry<T extends HTMLElement>(): [React.RefObject<T | null>, Entry] {
  const ref = useRef<T>(null);

  // "done" is the initial state deliberately: the server renders the finished
  // figure, and only a client that has decided to animate hides it first.
  const [entry, setEntry] = useState<Entry>("done");

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let observer: IntersectionObserver | undefined;

    // The decision is deferred a frame so it reads a laid-out box, and so no
    // state is set synchronously inside the effect body.
    const frame = requestAnimationFrame(() => {
      if (
        typeof IntersectionObserver === "undefined" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        return; // Final state, no animation.
      }

      // Already on screen: do not animate into a state the reader can see.
      const box = node.getBoundingClientRect();
      if (box.top < window.innerHeight * 0.92 && box.bottom > 0) return;

      setEntry("pending");
      observer = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) {
              setEntry("animate");
              observer?.disconnect();
            }
          }
        },
        { rootMargin: "0px 0px -10% 0px", threshold: 0.12 },
      );
      observer.observe(node);
    });

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, []);

  return [ref, entry];
}

const EASE = (t: number) => 1 - Math.pow(1 - t, 3);

function format(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

/* ===================================================================== */
/* Count-up                                                              */
/* ===================================================================== */

/**
 * A number that counts up from zero on entry.
 *
 * The final value is in the server markup; the effect only rewrites
 * textContent, so counting never re-renders React.
 */
export function CountUp({
  value,
  duration = 1100,
  className = "",
}: {
  value: number;
  duration?: number;
  className?: string;
}) {
  const [ref, entry] = useEntry<HTMLSpanElement>();
  const spanRef = ref;

  useEffect(() => {
    const node = spanRef.current;
    if (!node) return;

    if (entry === "pending") {
      // Below the fold and about to animate: start from zero.
      node.textContent = "0";
      return;
    }
    if (entry === "done") {
      node.textContent = format(value);
      return;
    }

    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      node.textContent = format(value * EASE(t));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [entry, value, duration, spanRef]);

  return (
    <span ref={spanRef} className={className}>
      {format(value)}
    </span>
  );
}

/* ===================================================================== */
/* Dot grid                                                              */
/* ===================================================================== */

/**
 * One dot per region: the proportion made visible instead of asserted.
 *
 * Dimmed dots are regions whose prevalence cannot be estimated. They are drawn
 * in the neutral unresolved slate, never on the signal ramp, because a blind
 * spot is not a low-risk finding.
 */
export function RegionDotGrid({
  total,
  dimmed,
  litLabel,
  dimmedLabel,
  columns = 29,
}: {
  total: number;
  dimmed: number;
  litLabel: string;
  dimmedLabel: string;
  columns?: number;
}) {
  const [ref, entry] = useEntry<HTMLDivElement>();
  const lit = total - dimmed;
  const shown = entry !== "pending";
  const animate = entry === "animate";

  return (
    <div ref={ref}>
      <div
        className="grid gap-[3px] sm:gap-1"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        role="img"
        aria-label={`${total} regions: ${lit} ${litLabel}, ${dimmed} ${dimmedLabel}.`}
      >
        {Array.from({ length: total }, (_, i) => {
          const isLit = i < lit;
          return (
            <span
              key={i}
              aria-hidden
              className="aspect-square w-full rounded-full"
              style={{
                background: isLit ? "var(--accent)" : "var(--unresolved)",
                boxShadow: isLit
                  ? "0 0 4px rgba(45, 212, 191, 0.45)"
                  : undefined,
                opacity: shown ? (isLit ? 0.95 : 1) : 0,
                transform: shown ? "none" : "scale(0.4)",
                transition: animate
                  ? `opacity 260ms linear ${i * 3.2}ms, transform 260ms cubic-bezier(0.2,0,0.2,1) ${i * 3.2}ms`
                  : undefined,
              }}
            />
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
        <Key colour="var(--accent)" glow>
          <span className="numeric text-ink">{format(lit)}</span> {litLabel}
        </Key>
        <Key colour="var(--unresolved)">
          <span className="numeric text-ink">{format(dimmed)}</span>{" "}
          {dimmedLabel}
        </Key>
      </div>
    </div>
  );
}

function Key({
  colour,
  glow = false,
  children,
}: {
  colour: string;
  glow?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span className="flex items-center gap-2 text-[11.5px] text-ink-dim">
      <span
        aria-hidden
        className="h-2 w-2 shrink-0 rounded-full"
        style={{
          background: colour,
          boxShadow: glow ? "0 0 5px rgba(45, 212, 191, 0.5)" : undefined,
        }}
      />
      {children}
    </span>
  );
}

/* ===================================================================== */
/* Two-stream Euler diagram                                              */
/* ===================================================================== */

/** Area of the lens where two circles overlap. */
function lensArea(d: number, rA: number, rB: number): number {
  if (d >= rA + rB) return 0;
  if (d <= Math.abs(rA - rB)) return Math.PI * Math.min(rA, rB) ** 2;
  const a = rA * rA * Math.acos((d * d + rA * rA - rB * rB) / (2 * d * rA));
  const b = rB * rB * Math.acos((d * d + rB * rB - rA * rA) / (2 * d * rB));
  const c =
    0.5 *
    Math.sqrt(
      (-d + rA + rB) * (d + rA - rB) * (d - rA + rB) * (d + rA + rB),
    );
  return a + b - c;
}

/** The centre distance whose lens area is exactly `target`. */
function solveDistance(target: number, rA: number, rB: number): number {
  let lo = Math.abs(rA - rB);
  let hi = rA + rB;
  for (let i = 0; i < 64; i += 1) {
    const mid = (lo + hi) / 2;
    if (lensArea(mid, rA, rB) > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Deterministic scatter in the margin band, outside both circles and clear of
 * the label's box. Seeded so the server and the client place the same marks.
 */
function scatter(
  count: number,
  bounds: { w: number; h: number },
  circles: { cx: number; cy: number; r: number }[],
  exclude: { x1: number; y1: number },
): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  let seed = 20240927;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  let guard = 0;
  while (points.length < count && guard < 40000) {
    guard += 1;
    const x = rand() * bounds.w;
    const y = rand() * bounds.h;
    if (x < exclude.x1 && y < exclude.y1) continue;
    const clear = circles.every(
      (c) => Math.hypot(x - c.cx, y - c.cy) > c.r + 0.7,
    );
    if (!clear) continue;
    const spread = points.every((p) => Math.hypot(x - p.x, y - p.y) > 0.9);
    if (!spread) continue;
    points.push({ x, y });
  }
  return points;
}

/**
 * The two surveillance streams as an area-scaled Euler diagram.
 *
 * Circle area is proportional to region count and the centre distance is solved
 * so the drawn lens area equals the real intersection — the overlap is measured,
 * not drawn to taste. Encoding matches the map: a teal fill means a prevalence
 * survey reaches the region, the dot overlay means genomic sampling does.
 */
export function StreamOverlap({
  surveyed,
  sequenced,
  both,
  neither,
}: {
  surveyed: number;
  sequenced: number;
  both: number;
  neither: number;
}) {
  const [ref, entry] = useEntry<HTMLDivElement>();
  const shown = entry !== "pending";
  const animate = entry === "animate";

  const rA = Math.sqrt(surveyed / Math.PI);
  const rB = Math.sqrt(sequenced / Math.PI);
  const d = solveDistance(both, rA, rB);

  // The margin band holds the "neither stream" marks. It is wider than it is
  // tall so the figure stays a readable landscape block rather than a square.
  const R = Math.max(rA, rB);
  const w = d + rA + rB + R * 2;
  const h = R * 2 + R * 0.84;
  const cy = h / 2;
  const cxA = R + rA;
  const cxB = cxA + d;

  const marks = scatter(
    neither,
    { w, h },
    [
      { cx: cxA, cy, r: rA },
      { cx: cxB, cy, r: rB },
    ],
    { x1: w * 0.22, y1: h * 0.3 },
  );

  // Label anchors, in percent of the viewBox.
  const at = (x: number, y: number) => ({
    left: `${(x / w) * 100}%`,
    top: `${(y / h) * 100}%`,
  });
  const lensMid = (cxA + rA + (cxB - rB)) / 2;

  const grow = (delay: number) => ({
    transition: animate
      ? `r 820ms cubic-bezier(0.2,0,0.2,1) ${delay}ms, opacity 520ms linear ${delay}ms`
      : undefined,
  });

  return (
    <>
    <div
      ref={ref}
      className="relative mx-auto w-full max-w-[860px]"
      style={{ aspectRatio: w / h }}
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="absolute inset-0 h-full w-full overflow-visible"
        role="img"
        aria-label={`${surveyed} regions have a usable prevalence survey and ${sequenced} have genomic sampling, but only ${both} have both. ${neither} regions have neither.`}
      >
        <defs>
          <pattern
            id="genomic-dots"
            width="1.5"
            height="1.5"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="0.75" cy="0.75" r="0.22" fill="rgba(226,232,240,0.5)" />
          </pattern>
        </defs>

        {/* Neither stream: scattered marks outside both circles. */}
        <g>
          {marks.map((p, i) => (
            <circle
              key={i}
              cx={p.x}
              cy={p.y}
              r={shown ? 0.3 : 0}
              fill="var(--unresolved)"
              opacity={shown ? 1 : 0}
              style={{
                transition: animate
                  ? `r 300ms ease-out ${900 + i * 16}ms, opacity 300ms linear ${900 + i * 16}ms`
                  : undefined,
              }}
            />
          ))}
        </g>

        {/* Prevalence surveys: teal fill. */}
        <circle
          cx={cxA}
          cy={cy}
          r={shown ? rA : 0}
          fill="rgba(45,212,191,0.17)"
          stroke="rgba(45,212,191,0.6)"
          strokeWidth={0.12}
          opacity={shown ? 1 : 0}
          style={grow(0)}
        />
        {/* Genomic sampling: dot overlay, drawn over the fill so the lens
            carries both marks, exactly as the map renders both_streams. */}
        <circle
          cx={cxB}
          cy={cy}
          r={shown ? rB : 0}
          fill="url(#genomic-dots)"
          stroke="rgba(148,163,184,0.6)"
          strokeWidth={0.12}
          opacity={shown ? 1 : 0}
          style={grow(140)}
        />
      </svg>

      {/* Labels sit in HTML above the SVG so they wear real type styles. */}
      <ZoneLabel
        style={at(cxA - rA * 0.46, cy)}
        count={surveyed - both}
        name="Surveyed, no genomics"
        line="Prevalence measured; nothing sequenced"
        shown={shown}
        animate={animate}
        delay={420}
      />
      <ZoneLabel
        style={at(lensMid, cy)}
        count={both}
        name="Both streams"
        line="The only regions seen by both"
        shown={shown}
        animate={animate}
        delay={560}
        emphasis
      />
      <ZoneLabel
        style={at(cxB + rB * 0.46, cy)}
        count={sequenced - both}
        name="Sequenced, never surveyed"
        line="Parasites sampled; prevalence unknown"
        shown={shown}
        animate={animate}
        delay={700}
      />
      <ZoneLabel
        style={at(w * 0.085, h * 0.12)}
        count={neither}
        name="Neither stream"
        line="Unmeasured — not low risk"
        shown={shown}
        animate={animate}
        delay={960}
        muted
      />
    </div>
    <OverlapKey
      surveyed={surveyed}
      sequenced={sequenced}
      both={both}
      neither={neither}
    />
    </>
  );
}

/** The zone key, for widths where the names cannot sit inside the figure. */
function OverlapKey({
  surveyed,
  sequenced,
  both,
  neither,
}: {
  surveyed: number;
  sequenced: number;
  both: number;
  neither: number;
}) {
  const rows: [number, string][] = [
    [surveyed - both, "Surveyed, no genomics"],
    [both, "Both streams"],
    [sequenced - both, "Sequenced, never surveyed"],
    [neither, "Neither stream — unmeasured, not low risk"],
  ];
  return (
    <ul className="mt-3 flex flex-col gap-1 sm:hidden">
      {rows.map(([count, label]) => (
        <li key={label} className="flex items-baseline gap-2 text-[11px]">
          <span className="numeric w-[3ch] shrink-0 text-right text-ink">
            {format(count)}
          </span>
          <span className="text-ink-dim">{label}</span>
        </li>
      ))}
    </ul>
  );
}

function ZoneLabel({
  style,
  count,
  name,
  line,
  shown,
  animate,
  delay,
  emphasis = false,
  muted = false,
}: {
  style: React.CSSProperties;
  count: number;
  name: string;
  line: string;
  shown: boolean;
  animate: boolean;
  delay: number;
  emphasis?: boolean;
  muted?: boolean;
}) {
  return (
    <div
      className="pointer-events-none absolute w-[9ch] -translate-x-1/2 -translate-y-1/2 text-center sm:w-[15ch]"
      style={{
        ...style,
        opacity: shown ? 1 : 0,
        transition: animate
          ? `opacity 420ms linear ${delay}ms, transform 420ms cubic-bezier(0.2,0,0.2,1) ${delay}ms`
          : undefined,
      }}
    >
      <div
        className={`numeric leading-none ${
          emphasis
            ? "text-[20px] text-accent sm:text-[34px]"
            : muted
              ? "text-[15px] text-ink-dim sm:text-[22px]"
              : "text-[16px] text-ink sm:text-[26px]"
        }`}
      >
        {format(count)}
      </div>
      {/* Below sm the four zones are too close for an in-figure name; the
          key beneath carries them instead. */}
      <div className="mt-1 hidden text-[9px] leading-tight font-medium text-ink sm:block sm:text-[11.5px]">
        {name}
      </div>
      <div className="mt-0.5 hidden text-[10px] leading-tight text-ink-muted sm:block">
        {line}
      </div>
    </div>
  );
}

/* ===================================================================== */
/* Strategy comparison bars                                              */
/* ===================================================================== */

export interface StrategyBar {
  label: string;
  value: number;
  tone: "worse" | "better";
  note: string;
}

/**
 * Two error rates as a length comparison, with the paired difference and its
 * interval drawn beneath.
 *
 * Longer is worse. Colour stays off the amber-red signal ramp, which this
 * product reserves for credible evidence above threshold; identity is carried
 * by the name beside each bar, never by colour alone.
 */
export function StrategyBars({
  bars,
  difference,
  axisMax,
  caption,
}: {
  bars: StrategyBar[];
  difference?: { mean: number; lower: number; upper: number; label: string };
  axisMax: number;
  caption: string;
}) {
  const [ref, entry] = useEntry<HTMLDivElement>();
  const shown = entry !== "pending";
  const animate = entry === "animate";

  return (
    <div ref={ref}>
      <div className="flex flex-col gap-3">
        {bars.map((bar, i) => (
          <div key={bar.label}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[12px] text-ink">{bar.label}</span>
              <span
                className={`numeric text-[13px] ${
                  bar.tone === "better" ? "text-accent" : "text-ink-dim"
                }`}
              >
                {bar.value.toFixed(4)}
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full rounded-full bg-panel-sunken">
              <div
                className="h-2 rounded-full"
                style={{
                  background:
                    bar.tone === "better"
                      ? "var(--accent)"
                      : "rgba(148,163,184,0.55)",
                  width: shown ? `${(bar.value / axisMax) * 100}%` : "0%",
                  transition: animate
                    ? `width 760ms cubic-bezier(0.2,0,0.2,1) ${i * 130}ms`
                    : undefined,
                }}
              />
            </div>
            <p className="mt-1 text-[10.5px] leading-snug text-ink-muted">
              {bar.note}
            </p>
          </div>
        ))}
      </div>

      {difference && (
        <div className="mt-4 border-t border-hairline pt-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="label text-ink-dim">{difference.label}</span>
            <span className="numeric text-[12px] text-ink">
              {difference.mean >= 0 ? "+" : ""}
              {difference.mean.toFixed(4)}{" "}
              <span className="text-ink-muted">
                [{difference.lower.toFixed(4)}, {difference.upper.toFixed(4)}]
              </span>
            </span>
          </div>
          <DifferenceAxis
            {...difference}
            shown={shown}
            animate={animate}
          />
        </div>
      )}

      <p className="mt-2.5 text-[10.5px] leading-snug text-ink-muted">
        {caption}
      </p>
    </div>
  );
}

/**
 * The paired difference on an axis through zero. The point is whether the
 * interval clears zero, so zero is drawn, labelled and never cropped out.
 */
function DifferenceAxis({
  mean,
  lower,
  upper,
  shown,
  animate,
}: {
  mean: number;
  lower: number;
  upper: number;
  shown: boolean;
  animate: boolean;
}) {
  const span = Math.max(Math.abs(lower), Math.abs(upper), Math.abs(mean)) * 1.3;
  const lo = -span;
  const hi = span;
  const place = (v: number) => ((v - lo) / (hi - lo)) * 100;

  return (
    <div className="mt-2">
      <div className="relative h-7">
        {/* Axis */}
        <div className="absolute top-1/2 right-0 left-0 h-px bg-hairline" />
        {/* Zero */}
        <div
          className="absolute top-1 bottom-1 w-px bg-hairline-strong"
          style={{ left: `${place(0)}%` }}
        />
        {/* Interval */}
        <div
          className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-accent/35"
          style={{
            left: `${place(lower)}%`,
            width: shown ? `${place(upper) - place(lower)}%` : "0%",
            transition: animate
              ? "width 620ms cubic-bezier(0.2,0,0.2,1) 420ms"
              : undefined,
          }}
        />
        {/* Point estimate */}
        <div
          className="absolute top-1/2 h-3 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent"
          style={{
            left: `${place(mean)}%`,
            opacity: shown ? 1 : 0,
            transition: animate ? "opacity 300ms linear 900ms" : undefined,
          }}
        />
      </div>
      <div className="flex justify-between text-[10px] text-ink-muted">
        <span className="numeric">{lo.toFixed(3)}</span>
        <span>0 — no difference</span>
        <span className="numeric">+{hi.toFixed(3)}</span>
      </div>
    </div>
  );
}
