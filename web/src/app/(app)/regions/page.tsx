import Link from "next/link";
import { EvidenceBadge, Panel, num, pct } from "@/components/primitives";
import { getRegions } from "@/lib/api";
import { DataUnavailable } from "@/components/data-unavailable";

// Rendered at request time, not build time. These pages read the API, and a
// fresh deployment builds the frontend before the API is necessarily live, so
// prerendering here would make the first deploy fail on an unreachable API.
export const dynamic = "force-dynamic";

async function RegionsPageContent() {
  const regions = await getRegions("pfhrp2");

  const order = {
    sufficient: 0,
    limited: 1,
    detection_only: 2,
    insufficient_evidence: 3,
  } as const;

  const sorted = [...regions].sort((a, b) => {
    const ae = a.estimate;
    const be = b.estimate;
    const ao = ae ? order[ae.evidence_class] : 4;
    const bo = be ? order[be.evidence_class] : 4;
    if (ao !== bo) return ao - bo;
    return (be?.posterior_mean ?? -1) - (ae?.posterior_mean ?? -1);
  });

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <header className="mb-5">
        <h1 className="text-[20px] font-semibold tracking-tight text-ink">
          Regional intelligence
        </h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-dim">
          Every admin-1 region carrying either evidence stream. Observed
          frequencies and estimated prevalence are shown side by side; regions
          without usable evidence are listed rather than hidden, because their
          prevalence is unknown, not low.
        </p>
      </header>

      <Panel
        title={`${num(regions.length)} regions`}
        subtitle="Sorted by evidence strength, then by estimated pfhrp2 prevalence"
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left">
            <thead>
              <tr className="border-b border-hairline">
                <th className="label pb-2 font-normal">Region</th>
                <th className="label pb-2 text-right font-normal">Tested</th>
                <th className="label pb-2 text-right font-normal">Deletions</th>
                <th className="label pb-2 text-right font-normal">Observed</th>
                <th className="label pb-2 text-right font-normal">Estimated</th>
                <th className="label pb-2 text-right font-normal">95% CrI</th>
                <th className="label pb-2 text-right font-normal">Genomic</th>
                <th className="label pb-2 text-right font-normal">Callable</th>
                <th className="label pb-2 pl-4 font-normal">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((region) => {
                const e = region.estimate;
                const pf7 = region.pf7;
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
                      {e ? num(e.n) : "—"}
                    </td>
                    <td className="numeric py-2 text-right text-[12px] text-ink-dim">
                      {e ? num(e.k) : "—"}
                    </td>
                    <td className="numeric py-2 text-right text-[12px] text-ink-dim">
                      {pct(e?.observed_frequency)}
                    </td>
                    <td className="numeric py-2 text-right text-[12px] text-accent">
                      {pct(e?.posterior_mean)}
                    </td>
                    <td className="numeric py-2 text-right text-[11.5px] text-ink-muted">
                      {e?.ci_lower != null
                        ? `${pct(e.ci_lower)}–${pct(e.ci_upper)}`
                        : "—"}
                    </td>
                    <td className="numeric py-2 text-right text-[12px] text-ink-dim">
                      {pf7 ? num(pf7.n_samples) : "—"}
                    </td>
                    <td className="numeric py-2 text-right text-[12px] text-ink-dim">
                      {pf7 ? pct(pf7.callability_rate, 0) : "—"}
                    </td>
                    <td className="py-2 pl-4">
                      {e ? (
                        <EvidenceBadge evidenceClass={e.evidence_class} />
                      ) : (
                        <EvidenceBadge evidenceClass="insufficient_evidence" />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}


/**
 * Fail soft: an unreachable API renders a visible "data unavailable" state
 * rather than a 500. On a free-tier deployment the backend spins down when
 * idle, so a cold visit must not show a server error page.
 */
export default async function RegionsPage() {
  try {
    return await RegionsPageContent();
  } catch (error) {
    return (
      <DataUnavailable
        page="Region explorer"
        detail={error instanceof Error ? error.message : String(error)}
      />
    );
  }
}
