import { Panel, num, pct } from "@/components/primitives";
import { getMeta } from "@/lib/api";
import { DataUnavailable } from "@/components/data-unavailable";

// Rendered at request time, not build time. These pages read the API, and a
// fresh deployment builds the frontend before the API is necessarily live, so
// prerendering here would make the first deploy fail on an unreachable API.
export const dynamic = "force-dynamic";

async function MethodsPageContent() {
  const meta = await getMeta();

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <header className="mb-5">
        <h1 className="text-[20px] font-semibold tracking-tight text-ink">
          Methods and provenance
        </h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-dim">
          What the figures in this application mean, where they came from, and
          what they cannot support. MalariaWatch is decision support for
          surveillance prioritisation; it does not diagnose malaria or detect
          deletions in individual patients.
        </p>
      </header>

      <div className="space-y-5">
        <Panel title="Data sources">
          <div className="space-y-4">
            {meta.sources.map((source) => (
              <div key={source.stream}>
                <h3 className="text-[12.5px] font-semibold text-ink">
                  {source.label}
                </h3>
                <p className="numeric mt-0.5 text-[11px] text-ink-muted">
                  snapshot {source.snapshot}
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-dim">
                  {source.role}
                </p>
                {source.note && (
                  <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                    {source.note}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          title="Deletion-call definitions"
          subtitle="The distinction that governs every denominator in this application"
        >
          <dl className="space-y-2.5 text-[12px] leading-relaxed">
            <div>
              <dt className="text-ink">no deletion (nodel)</dt>
              <dd className="text-ink-dim">
                The gene was genotyped and found intact.
              </dd>
            </div>
            <div>
              <dt className="text-ink">deletion (del)</dt>
              <dd className="text-ink-dim">
                The gene was genotyped and found deleted.
              </dd>
            </div>
            <div>
              <dt className="text-signal-mid">uncallable</dt>
              <dd className="text-ink-dim">
                No genotype could be determined. This is{" "}
                <span className="text-ink">not</span> evidence of an intact gene
                and is never counted as one. Denominators use resolved calls only,
                and callability is reported alongside every genomic figure. In
                this dataset{" "}
                <span className="numeric">
                  {num(meta.total_uncallable_calls.pfhrp2)}
                </span>{" "}
                pfhrp2 calls are unresolved —{" "}
                {pct(
                  meta.total_uncallable_calls.pfhrp2 /
                    (meta.total_uncallable_calls.pfhrp2 +
                      meta.total_callable_calls.pfhrp2),
                  0,
                )}{" "}
                of all samples.
              </dd>
            </div>
          </dl>
          <p className="mt-3 border-t border-hairline pt-3 text-[11.5px] leading-relaxed text-ink-muted">
            pfhrp2, pfhrp3 and dual deletions are three distinct quantities. They
            are never summed, conflated, or derived from one another.
          </p>
        </Panel>

        <Panel
          title="Estimating prevalence"
          subtitle="Observed frequency and estimated prevalence are different quantities"
        >
          <div className="space-y-3 text-[12px] leading-relaxed text-ink-dim">
            <p>
              <span className="text-ink">Observed frequency</span> is the measured
              ratio of deletions to tested samples. It is a count, not a model
              output.
            </p>
            <p>
              <span className="text-ink">Estimated prevalence</span> is the mean of
              a Beta posterior with a Jeffreys Beta(0.5, 0.5) prior. The prior is
              chosen so that a single-sample case report yields a wide interval
              rather than a point estimate of 100%.
            </p>
            <p>
              <span className="text-ink">Cluster adjustment.</span> Deletion
              prevalence is spatially clustered, so pooling several survey sites
              within a region as independent trials would overstate precision. A
              design effect of 1 + (sites − 1) × ICC discounts the effective sample
              size, with ICC ={" "}
              <span className="numeric">{meta.parameters.icc}</span> following
              DRpower (MRC-IDE).
            </p>
            <p>
              <span className="text-ink">Recency discounting.</span> Deletion
              prevalence is not static, and the usable evidence has a median year
              of <span className="numeric">{meta.median_survey_year}</span> with
              only <span className="numeric">{meta.surveys_since_2021}</span>{" "}
              surveys from 2021 onward. Each survey&apos;s contribution is weighted by
              exp(−ln2 × age ÷ half-life), with a half-life of{" "}
              <span className="numeric">
                {meta.parameters.recency_half_life_years}
              </span>{" "}
              years. Older evidence therefore produces wider credible intervals,
              which raises a region&apos;s surveillance priority through the statistics
              rather than as a separate adjustment. The undiscounted estimate is
              reported alongside for comparison.
            </p>
            <p>
              <span className="text-ink">
                Discounting never erases a detection.
              </span>{" "}
              Age weakens an estimate of prevalence; it does not retract a
              confirmed finding. An old positive result stays visible and stays a
              signal.
            </p>
            <p>
              <span className="text-ink">P(prevalence &gt; 5%)</span> is reported
              because 5% is the WHO threshold at which switching away from
              HRP2-only rapid diagnostic tests is considered, which makes the
              uncertainty decision-relevant rather than decorative.
            </p>
          </div>
        </Panel>

        <Panel
          title="Which surveys enter an estimate"
          subtitle={`${num(meta.usable_surveys)} usable, ${num(meta.excluded_surveys)} excluded`}
        >
          <p className="mb-3 text-[12px] leading-relaxed text-ink-dim">
            Surveys whose sampling design biases the deletion proportion are kept
            and shown, but excluded from prevalence estimation. The reason travels
            with each row so the application can explain its own exclusions.
          </p>
          <dl className="space-y-2.5 text-[11.5px] leading-relaxed">
            <div>
              <dt className="text-ink">Discordant-only selection</dt>
              <dd className="text-ink-dim">
                Samples pre-selected for HRP2-negative, pLDH-positive RDT
                discordance. Upward-biased by construction.
              </dd>
            </div>
            <div>
              <dt className="text-ink">Returning travellers</dt>
              <dd className="text-ink-dim">
                The recorded site is the diagnosing clinic, not the location of
                transmission, so the result cannot be placed geographically.
              </dd>
            </div>
            <div>
              <dt className="text-ink">Below minimum sample size</dt>
              <dd className="text-ink-dim">
                Fewer than {num(meta.parameters.min_survey_n as number)} tested
                samples, including single-patient case reports.
              </dd>
            </div>
            <div>
              <dt className="text-ink">HRP2-RDT sampling frame (all of Pf7)</dt>
              <dd className="text-ink-dim">
                Enrolment conditioned on a positive HRP2 test, which is the very
                protein whose absence is being measured.
              </dd>
            </div>
          </dl>
        </Panel>

        <Panel
          title="Evidence classes"
          subtitle="How a region is allowed to be rendered"
        >
          <dl className="space-y-2.5 text-[11.5px] leading-relaxed">
            <div>
              <dt className="text-accent">Sufficient</dt>
              <dd className="text-ink-dim">
                Effective sample size of at least{" "}
                {num(meta.parameters.evidence_sufficient_n as number)} and a
                credible interval no wider than{" "}
                {pct(meta.parameters.evidence_sufficient_ci_width as number, 0)}.
                Rendered on the signal colour ramp.
              </dd>
            </div>
            <div>
              <dt className="text-signal-low">Limited</dt>
              <dd className="text-ink-dim">
                Usable evidence that is under-powered or imprecise.
              </dd>
            </div>
            <div>
              <dt className="text-signal-mid">Detection only</dt>
              <dd className="text-ink-dim">
                Deletions confirmed, but no usable denominator. Shown as a
                detection marker with no prevalence figure.
              </dd>
            </div>
            <div>
              <dt className="text-ink-dim">Insufficient evidence</dt>
              <dd className="text-ink-dim">
                Too little usable evidence to estimate prevalence. Rendered as a
                neutral hatch, never on the signal ramp.{" "}
                <span className="text-ink">
                  This is not a finding of low risk
                </span>{" "}
                — it means prevalence here is unknown. Currently{" "}
                <span className="numeric">
                  {num(meta.regions_insufficient_evidence)}
                </span>{" "}
                of <span className="numeric">{num(meta.regions_total)}</span>{" "}
                regions.
              </dd>
            </div>
          </dl>
        </Panel>

        <Panel title="Limitations">
          <ul className="space-y-2">
            {meta.limitations.map((limitation) => (
              <li
                key={limitation}
                className="flex gap-2 text-[12px] leading-relaxed text-ink-dim"
              >
                <span className="text-ink-muted">·</span>
                <span>{limitation}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel
          title="Reproducibility"
          subtitle="Every figure traces to a recorded pipeline run"
        >
          <dl className="space-y-2">
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-[11.5px] text-ink-muted">Dataset generated</dt>
              <dd className="numeric text-[11.5px] text-ink-dim">
                {meta.generated_at}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-[11.5px] text-ink-muted">Pipeline commit</dt>
              <dd className="numeric text-[11.5px] text-ink-dim">
                {meta.pipeline_git_sha?.slice(0, 12) ?? "—"}
              </dd>
            </div>
          </dl>
          <div className="mt-3 border-t border-hairline pt-3">
            <span className="label">Analytic parameters</span>
            <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
              {Object.entries(meta.parameters).map(([key, value]) => (
                <div key={key} className="flex justify-between gap-3">
                  <dt className="text-[11px] text-ink-muted">
                    {key.replace(/_/g, " ")}
                  </dt>
                  <dd className="numeric text-[11px] text-ink-dim">
                    {String(value)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-muted">
            The pipeline records the SHA-256 of every raw input, the parameters
            above, row counts in and out, and every dropped row with its reason,
            in data/processed/manifest.json.
          </p>
        </Panel>
      </div>
    </div>
  );
}


/**
 * Fail soft: an unreachable API renders a visible "data unavailable" state
 * rather than a 500. On a free-tier deployment the backend spins down when
 * idle, so a cold visit must not show a server error page.
 */
export default async function MethodsPage() {
  try {
    return await MethodsPageContent();
  } catch (error) {
    return (
      <DataUnavailable
        page="Methods and provenance"
        detail={error instanceof Error ? error.message : String(error)}
      />
    );
  }
}
