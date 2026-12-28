import { SamplingEngine } from "@/components/sampling-engine";
import { getAllocation } from "@/lib/api";

// Rendered at request time, not build time. These pages read the API, and a
// fresh deployment builds the frontend before the API is necessarily live, so
// prerendering here would make the first deploy fail on an unreachable API.
export const dynamic = "force-dynamic";

export default async function SamplingPage() {
  const allocation = await getAllocation(900, "pfhrp2");

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <header className="mb-5">
        <h1 className="text-[20px] font-semibold tracking-tight text-ink">
          Adaptive sampling engine
        </h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-dim">
          Given a hypothetical sampling budget, where would additional genomic
          sampling buy the most information — and does targeting actually beat
          simpler allocation rules? Expected gains are computed exactly under the
          Beta-Binomial predictive distribution, not simulated.
        </p>
      </header>

      <SamplingEngine initial={allocation} />
    </div>
  );
}
