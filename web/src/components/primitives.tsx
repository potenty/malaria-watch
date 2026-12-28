import type { EvidenceClass, ValueKind } from "@/lib/types";

/** Formats a proportion as a percentage, or an explicit absence. */
export function pct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return "—";
  return `${(value * 100).toFixed(digits)}%`;
}

export function num(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("en-US");
}

/**
 * Marks whether a figure was measured, estimated or projected. Rendered next to
 * any number that is not a direct observation, so the two can never be confused.
 */
export function KindTag({ kind }: { kind: ValueKind }) {
  const copy: Record<ValueKind, { text: string; className: string }> = {
    observed: {
      text: "Observed",
      className: "text-ink-dim border-hairline-strong",
    },
    estimate: {
      text: "Estimate",
      className: "text-accent border-accent/40",
    },
    projection: {
      text: "Projection",
      className: "text-signal-low border-signal-low/40",
    },
  };
  const { text, className } = copy[kind];
  return (
    <span
      className={`label inline-block rounded-sm border px-1.5 py-px ${className}`}
      style={{ fontSize: 10 }}
    >
      {text}
    </span>
  );
}

const EVIDENCE_COPY: Record<
  EvidenceClass,
  { label: string; className: string; help: string }
> = {
  sufficient: {
    label: "Sufficient evidence",
    className: "text-accent border-accent/40",
    help: "Effective sample size of 50 or more with a credible interval no wider than 15 percentage points.",
  },
  limited: {
    label: "Limited evidence",
    className: "text-signal-low border-signal-low/40",
    help: "Some usable evidence, but either under-powered or imprecise.",
  },
  insufficient_evidence: {
    label: "Insufficient evidence",
    className: "text-ink-dim border-hairline-strong",
    help: "Too little usable evidence to estimate prevalence. This is not a finding of low risk.",
  },
  detection_only: {
    label: "Detection only",
    className: "text-signal-mid border-signal-mid/40",
    help: "Deletions confirmed, but no usable denominator, so prevalence cannot be estimated.",
  },
};

export function EvidenceBadge({
  evidenceClass,
}: {
  evidenceClass: EvidenceClass;
}) {
  const { label, className, help } = EVIDENCE_COPY[evidenceClass];
  return (
    <span
      title={help}
      className={`label inline-block rounded-sm border px-1.5 py-px ${className}`}
      style={{ fontSize: 10 }}
    >
      {label}
    </span>
  );
}

export function evidenceHelp(evidenceClass: EvidenceClass): string {
  return EVIDENCE_COPY[evidenceClass].help;
}

export function Panel({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {(title || action) && (
        <header className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-3">
          <div>
            {title && (
              <h2 className="text-[13px] font-semibold tracking-tight text-ink">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">
                {subtitle}
              </p>
            )}
          </div>
          {action}
        </header>
      )}
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

/**
 * A headline counter. Deliberately plain: no sparkline, no delta, no gauge —
 * only a number, its unit and what it counts.
 */
export function Counter({
  label,
  value,
  unit,
  note,
  kind,
  tone = "default",
}: {
  label: string;
  value: string;
  unit?: string;
  note?: string;
  kind?: ValueKind;
  tone?: "default" | "signal" | "unresolved";
}) {
  const toneClass =
    tone === "signal"
      ? "text-signal-mid"
      : tone === "unresolved"
        ? "text-ink-dim"
        : "text-ink";
  return (
    <div className="panel px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <span className="label">{label}</span>
        {kind && <KindTag kind={kind} />}
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className={`numeric text-[28px] leading-none ${toneClass}`}>
          {value}
        </span>
        {unit && <span className="text-[11px] text-ink-muted">{unit}</span>}
      </div>
      {note && (
        <p className="mt-2 text-[11px] leading-snug text-ink-muted">{note}</p>
      )}
    </div>
  );
}

/** Horizontal credible-interval bar with the posterior mean marked. */
export function IntervalBar({
  lower,
  upper,
  mean,
  observed,
  max = 1,
}: {
  lower: number;
  upper: number;
  mean: number;
  observed?: number | null;
  max?: number;
}) {
  const scale = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  return (
    <div className="relative h-6 w-full rounded-sm bg-panel-raised">
      <div
        className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-accent/25"
        style={{ left: scale(lower), width: scale(upper - lower) }}
      />
      <div
        className="absolute top-1/2 h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-accent"
        style={{ left: scale(mean) }}
        title={`Posterior mean ${pct(mean)}`}
      />
      {observed !== null && observed !== undefined && (
        <div
          className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-ink-dim"
          style={{ left: scale(observed) }}
          title={`Observed frequency ${pct(observed)}`}
        />
      )}
    </div>
  );
}

/**
 * Page header, shared by every inner page.
 *
 * The eyebrow-plus-display-title structure matches the landing page's section
 * heads, which is what makes the pages behind the hero read as the same
 * product rather than a separate dashboard bolted on.
 */
export function PageHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-6">
      <span className="label text-accent">{eyebrow}</span>
      <h1 className="section-heading mt-1 text-[23px] text-ink sm:text-[27px]">
        {title}
      </h1>
      {children && (
        <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-ink-dim">
          {children}
        </p>
      )}
    </header>
  );
}
