import Link from "next/link";
import { IntelligenceConsole } from "@/components/intelligence-console";
import { Counter, EvidenceBadge, Panel, num, pct } from "@/components/primitives";
import { IntervalBar } from "@/components/visuals";
import { Reveal } from "@/components/linked-hover";
import { DataUnavailable } from "@/components/data-unavailable";
import { ValidationHeadline } from "@/components/validation-headline";
import {
  getAlerts,
  getGaps,
  getGeometry,
  getLayer,
  getMeta,
  getRegions,
  getValidation,
} from "@/lib/api";

// Rendered at request time, not build time. These pages read the API, and a
// fresh deployment builds the frontend before the API is necessarily live, so
// prerendering here would make the first deploy fail on an unreachable API.
export const dynamic = "force-dynamic";

const SEVERITY_STYLE = {
  signal: "border-signal-mid/40 text-signal-mid",
  gap: "border-accent/40 text-accent",
  quality: "border-hairline-strong text-ink-dim",
} as const;

async function DashboardContent() {
  const [meta, geometry, layer, alerts, regions, gaps, validation] =
    await Promise.all([
      getMeta(),
      getGeometry(),
      getLayer("gap_type"),
      getAlerts(8),
      getRegions("pfhrp2"),
      getGaps("pfhrp2"),
      getValidation(),
    ]);

  const ranked = regions
    .filter((r) => r.estimate?.posterior_mean != null)
    .sort(
      (a, b) =>
        (b.estimate!.p_above_threshold ?? 0) - (a.estimate!.p_above_threshold ?? 0) ||
        (b.estimate!.posterior_mean ?? 0) - (a.estimate!.posterior_mean ?? 0),
    )
    .slice(0, 8);

  const uncallableShare =
    meta.total_uncallable_calls.pfhrp2 /
    (meta.total_uncallable_calls.pfhrp2 + meta.total_callable_calls.pfhrp2);

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <header className="mb-6">
        <h1 className="text-[20px] font-semibold tracking-tight text-ink">
          Global surveillance intelligence
        </h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-dim">
          Where <span className="italic">Plasmodium falciparum</span> pfhrp2 and
          pfhrp3 deletions have been found, where genomic surveillance has looked,
          and where the evidence is too thin to say. Prevalence comes from WHO
          Malaria Threats Map surveys; MalariaGEN Pf7 supplies coverage and
          callability, never prevalence.
        </p>
      </header>

      <ValidationHeadline data={validation} />

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Counter
          label="Genomic samples"
          value={num(meta.total_genomic_samples)}
          unit="Pf7 analysis set"
          kind="observed"
          note={`${num(meta.regions_with_genomic_samples)} admin-1 regions sampled`}
        />
        <Counter
          label="Survey tests · pfhrp2"
          value={num(meta.total_survey_tests)}
          unit={`${num(meta.total_survey_deletions)} deletions`}
          kind="observed"
          note={`${num(meta.usable_surveys)} usable surveys, ${num(meta.excluded_surveys)} excluded for bias or size`}
        />
        <Counter
          label="Regions with detections"
          value={num(meta.regions_with_detections.pfhrp2)}
          unit="pfhrp2"
          kind="observed"
          tone="signal"
          note={`pfhrp3 ${num(meta.regions_with_detections.pfhrp3)} · dual ${num(meta.regions_with_detections.dual)} — counted separately`}
        />
        <Counter
          label="Insufficient evidence"
          value={num(meta.regions_insufficient_evidence)}
          unit={`of ${num(meta.regions_total)} regions`}
          tone="unresolved"
          note="Not a finding of low risk — prevalence here is unknown"
        />
      </div>

      <div className="mb-5">
        <IntelligenceConsole
          initialGaps={gaps}
          initialLayer={layer}
          geometry={geometry}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.15fr_1fr]">
        <Reveal>
        <Panel
          title="Key findings"
          subtitle="Derived from the processed dataset, not written by hand"
          className="panel-interactive h-full"
        >
          <ul className="space-y-3 text-[12.5px] leading-relaxed text-ink-dim">
            <li>
              <span className="text-ink">
                Genomic surveillance and prevalence evidence barely overlap.
              </span>{" "}
              {num(meta.regions_with_survey_evidence)} regions have a usable
              prevalence survey and {num(meta.regions_with_genomic_samples)} have
              genomic sampling, but only{" "}
              <span className="numeric text-ink">{meta.regions_with_both}</span>{" "}
              have both — so the places being sequenced are largely not the places
              being surveyed.
            </li>
            <li>
              <span className="text-ink">
                A third of pfhrp2 genotype calls never resolved.
              </span>{" "}
              <span className="numeric">
                {num(meta.total_uncallable_calls.pfhrp2)}
              </span>{" "}
              of {num(meta.total_genomic_samples)} Pf7 samples produced no pfhrp2
              call ({pct(uncallableShare, 0)}). An unresolved call is not evidence
              of an intact gene and is never counted as one.
            </li>
            <li>
              <span className="text-ink">The evidence is ageing.</span> Usable
              surveys have a median year of{" "}
              <span className="numeric">{meta.median_survey_year}</span>, and only{" "}
              <span className="numeric">{meta.surveys_since_2021}</span> are from
              2021 or later. Estimates are recency-discounted, which widens their
              intervals rather than hiding the problem.
            </li>
            <li>
              <span className="text-ink">
                Pf7 cannot measure deletion prevalence.
              </span>{" "}
              Its samples come largely from HRP2-RDT-positive patients, so
              parasites missing pfhrp2 are less likely to be enrolled at all. Its{" "}
              {num(meta.total_callable_calls.pfhrp2)} callable pfhrp2 calls serve
              as coverage evidence only.
            </li>
          </ul>
        </Panel>
        </Reveal>

        <Reveal delay={60}>
        <Panel
          title="Surveillance alerts"
          subtitle="Rule-based. Each states the rule that fired."
          className="panel-interactive h-full"
        >
          <ul className="space-y-2.5">
            {alerts.map((alert) => (
              <li
                key={alert.alert_id}
                className="transition-quick rounded-sm border border-hairline bg-panel-raised/40 px-3 py-2.5 hover:border-hairline-strong hover:bg-panel-raised/70"
              >
                <div className="flex items-start gap-2">
                  <span
                    className={`label shrink-0 rounded-sm border px-1.5 py-px ${SEVERITY_STYLE[alert.severity]}`}
                    style={{ fontSize: 10 }}
                  >
                    {alert.severity}
                  </span>
                  <div className="min-w-0">
                    {alert.region_id ? (
                      <Link
                        href={`/regions/${alert.region_id}`}
                        className="transition-quick text-[12.5px] text-ink hover:text-accent"
                      >
                        {alert.title}
                      </Link>
                    ) : (
                      <span className="text-[12.5px] text-ink">{alert.title}</span>
                    )}
                    <p className="mt-1 text-[11.5px] leading-snug text-ink-dim">
                      {alert.detail}
                    </p>
                    <p className="mt-1 text-[10.5px] text-ink-muted">
                      Rule: {alert.rule}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
        </Reveal>
      </div>

      <div className="mt-5">
        <Reveal>
        <Panel
          title="Highest pfhrp2 signal"
          className="panel-interactive"
          subtitle="Ranked by P(prevalence > 5%), the WHO threshold for reconsidering HRP2-only RDTs"
          action={
            <Link
              href="/regions"
              className="transition-quick text-[11px] text-accent hover:text-accent-bright"
            >
              All regions →
            </Link>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead>
                <tr className="border-b border-hairline">
                  <th className="label pb-2 font-normal">Region</th>
                  <th className="label pb-2 text-right font-normal">Observed</th>
                  <th className="label pb-2 text-right font-normal">Estimated</th>
                  <th className="label pb-2 font-normal" style={{ minWidth: 150 }}>
                    95% credible interval
                  </th>
                  <th className="label pb-2 text-right font-normal">P(&gt;5%)</th>
                  <th className="label pb-2 text-right font-normal">Tested</th>
                  <th className="label pb-2 pl-4 font-normal">Evidence</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((region) => {
                  const e = region.estimate!;
                  return (
                    <tr
                      key={region.region_id}
                      className="transition-quick border-b border-hairline/60 hover:bg-panel-raised/40"
                    >
                      <td className="py-2">
                        <Link
                          href={`/regions/${region.region_id}`}
                          className="transition-quick text-[12.5px] text-ink hover:text-accent"
                        >
                          {region.admin1}
                        </Link>
                        <span className="ml-1.5 text-[11px] text-ink-muted">
                          {region.country}
                        </span>
                      </td>
                      <td className="numeric py-2 text-right text-[12px] text-ink-dim">
                        {pct(e.observed_frequency)}
                      </td>
                      <td className="numeric py-2 text-right text-[12px] text-accent">
                        {pct(e.posterior_mean)}
                      </td>
                      <td className="py-2 pr-3" style={{ minWidth: 150 }}>
                        <IntervalBar
                          lower={e.ci_lower}
                          upper={e.ci_upper}
                          mean={e.posterior_mean}
                          observed={e.observed_frequency}
                        />
                      </td>
                      <td className="numeric py-2 text-right text-[12px] text-ink">
                        {e.p_above_threshold?.toFixed(2)}
                      </td>
                      <td className="numeric py-2 text-right text-[12px] text-ink-dim">
                        {num(e.n)}
                      </td>
                      <td className="py-2 pl-4">
                        <EvidenceBadge evidenceClass={e.evidence_class} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] leading-snug text-ink-muted">
            Observed frequency is the measured count ratio (the dot on each bar).
            Estimated prevalence is a Beta-Binomial posterior, cluster-adjusted and
            recency-discounted (the tick) — the two are different quantities and
            are never substituted for one another. The bar spans the 95% credible
            interval against a 0–100% scale, with the 5% WHO threshold marked, so
            a region whose interval is too wide to act on looks that way.
          </p>
        </Panel>
        </Reveal>
      </div>

      <footer className="mt-6 border-t border-hairline pt-4">
        <p className="label mb-2">Sources and limitations</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {meta.sources.map((source) => (
            <div key={source.stream} className="text-[11px] leading-snug">
              <span className="text-ink">{source.label}</span>
              <span className="text-ink-muted"> · snapshot {source.snapshot}</span>
              <p className="mt-0.5 text-ink-dim">{source.role}</p>
            </div>
          ))}
        </div>
        <ul className="mt-3 space-y-1">
          {meta.limitations.slice(0, 4).map((limitation) => (
            <li key={limitation} className="text-[11px] leading-snug text-ink-muted">
              · {limitation}
            </li>
          ))}
        </ul>
        <Link
          href="/methods"
          className="transition-quick mt-3 inline-block text-[11px] text-accent hover:text-accent-bright"
        >
          Full methods and provenance →
        </Link>
      </footer>
    </div>
  );
}


/**
 * Fail soft: an unreachable API renders a visible "data unavailable" state
 * rather than a 500. On a free-tier deployment the backend spins down when
 * idle, so a cold visit must not show a server error page.
 */
export default async function Dashboard() {
  try {
    return await DashboardContent();
  } catch (error) {
    return (
      <DataUnavailable
        page="Global surveillance intelligence"
        detail={error instanceof Error ? error.message : String(error)}
      />
    );
  }
}
