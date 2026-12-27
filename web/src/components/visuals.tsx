"use client";


import type { EvidenceDetail, GapRegion } from "@/lib/types";
import { pct } from "@/components/primitives";

/**
 * Visual encodings shared across pages.
 *
 * Each one answers a specific question. None is decorative, and none shows a
 * number the API did not compute.
 */

/** Width of a credible interval, judged against the 5% decision threshold. */
function intervalSeverity(width: number): {
  colour: string;
  label: string;
} {
  if (width >= 0.5) return { colour: "#dc2626", label: "uninformative" };
  if (width >= 0.3) return { colour: "#f97316", label: "very wide" };
  if (width >= 0.15) return { colour: "#f59e0b", label: "wide" };
  return { colour: "#2dd4bf", label: "usable" };
}

/**
 * A credible interval drawn to scale on 0–100%, with the 5% WHO threshold
 * marked. A wide interval is meant to look wide: the bar is the point.
 */
export function IntervalBar({
  lower,
  upper,
  mean,
  observed,
  height = 10,
  showScale = true,
}: {
  lower: number | null;
  upper: number | null;
  mean?: number | null;
  observed?: number | null;
  height?: number;
  showScale?: boolean;
}) {
  if (lower === null || upper === null) {
    return (
      <div className="flex items-center gap-2">
        <div
          className="hatch flex-1 rounded-[2px] border border-hairline"
          style={{ height }}
        />
        <span className="label whitespace-nowrap text-ink-muted">no interval</span>
      </div>
    );
  }

  const width = upper - lower;
  const severity = intervalSeverity(width);

  return (
    <div>
      <div
        className="relative w-full rounded-[2px] bg-panel-raised"
        style={{ height }}
        role="img"
        aria-label={`95% credible interval from ${pct(lower)} to ${pct(upper)}, width ${pct(width)}, ${severity.label}`}
      >
        {/* The 5% decision threshold. */}
        <div
          className="absolute top-[-2px] bottom-[-2px] w-px bg-ink-muted/70"
          style={{ left: "5%" }}
        />
        <div
          className="transition-quick absolute top-0 bottom-0 rounded-[2px]"
          style={{
            left: `${lower * 100}%`,
            width: `${Math.max(width * 100, 0.6)}%`,
            backgroundColor: severity.colour,
            opacity: 0.55,
          }}
        />
        {mean != null && (
          <div
            className="absolute top-[-1px] bottom-[-1px] w-[2px] rounded-full"
            style={{ left: `${mean * 100}%`, backgroundColor: severity.colour }}
            title={`Posterior mean ${pct(mean)}`}
          />
        )}
        {observed != null && (
          <div
            className="absolute rounded-full border border-canvas bg-ink"
            style={{
              left: `calc(${observed * 100}% - 3px)`,
              top: height / 2 - 3,
              width: 6,
              height: 6,
            }}
            title={`Observed frequency ${pct(observed)}`}
          />
        )}
      </div>
      {showScale && (
        <div className="mt-1 flex items-baseline justify-between">
          <span className="numeric text-[10px] text-ink-muted">
            {pct(lower)}–{pct(upper)}
          </span>
          <span
            className="numeric text-[10px]"
            style={{ color: severity.colour }}
          >
            {pct(width)} wide · {severity.label}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * The two surveillance streams and their intersection, drawn to scale.
 *
 * This is the central structural finding about the evidence base: both streams
 * are reasonably broad, and they barely overlap.
 */
export function StreamOverlap({
  surveyOnly,
  genomicOnly,
  both,
  neither,
  onSelect,
  selected,
}: {
  surveyOnly: number;
  genomicOnly: number;
  both: number;
  neither: number;
  onSelect?: (gapType: string | null) => void;
  selected?: string | null;
}) {
  const surveyTotal = surveyOnly + both;
  const genomicTotal = genomicOnly + both;
  const union = surveyOnly + genomicOnly + both;

  // Circle areas proportional to each stream's region count.
  const scale = 46 / Math.sqrt(Math.max(surveyTotal, genomicTotal));
  const rSurvey = Math.sqrt(surveyTotal) * scale;
  const rGenomic = Math.sqrt(genomicTotal) * scale;
  // Separation chosen so the lens area reads roughly in proportion.
  const overlapFraction = both / Math.min(surveyTotal, genomicTotal);
  const separation = (rSurvey + rGenomic) * (1 - 0.62 * overlapFraction);

  const cx = 130;
  const cy = 78;
  const surveyCx = cx - separation / 2;
  const genomicCx = cx + separation / 2;

  const dim = (key: string) =>
    selected && selected !== key ? 0.3 : 1;

  return (
    <div>
      <svg
        viewBox="0 0 260 168"
        className="w-full"
        role="img"
        aria-label={`Of ${union} regions with any evidence, ${surveyOnly} have a prevalence survey only, ${genomicOnly} have genomic sampling only, and ${both} have both. A further ${neither} regions have neither.`}
      >
        <circle
          cx={surveyCx}
          cy={cy}
          r={rSurvey}
          fill="#14b8a6"
          fillOpacity={0.22}
          stroke="#14b8a6"
          strokeWidth={1.2}
          opacity={dim("survey_only")}
          className="transition-quick cursor-pointer"
          onClick={() => onSelect?.(selected === "survey_only" ? null : "survey_only")}
        />
        <circle
          cx={genomicCx}
          cy={cy}
          r={rGenomic}
          fill="#64748b"
          fillOpacity={0.3}
          stroke="#94a3b8"
          strokeWidth={1.2}
          opacity={dim("genomic_only")}
          className="transition-quick cursor-pointer"
          onClick={() =>
            onSelect?.(selected === "genomic_only" ? null : "genomic_only")
          }
        />

        {/* The intersection, clipped to both circles. */}
        <defs>
          <clipPath id="overlap-clip">
            <circle cx={surveyCx} cy={cy} r={rSurvey} />
          </clipPath>
          <pattern
            id="overlap-dots"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="3" cy="3" r="1" fill="#f0fdfa" fillOpacity="0.9" />
          </pattern>
        </defs>
        <g clipPath="url(#overlap-clip)" opacity={dim("both_streams")}>
          <circle
            cx={genomicCx}
            cy={cy}
            r={rGenomic}
            fill="#14b8a6"
            fillOpacity={0.55}
          />
          <circle
            cx={genomicCx}
            cy={cy}
            r={rGenomic}
            fill="url(#overlap-dots)"
          />
        </g>

        <text
          x={surveyCx - rSurvey * 0.45}
          y={cy + 4}
          className="numeric"
          fontSize="15"
          fill="#e2e8f0"
          textAnchor="middle"
        >
          {surveyOnly}
        </text>
        <text
          x={cx}
          y={cy + 4}
          className="numeric"
          fontSize="15"
          fill="#f0fdfa"
          fontWeight="600"
          textAnchor="middle"
        >
          {both}
        </text>
        <text
          x={genomicCx + rGenomic * 0.45}
          y={cy + 4}
          className="numeric"
          fontSize="15"
          fill="#e2e8f0"
          textAnchor="middle"
        >
          {genomicOnly}
        </text>

        <text x={surveyCx} y={16} fontSize="9.5" fill="#2dd4bf" textAnchor="middle">
          PREVALENCE SURVEYS
        </text>
        <text
          x={surveyCx}
          y={27}
          className="numeric"
          fontSize="10"
          fill="#94a3b8"
          textAnchor="middle"
        >
          {surveyTotal} regions
        </text>
        <text
          x={genomicCx}
          y={152}
          fontSize="9.5"
          fill="#94a3b8"
          textAnchor="middle"
        >
          GENOMIC SAMPLING
        </text>
        <text
          x={genomicCx}
          y={163}
          className="numeric"
          fontSize="10"
          fill="#94a3b8"
          textAnchor="middle"
        >
          {genomicTotal} regions
        </text>
      </svg>

      <button
        onClick={() => onSelect?.(selected === "no_evidence" ? null : "no_evidence")}
        className={`transition-quick mt-1 flex w-full items-center justify-between rounded-sm border px-2.5 py-1.5 text-left ${
          selected === "no_evidence"
            ? "border-signal-low/50 bg-signal-low/10"
            : "border-hairline hover:border-hairline-strong"
        }`}
      >
        <span className="flex items-center gap-2">
          <span className="hatch inline-block h-3 w-3 rounded-[2px] border border-hairline" />
          <span className="text-[11px] text-ink-dim">
            Neither stream — not low risk, simply unmeasured
          </span>
        </span>
        <span className="numeric text-[12px] text-ink">{neither}</span>
      </button>
    </div>
  );
}

/**
 * Evidence revealed on region hover, so a score can be interrogated in place.
 *
 * Hovering the map supplies a full EvidenceDetail. Hovering a priority row
 * supplies only the scored region, so the panel falls back to what that
 * carries rather than showing nothing.
 */
export function HoverEvidence({
  detail,
  region = null,
}: {
  detail: EvidenceDetail | null;
  region?: GapRegion | null;
}) {
  if (!detail && region) {
    const signal = region.components.find((c) => c.key === "signal");
    const uncertainty = region.components.find((c) => c.key === "uncertainty");
    return (
      <div className="rounded-sm border border-accent/25 bg-panel-raised/50 px-3 py-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-[13px] text-ink">{region.admin1}</div>
            <div className="text-[10.5px] text-ink-muted">{region.country}</div>
          </div>
          <div className="text-right">
            <div className="numeric text-[14px] text-accent">
              {region.priority_score.toFixed(3)}
            </div>
            <div className="label text-ink-muted">rank {region.rank}</div>
          </div>
        </div>
        <p className="mt-1.5 text-[11px] leading-snug text-ink-dim">
          {region.gap_type_explanation}
        </p>
        <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-hairline pt-2">
          <Stat
            label="P(>5%)"
            value={signal?.value != null ? signal.value.toFixed(3) : "—"}
          />
          <Stat
            label="CrI width"
            value={uncertainty?.value != null ? pct(uncertainty.value) : "no interval"}
          />
          <Stat
            label="Effective N"
            value={region.n_effective != null ? region.n_effective.toFixed(0) : "0"}
          />
          <Stat
            label="Latest evidence"
            value={
              region.last_evidence_year != null
                ? String(region.last_evidence_year)
                : "none"
            }
          />
        </dl>
        <p className="mt-2 border-t border-hairline pt-2 text-[10.5px] leading-snug text-ink-muted">
          {region.rationale}
        </p>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex h-full min-h-[170px] items-center justify-center rounded-sm border border-dashed border-hairline px-4">
        <p className="text-center text-[11px] leading-snug text-ink-muted">
          Hover a region on the map or in the ranking to see the evidence
          behind its colour.
          <br />
          Click to open its full dossier.
        </p>
      </div>
    );
  }

  const callability = detail.callability_rate;

  return (
    <div className="rounded-sm border border-accent/25 bg-panel-raised/50 px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[13px] text-ink">{detail.admin1}</div>
          <div className="text-[10.5px] text-ink-muted">{detail.country}</div>
        </div>
        {detail.priority_score != null && (
          <div className="text-right">
            <div className="numeric text-[14px] text-accent">
              {detail.priority_score.toFixed(3)}
            </div>
            <div className="label text-ink-muted">priority</div>
          </div>
        )}
      </div>

      {detail.gap_type_label && (
        <p className="mt-1.5 text-[11px] leading-snug text-ink-dim">
          {detail.gap_type_label}
        </p>
      )}

      {detail.ci_lower !== null && detail.ci_upper !== null ? (
        <div className="mt-2.5">
          <div className="flex items-baseline justify-between">
            <span className="label">Deletion prevalence</span>
            <span className="numeric text-[11px] text-ink-dim">
              {detail.posterior_mean !== null ? pct(detail.posterior_mean) : "—"}
              {detail.observed_frequency !== null && (
                <span className="text-ink-muted">
                  {" "}
                  · observed {pct(detail.observed_frequency)}
                </span>
              )}
            </span>
          </div>
          <div className="mt-1">
            <IntervalBar
              lower={detail.ci_lower}
              upper={detail.ci_upper}
              mean={detail.posterior_mean}
              observed={detail.observed_frequency}
            />
          </div>
        </div>
      ) : (
        <p className="mt-2.5 text-[11px] text-ink-muted">
          No usable prevalence survey — no interval can be computed.
        </p>
      )}

      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-hairline pt-2">
        {detail.n_tested !== null && (
          <Stat
            label="Tested"
            value={`${Math.round(detail.n_tested)}`}
            sub={
              detail.n_effective !== null
                ? `n_eff ${detail.n_effective.toFixed(0)}`
                : undefined
            }
          />
        )}
        {detail.n_genomic_samples !== null && (
          <Stat
            label="Genomic samples"
            value={`${detail.n_genomic_samples}`}
            sub={
              detail.n_uncallable !== null
                ? `${detail.n_uncallable} uncallable`
                : undefined
            }
          />
        )}
        {callability !== null && (
          <Stat label="Callability" value={pct(callability)} />
        )}
        {detail.last_evidence_year !== null && (
          <Stat label="Latest evidence" value={`${detail.last_evidence_year}`} />
        )}
      </dl>

      {detail.top_driver && (
        <p className="mt-2 border-t border-hairline pt-2 text-[10.5px] leading-snug text-ink-muted">
          <span className="text-ink-dim">Top driver — </span>
          {detail.top_driver}
        </p>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="numeric text-[11.5px] text-ink-dim">
        {value}
        {sub && <span className="ml-1 text-[10px] text-ink-muted">{sub}</span>}
      </dd>
    </div>
  );
}
