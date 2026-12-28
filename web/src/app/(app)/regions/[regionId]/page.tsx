import Link from "next/link";
import { notFound } from "next/navigation";
import { DataUnavailable } from "@/components/data-unavailable";
import {
  EvidenceBadge,
  IntervalBar,
  KindTag,
  Panel,
  evidenceHelp,
  num,
  pct,
} from "@/components/primitives";
import { getRegion } from "@/lib/api";
import type { Estimate, Gene, Pf7Calls } from "@/lib/types";

// Rendered at request time, not build time. These pages read the API, and a
// fresh deployment builds the frontend before the API is necessarily live, so
// prerendering here would make the first deploy fail on an unreachable API.
export const dynamic = "force-dynamic";

const GENE_LABEL: Record<Gene, string> = {
  pfhrp2: "pfhrp2",
  pfhrp3: "pfhrp3",
  dual: "pfhrp2 + pfhrp3 (dual)",
};

function GenePanel({
  gene,
  estimate,
  pf7,
}: {
  gene: Gene;
  estimate: Estimate | undefined;
  pf7: Pf7Calls | undefined;
}) {
  return (
    <div className="panel px-5 py-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-semibold tracking-tight text-ink">
          {GENE_LABEL[gene]}
        </h3>
        {estimate && <EvidenceBadge evidenceClass={estimate.evidence_class} />}
      </div>

      {estimate?.posterior_mean != null ? (
        <>
          <dl className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="label">Observed frequency</dt>
              <dd className="numeric text-[15px] text-ink">
                {pct(estimate.observed_frequency)}
                <span className="ml-1.5 text-[11px] text-ink-muted">
                  {num(estimate.k)}/{num(estimate.n)}
                </span>
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="label flex items-center gap-1.5">
                Estimated prevalence <KindTag kind="estimate" />
              </dt>
              <dd className="numeric text-[15px] text-accent">
                {pct(estimate.posterior_mean)}
              </dd>
            </div>
          </dl>

          <div className="mt-3">
            <IntervalBar
              lower={estimate.ci_lower!}
              upper={estimate.ci_upper!}
              mean={estimate.posterior_mean}
              observed={estimate.observed_frequency}
            />
            <div className="mt-1.5 flex justify-between text-[10.5px] text-ink-muted">
              <span>0%</span>
              <span className="numeric">
                95% CrI {pct(estimate.ci_lower)}–{pct(estimate.ci_upper)}
              </span>
              <span>100%</span>
            </div>
          </div>

          <dl className="mt-3 space-y-1.5 border-t border-hairline pt-3">
            <div className="flex justify-between gap-3">
              <dt className="text-[11px] text-ink-muted">
                P(prevalence &gt; 5%)
              </dt>
              <dd className="numeric text-[11.5px] text-ink">
                {estimate.p_above_threshold?.toFixed(3)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[11px] text-ink-muted">Effective sample size</dt>
              <dd className="numeric text-[11.5px] text-ink-dim">
                {estimate.n_effective?.toFixed(1)}{" "}
                <span className="text-ink-muted">of {num(estimate.n)}</span>
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[11px] text-ink-muted">
                Surveys · sites · mean year
              </dt>
              <dd className="numeric text-[11.5px] text-ink-dim">
                {estimate.n_surveys} · {estimate.n_sites ?? "—"} ·{" "}
                {estimate.mean_survey_year?.toFixed(0) ?? "—"}
              </dd>
            </div>
            {estimate.posterior_mean_undiscounted != null && (
              <div className="flex justify-between gap-3">
                <dt className="text-[11px] text-ink-muted">
                  Without recency discount
                </dt>
                <dd className="numeric text-[11.5px] text-ink-dim">
                  {pct(estimate.posterior_mean_undiscounted)}
                </dd>
              </div>
            )}
          </dl>
        </>
      ) : (
        <div className="rounded-sm border border-hairline bg-panel-raised/40 px-3 py-3">
          <p className="text-[12px] leading-snug text-ink-dim">
            {estimate
              ? evidenceHelp(estimate.evidence_class)
              : "No survey evidence for this gene in this region."}
          </p>
          {estimate && estimate.k > 0 && (
            <p className="numeric mt-2 text-[12px] text-signal-mid">
              {num(estimate.k)} deletion(s) reported across {num(estimate.n)}{" "}
              tested
            </p>
          )}
          {estimate?.excluded_surveys ? (
            <p className="mt-1.5 text-[11px] text-ink-muted">
              {estimate.excluded_surveys} survey(s) excluded from prevalence
              estimation.
            </p>
          ) : null}
        </div>
      )}

      {pf7 && (
        <div className="mt-3 border-t border-hairline pt-3">
          <div className="mb-2 flex items-center gap-1.5">
            <span className="label">Genomic calls (Pf7)</span>
            <KindTag kind="observed" />
          </div>
          <div className="flex gap-0.5 overflow-hidden rounded-sm">
            {[
              { n: pf7.n_nodel, colour: "#155e75", title: "No deletion" },
              { n: pf7.n_del, colour: "#dc2626", title: "Deletion" },
              { n: pf7.n_uncallable, colour: "#334155", title: "Uncallable" },
            ]
              .filter((s) => s.n > 0)
              .map((s) => (
                <div
                  key={s.title}
                  title={`${s.title}: ${num(s.n)}`}
                  className="h-2"
                  style={{
                    background: s.colour,
                    width: `${(s.n / Math.max(1, pf7.n_samples)) * 100}%`,
                  }}
                />
              ))}
          </div>
          <dl className="mt-2 grid grid-cols-3 gap-2">
            <div>
              <dt className="text-[10.5px] text-ink-muted">No deletion</dt>
              <dd className="numeric text-[12px] text-ink-dim">
                {num(pf7.n_nodel)}
              </dd>
            </div>
            <div>
              <dt className="text-[10.5px] text-ink-muted">Deletion</dt>
              <dd className="numeric text-[12px] text-signal-high">
                {num(pf7.n_del)}
              </dd>
            </div>
            <div>
              <dt className="text-[10.5px] text-ink-muted">Uncallable</dt>
              <dd className="numeric text-[12px] text-ink-dim">
                {num(pf7.n_uncallable)}
              </dd>
            </div>
          </dl>
          <p className="mt-2 text-[10.5px] leading-snug text-ink-muted">
            {pct(pf7.callability_rate, 0)} of {num(pf7.n_samples)} samples
            resolved, {pf7.first_year ?? "—"}–{pf7.last_year ?? "—"}, across{" "}
            {pf7.n_studies} studies. Uncallable samples are not evidence of an
            intact gene.
          </p>
        </div>
      )}
    </div>
  );
}

export default async function RegionPage({
  params,
}: {
  params: Promise<{ regionId: string }>;
}) {
  const { regionId } = await params;
  let region;
  try {
    region = await getRegion(regionId);
  } catch (error) {
    // A missing region and an unreachable API are different failures. Treating
    // both as 404 would tell a reader that a region does not exist when the
    // backend is merely asleep.
    const message = error instanceof Error ? error.message : String(error);
    if (/failed: 404/.test(message)) {
      notFound();
    }
    return (
      <DataUnavailable
        page={`Region ${regionId}`}
        detail={message}
      />
    );
  }

  const byGene = (gene: Gene) => ({
    estimate: region.estimates.find(
      (e) => e.gene === gene && e.stream === "who_mtm",
    ),
    pf7: region.pf7.find((p) => p.gene === gene),
  });

  const maxTests = Math.max(
    1,
    ...region.timeline.map((t) => Math.max(t.survey_tests, t.genomic_samples)),
  );

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <nav className="mb-3">
        <Link
          href="/regions"
          className="transition-quick text-[11px] text-ink-muted hover:text-accent"
        >
          ← All regions
        </Link>
      </nav>

      <header className="mb-5">
        <h1 className="section-heading text-[25px] text-ink sm:text-[29px]">
          {region.admin1}
        </h1>
        <p className="mt-0.5 text-[13px] text-ink-dim">
          {region.country}
          <span className="numeric ml-2 text-[11px] text-ink-muted">
            {region.region_id} · {region.centroid_lat.toFixed(2)},{" "}
            {region.centroid_lon.toFixed(2)} ·{" "}
            {num(Math.round(region.area_km2))} km²
          </span>
        </p>
      </header>

      <div className="mb-5 grid grid-cols-1 gap-3 lg:grid-cols-3">
        {(["pfhrp2", "pfhrp3", "dual"] as Gene[]).map((gene) => {
          const { estimate, pf7 } = byGene(gene);
          return (
            <GenePanel key={gene} gene={gene} estimate={estimate} pf7={pf7} />
          );
        })}
      </div>

      {region.timeline.length > 0 && (
        <div className="mb-5">
          <Panel
            title="Evidence timeline"
            subtitle="Sparse by nature — shown as discrete years of evidence, not a trend"
          >
            <div className="flex items-end gap-1.5 overflow-x-auto pb-1">
              {region.timeline.map((point) => (
                <div
                  key={point.year}
                  className="flex min-w-[26px] flex-1 flex-col items-center gap-1"
                  title={`${point.year}: ${point.survey_tests} survey tests (${point.survey_deletions} deletions), ${point.genomic_samples} genomic samples (${point.genomic_callable} callable)`}
                >
                  <div className="flex h-24 w-full items-end justify-center gap-0.5">
                    <div
                      className="w-1/2 bg-accent/70"
                      style={{
                        height: `${(point.survey_tests / maxTests) * 100}%`,
                        minHeight: point.survey_tests > 0 ? 2 : 0,
                      }}
                    />
                    <div
                      className="w-1/2 bg-ink-dim/40"
                      style={{
                        height: `${(point.genomic_samples / maxTests) * 100}%`,
                        minHeight: point.genomic_samples > 0 ? 2 : 0,
                      }}
                    />
                  </div>
                  <span className="numeric text-[9.5px] text-ink-muted">
                    {String(point.year).slice(2)}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-4">
              <span className="flex items-center gap-1.5 text-[11px] text-ink-dim">
                <span className="h-2 w-2 bg-accent/70" /> Survey tests
              </span>
              <span className="flex items-center gap-1.5 text-[11px] text-ink-dim">
                <span className="h-2 w-2 bg-ink-dim/40" /> Genomic samples
              </span>
            </div>
          </Panel>
        </div>
      )}

      {region.surveys.length > 0 && (
        <div className="mb-5">
          <Panel
            title="Survey evidence"
            subtitle="Every contributing study, with its citation and whether it entered the estimate"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[840px] text-left">
                <thead>
                  <tr className="border-b border-hairline">
                    <th className="label pb-2 font-normal">Study · site</th>
                    <th className="label pb-2 font-normal">Gene</th>
                    <th className="label pb-2 text-right font-normal">Years</th>
                    <th className="label pb-2 text-right font-normal">Tested</th>
                    <th className="label pb-2 text-right font-normal">Deleted</th>
                    <th className="label pb-2 text-right font-normal">Observed</th>
                    <th className="label pb-2 pl-4 font-normal">
                      In prevalence estimate
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {region.surveys.map((survey) => (
                    <tr
                      key={survey.survey_id}
                      className="border-b border-hairline/60 align-top"
                    >
                      <td className="py-2">
                        <span className="text-[12px] text-ink">
                          {survey.site_name || survey.study_id}
                        </span>
                        <div className="mt-0.5 flex gap-2 text-[10.5px] text-ink-muted">
                          <span>{survey.survey_type.replace(/_/g, " ")}</span>
                          <span>·</span>
                          <span>{survey.patient_type}</span>
                          {survey.citation_url && (
                            <>
                              <span>·</span>
                              <a
                                href={survey.citation_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="transition-quick text-accent hover:text-accent-bright"
                              >
                                source
                              </a>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2 text-[11.5px] text-ink-dim">
                        {survey.gene}
                      </td>
                      <td className="numeric py-2 text-right text-[11.5px] text-ink-dim">
                        {survey.year_start === survey.year_end
                          ? survey.year_start
                          : `${survey.year_start}–${survey.year_end}`}
                      </td>
                      <td className="numeric py-2 text-right text-[12px] text-ink-dim">
                        {num(survey.n_tested)}
                      </td>
                      <td className="numeric py-2 text-right text-[12px] text-ink-dim">
                        {num(survey.n_deleted)}
                      </td>
                      <td className="numeric py-2 text-right text-[12px] text-ink">
                        {pct(survey.observed_frequency)}
                      </td>
                      <td className="py-2 pl-4">
                        {survey.include_in_prevalence ? (
                          <span className="text-[11.5px] text-accent">Yes</span>
                        ) : (
                          <div className="max-w-xs">
                            <span className="text-[11.5px] text-signal-low">
                              Excluded
                            </span>
                            <p className="mt-0.5 text-[10.5px] leading-snug text-ink-muted">
                              {survey.exclusion_reason}
                            </p>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}

      <Panel title="Limitations" subtitle="Applying to the figures on this page">
        <ul className="space-y-1.5">
          {region.limitations.map((limitation) => (
            <li
              key={limitation}
              className="text-[11.5px] leading-snug text-ink-muted"
            >
              · {limitation}
            </li>
          ))}
        </ul>
        <div className="mt-3 border-t border-hairline pt-3">
          <span className="label">Provenance</span>
          <ul className="mt-1.5 space-y-1">
            {region.provenance.map((p) => (
              <li key={p.stream} className="text-[11px] text-ink-dim">
                {p.source} · snapshot {p.snapshot}
              </li>
            ))}
          </ul>
        </div>
      </Panel>
    </div>
  );
}
