import { SamplingEngine } from "@/components/sampling-engine";
import { getAllocation } from "@/lib/api";
import { DataUnavailable } from "@/components/data-unavailable";
import { PageHeader } from "@/components/primitives";

// Rendered at request time, not build time. These pages read the API, and a
// fresh deployment builds the frontend before the API is necessarily live, so
// prerendering here would make the first deploy fail on an unreachable API.
export const dynamic = "force-dynamic";

async function SamplingPageContent() {
  const allocation = await getAllocation(900, "pfhrp2");

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <PageHeader eyebrow="Allocate a budget" title="Adaptive sampling engine">
          Given a hypothetical sampling budget, where would additional genomic
          sampling buy the most information — and does targeting actually beat
          simpler allocation rules? Expected gains are computed exactly under the
          Beta-Binomial predictive distribution, not simulated.
        </PageHeader>

      <SamplingEngine initial={allocation} />
    </div>
  );
}


/**
 * Fail soft: an unreachable API renders a visible "data unavailable" state
 * rather than a 500. On a free-tier deployment the backend spins down when
 * idle, so a cold visit must not show a server error page.
 */
export default async function SamplingPage() {
  try {
    return await SamplingPageContent();
  } catch (error) {
    return (
      <DataUnavailable
        page="The sampling engine"
        detail={error instanceof Error ? error.message : String(error)}
      />
    );
  }
}
