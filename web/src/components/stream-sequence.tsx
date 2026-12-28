"use client";

import { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { Pinned, StageCaption, StageRail, useScrolly } from "@/components/scrolly";
import { StreamOverlap } from "@/components/figures";
import { buildField, type FieldCounts } from "@/lib/dot-layout";

/**
 * Section A: the two surveillance streams, told as one field of 203 dots.
 *
 * The same 203 dots persist through every stage and move between layouts —
 * they are never destroyed and recreated, because that continuity is the whole
 * effect. One dot is one admin-1 region throughout.
 *
 * The arrangement is measured, not drawn to taste: circle area is proportional
 * to region count, the centre distance is solved so the drawn lens area equals
 * the real intersection, and the packing therefore puts exactly one dot in
 * every square unit of every zone.
 *
 * Rendering is canvas 2D with pre-rendered sprites: three drawImage calls per
 * dot per frame, no layout, no DOM writes, no per-frame React. Below 768px or
 * under prefers-reduced-motion the sequence is not pinned at all — see the
 * stacked branch at the bottom.
 */

// Dot radius in field units. The packed zones sit 0.72 units apart, so a
// radius above ~0.24 makes the genomic ring overlap its neighbours and the
// lens stops being countable.
const DOT_UNITS = 0.22;
const CAPTIONS = 5;

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function hash(i: number): number {
  const s = Math.sin(i * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

export interface StreamSequenceProps {
  counts: FieldCounts;
}

export function StreamSequence({ counts }: StreamSequenceProps) {
  const { surveyOnly, both, genomicOnly, neither } = counts;
  const surveyed = surveyOnly + both;
  const sequenced = genomicOnly + both;
  const total = surveyOnly + both + genomicOnly + neither;

  const scrolly = useScrolly(CAPTIONS);
  const field = useMemo(() => buildField(counts), [counts]);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const description =
    `${total} admin-1 regions where falciparum malaria is transmitted. ` +
    `${surveyed} have a usable prevalence survey, ${sequenced} have genomic ` +
    `sampling, only ${both} have both, and ${neither} have neither — ` +
    `unmeasured, which is not a finding of low risk.`;

  const pinned = scrolly.mode === "pinned";
  const { progressRef } = scrolly;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let raf = 0;
    let eased = pinned ? 0 : 1;
    let sprites: {
      dim: HTMLCanvasElement;
      lit: HTMLCanvasElement;
      ring: HTMLCanvasElement;
      pad: number;
    } | null = null;
    let scale = 1;
    let ox = 0;
    let oy = 0;
    let dpr = 1;
    let cssW = 0;
    let cssH = 0;

    const sprite = (
      radius: number,
      draw: (c: CanvasRenderingContext2D, r: number, pad: number) => void,
    ) => {
      const pad = Math.ceil(radius * 2.6);
      const size = Math.ceil((radius + pad) * 2);
      const off = document.createElement("canvas");
      off.width = size * dpr;
      off.height = size * dpr;
      const c = off.getContext("2d")!;
      c.scale(dpr, dpr);
      c.translate(size / 2, size / 2);
      draw(c, radius, pad);
      return off;
    };

    const layout = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return false;
      cssW = rect.width;
      cssH = rect.height;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      scale = Math.min(cssW / field.viewW, cssH / field.viewH) * 0.96;
      ox = (cssW - field.viewW * scale) / 2;
      oy = (cssH - field.viewH * scale) / 2;

      const r = Math.max(1.6, DOT_UNITS * scale);
      sprites = {
        pad: Math.ceil(r * 2.6),
        dim: sprite(r, (c, rr) => {
          c.fillStyle = "#334155";
          c.beginPath();
          c.arc(0, 0, rr, 0, Math.PI * 2);
          c.fill();
        }),
        lit: sprite(r, (c, rr) => {
          const g = c.createRadialGradient(0, 0, rr * 0.5, 0, 0, rr * 2.6);
          g.addColorStop(0, "rgba(45,212,191,0.38)");
          g.addColorStop(1, "rgba(45,212,191,0)");
          c.fillStyle = g;
          c.beginPath();
          c.arc(0, 0, rr * 2.6, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = "#2dd4bf";
          c.beginPath();
          c.arc(0, 0, rr, 0, Math.PI * 2);
          c.fill();
        }),
        ring: sprite(r, (c, rr) => {
          c.strokeStyle = "#22d3ee";
          c.lineWidth = Math.max(1, rr * 0.46);
          c.beginPath();
          c.arc(0, 0, rr * 1.5, 0, Math.PI * 2);
          c.stroke();
        }),
      };
      return true;
    };

    const stamp = (
      img: HTMLCanvasElement,
      x: number,
      y: number,
      alpha: number,
    ) => {
      if (alpha <= 0.004) return;
      const half = img.width / dpr / 2;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, x - half, y - half, half * 2, half * 2);
    };

    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      if (!sprites && !layout()) return;
      const s = sprites!;

      const target = pinned ? progressRef.current : 1;
      // Ease toward the scroll position rather than snapping to it. A fast
      // scroll still passes straight through; this only removes jitter.
      eased += (target - eased) * (pinned ? 0.18 : 1);
      const p = eased;

      // Metrics are cached by layout(): the frame loop never reads layout.
      ctx.clearRect(0, 0, cssW, cssH);

      const fillT = smoothstep(0.16, 0.34, p);
      const ringT = smoothstep(0.36, 0.52, p);
      const outT = smoothstep(0.82, 0.96, p);
      const circleT = smoothstep(0.48, 0.64, p);
      const t = time / 1000;

      // The two circles, once the field has begun to sort itself into them.
      if (circleT > 0.01) {
        ctx.globalAlpha = circleT * 0.5;
        ctx.lineWidth = Math.max(1, scale * 0.05);
        for (const [c, colour] of [
          [field.a, "#2dd4bf"],
          [field.b, "#22d3ee"],
        ] as const) {
          ctx.strokeStyle = colour;
          ctx.beginPath();
          ctx.arc(
            ox + c.cx * scale,
            oy + c.cy * scale,
            c.r * scale,
            0,
            Math.PI * 2,
          );
          ctx.stroke();
        }
      }

      const firstNeither = surveyOnly + both + genomicOnly;
      for (let i = 0; i < total; i += 1) {
        // The migration must be FINISHED well inside stage 4, not end with
        // it: "only 24 have both" must not appear over a field still moving.
        const stagger = hash(i) * 0.05;
        const morph = smoothstep(0.46 + stagger, 0.62 + stagger, p);

        const from = field.scatter[i];
        const vx = field.venn[i].x;
        const vy = field.venn[i].y;
        const ex = field.outward[i].x;
        const ey = field.outward[i].y;
        const tx = vx + (ex - vx) * outT;
        const ty = vy + (ey - vy) * outT;

        // A slow idle drift, so the field is alive while it waits.
        const drift = 0.07;
        const dx = Math.sin(t * 0.32 + i * 1.7) * drift;
        const dy = Math.cos(t * 0.27 + i * 2.3) * drift;

        const x = ox + (from.x + (tx - from.x) * morph + dx) * scale;
        const y = oy + (from.y + (ty - from.y) * morph + dy) * scale;

        const isNeither = i >= firstNeither;
        const faded = isNeither ? 1 - outT * 0.55 : 1;

        if (field.survey[i]) {
          stamp(s.dim, x, y, (1 - fillT) * faded);
          stamp(s.lit, x, y, fillT * faded);
        } else {
          stamp(s.dim, x, y, faded);
        }
        if (field.genomic[i]) stamp(s.ring, x, y, ringT * faded);
      }
      ctx.globalAlpha = 1;
    };

    const onResize = () => {
      sprites = null;
    };
    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [field, pinned, progressRef, surveyOnly, both, genomicOnly, total]);

  const captions = [
    {
      kicker: "All of them",
      body: (
        <>
          <Num>{total}</Num> regions where falciparum malaria is transmitted.
        </>
      ),
    },
    {
      kicker: "Stream one",
      body: (
        <>
          <Num accent>{surveyed}</Num> have a usable prevalence survey.
        </>
      ),
    },
    {
      kicker: "Stream two",
      body: (
        <>
          <Num bright>{sequenced}</Num> have genomic sampling.
        </>
      ),
    },
    {
      kicker: "The intersection",
      body: (
        <>
          Only <Num accent>{both}</Num> have both.
        </>
      ),
    },
    {
      kicker: "The blind spot",
      body: (
        <>
          <Num>{neither}</Num> have neither. Not low risk — unmeasured.
        </>
      ),
    },
  ];

  /* ------------------------------ stacked ---------------------------- */
  if (!pinned) {
    return (
      <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
        <h2 className="section-heading mb-4 text-[19px] text-ink sm:text-[22px]">
          Two surveillance streams, and how little they overlap
        </h2>
        <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {captions.map((c, i) => (
            <li
              key={i}
              className="panel rounded-sm px-4 py-3"
            >
              <span className="label text-accent">{c.kicker}</span>
              <p className="mt-1 text-[14px] leading-snug text-ink">{c.body}</p>
            </li>
          ))}
        </ol>
        <div className="panel mt-3 px-4 py-6 sm:px-8">
          <StreamOverlap
            surveyed={surveyed}
            sequenced={sequenced}
            both={both}
            neither={neither}
          />
        </div>
        <Footnote both={both} neither={neither} />
      </div>
    );
  }

  /* ------------------------------ pinned ----------------------------- */
  return (
    <>
      {/* Document structure for a screen reader: the visual stage captions are
          paragraphs, so the section still needs a heading of its own. */}
      <h2 className="sr-only">
        Two surveillance streams, and how little they overlap
      </h2>
      <Pinned scrolly={scrolly} scrollVh={110}>
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full"
          role="img"
          aria-label={description}
        />

        {/* The field runs behind the captions, so they get a ground. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[38%]"
          style={{
            background:
              "linear-gradient(180deg, rgba(7,11,20,0) 0%, rgba(7,11,20,0.72) 55%, rgba(7,11,20,0.94) 100%)",
          }}
        />

        {/* Key, so dot colour is never the only thing carrying meaning. */}
        <div className="pointer-events-none absolute top-6 right-6 flex flex-col items-end gap-1.5">
          <KeyRow colour="#2dd4bf" label="Prevalence survey" />
          <KeyRow colour="#22d3ee" ring label="Genomic sampling" />
          <KeyRow colour="#334155" label="Neither — unmeasured" />
        </div>

        <div className="pointer-events-none absolute right-5 bottom-0 left-5 sm:right-10 sm:left-10">
          <div className="grid max-w-[34ch] sm:max-w-[42ch]">
            {captions.map((c, i) => (
              <StageCaption
                key={i}
                index={i}
                stage={scrolly.stage}
                kicker={c.kicker}
              >
                {c.body}
              </StageCaption>
            ))}
          </div>
          <div className="mt-8 mb-8 flex items-center justify-between gap-4">
            <StageRail count={CAPTIONS} stage={scrolly.stage} />
            <span className="text-[10.5px] text-ink-muted">
              One dot is one admin-1 region
            </span>
          </div>
        </div>
      </Pinned>
      <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8">
        <Footnote both={both} neither={neither} />
      </div>
    </>
  );
}

function Num({
  children,
  accent = false,
  bright = false,
}: {
  children: React.ReactNode;
  accent?: boolean;
  bright?: boolean;
}) {
  return (
    <span
      className={`numeric ${
        accent ? "text-accent" : bright ? "text-accent-bright" : "text-ink"
      }`}
    >
      {children}
    </span>
  );
}

function KeyRow({
  colour,
  label,
  ring = false,
}: {
  colour: string;
  label: string;
  ring?: boolean;
}) {
  return (
    <span className="flex items-center gap-2 text-[10.5px] text-ink-dim">
      {label}
      <span
        aria-hidden
        className="h-2.5 w-2.5 shrink-0 rounded-full"
        style={
          ring
            ? { border: `1.5px solid ${colour}` }
            : { background: colour }
        }
      />
    </span>
  );
}

function Footnote({ both, neither }: { both: number; neither: number }) {
  return (
    <p className="mt-3 text-[11.5px] leading-relaxed text-ink-dim">
      Circle area is proportional to the number of regions and the centre
      distance is solved so the drawn overlap equals the real intersection of{" "}
      <span className="numeric text-ink">{both}</span> — the lens is measured,
      not drawn to taste, and the packing puts exactly one dot in every square
      unit of every zone. The{" "}
      <span className="numeric text-ink">{neither}</span> regions neither stream
      reaches are unmeasured, which is not the same as low risk; they score high
      on surveillance priority for exactly that reason.{" "}
      <Link
        href="/gaps"
        className="transition-quick text-accent hover:text-accent-bright"
      >
        See the full typology →
      </Link>
    </p>
  );
}
