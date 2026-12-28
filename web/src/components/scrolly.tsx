"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The pinned-scroll primitive.
 *
 * A sequence is a tall outer block containing one sticky viewport-height
 * child. Scrolling past the outer block advances the sequence; the sticky
 * child releases on its own when the block ends.
 *
 * Deliberate properties, because pinned scrolling fails badly when it is done
 * carelessly:
 *
 *  - The scroll is NEVER trapped. Nothing here calls preventDefault,
 *    scrollTo, scrollIntoView or wheel capture. Pinning is `position: sticky`
 *    and nothing else, so a fast scroll passes straight through at the
 *    reader's own speed.
 *  - The whole sequence completes within `scrollVh` of scrolling (about one
 *    viewport) and then releases.
 *  - "stacked" is the DEFAULT and the server-rendered mode. Pinning is an
 *    upgrade applied only on a wide viewport with motion allowed, so a phone,
 *    a reduced-motion reader and a reader without JavaScript all get the plain
 *    stacked sequence with every stage visible.
 *  - Discrete stage changes go through React state (at most a handful per
 *    sequence). Continuous progress is written to a ref and read by a canvas
 *    in its own frame loop, so nothing re-renders at 60fps.
 */
export type ScrollyMode = "stacked" | "pinned";

export interface Scrolly {
  /** Callback ref for the outer block. */
  setNode: (node: HTMLDivElement | null) => void;
  mode: ScrollyMode;
  /** Index of the active stage, 0-based. */
  stage: number;
  /** Continuous 0..1 across the whole sequence. Read in a frame loop. */
  progressRef: React.RefObject<number>;
}

const PIN_MIN_WIDTH = 768;
const PIN_MIN_HEIGHT = 640;

export function useScrolly(stageCount: number): Scrolly {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const setNode = useCallback((node: HTMLDivElement | null) => {
    nodeRef.current = node;
  }, []);
  const progressRef = useRef(0);
  const [mode, setMode] = useState<ScrollyMode>("stacked");
  const [stage, setStage] = useState(0);

  // Mode. Deferred a frame so no state is set synchronously in the effect,
  // and re-evaluated when the viewport or the motion preference changes.
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wide = window.matchMedia(
      `(min-width: ${PIN_MIN_WIDTH}px) and (min-height: ${PIN_MIN_HEIGHT}px)`,
    );

    const decide = () => {
      setMode(wide.matches && !motion.matches ? "pinned" : "stacked");
    };
    const frame = requestAnimationFrame(decide);
    motion.addEventListener("change", decide);
    wide.addEventListener("change", decide);
    return () => {
      cancelAnimationFrame(frame);
      motion.removeEventListener("change", decide);
      wide.removeEventListener("change", decide);
    };
  }, []);

  // Progress. Scroll events already coalesce to at most one per frame, so this
  // needs no rAF throttle of its own; it only reads layout and never writes it.
  useEffect(() => {
    if (mode !== "pinned") {
      progressRef.current = 1;
      return;
    }
    const node = nodeRef.current;
    if (!node) return;

    let current = -1;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      const travel = Math.max(1, node.offsetHeight - window.innerHeight);
      const p = Math.min(1, Math.max(0, -rect.top / travel));
      progressRef.current = p;
      const next = Math.min(stageCount - 1, Math.floor(p * stageCount));
      if (next !== current) {
        current = next;
        setStage(next);
      }
    };

    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [mode, stageCount]);

  return { setNode, mode, stage, progressRef };
}

/**
 * The outer block and its sticky viewport. In stacked mode it renders nothing
 * of its own — the caller lays the stages out normally.
 */
export function Pinned({
  scrolly,
  scrollVh = 100,
  children,
}: {
  scrolly: Scrolly;
  scrollVh?: number;
  children: React.ReactNode;
}) {
  const { setNode } = scrolly;
  return (
    <div
      ref={setNode}
      style={{ height: `calc(100svh + ${scrollVh}svh)` }}
    >
      <div className="sticky top-0 flex h-svh flex-col justify-center overflow-hidden relative">
        {children}
      </div>
    </div>
  );
}

/**
 * A stage caption. Every caption stays in the DOM at every stage — only
 * opacity and transform change — so a screen reader receives the whole
 * sequence as continuous text and never has to scroll to reach a stage.
 */
export function StageCaption({
  index,
  stage,
  kicker,
  children,
}: {
  index: number;
  stage: number;
  kicker?: string;
  children: React.ReactNode;
}) {
  const active = index === stage;
  const passed = index < stage;
  return (
    <div
      className="transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.2,0,0.2,1)]"
      style={{
        gridArea: "1 / 1",
        opacity: active ? 1 : 0,
        transform: active
          ? "none"
          : `translateY(${passed ? "-14px" : "14px"})`,
        pointerEvents: active ? undefined : "none",
      }}
    >
      {kicker && (
        <span className="label text-accent">{kicker}</span>
      )}
      <p className="section-heading mt-1 text-[21px] leading-tight text-ink sm:text-[27px]">
        {children}
      </p>
    </div>
  );
}

/** Thin progress rail, so the reader can see how much sequence is left. */
export function StageRail({
  count,
  stage,
}: {
  count: number;
  stage: number;
}) {
  return (
    <div aria-hidden className="flex items-center gap-1.5">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className="transition-quick h-[3px] rounded-full"
          style={{
            width: i === stage ? 26 : 12,
            background:
              i === stage
                ? "var(--accent)"
                : i < stage
                  ? "rgba(45,212,191,0.4)"
                  : "var(--hairline-strong)",
          }}
        />
      ))}
    </div>
  );
}
