import { ScenarioLab } from "@/components/scenario-lab";
import { getDefaultScenarios } from "@/lib/api";
import { DataUnavailable } from "@/components/data-unavailable";

// Rendered at request time, not build time. These pages read the API, and a
// fresh deployment builds the frontend before the API is necessarily live, so
// prerendering here would make the first deploy fail on an unreachable API.
export const dynamic = "force-dynamic";

async function ScenariosPageContent() {
  const initial = await getDefaultScenarios();

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <header className="mb-5">
        <h1 className="text-[20px] font-semibold tracking-tight text-ink">
          Scenario laboratory
        </h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-dim">
          Vary the budget, target gene, allocation strategy, optimisation
          objective and geographic focus, then compare the consequences side by
          side. The point is not to find a winner but to see what each choice
          trades away.
        </p>
      </header>

      <ScenarioLab initial={initial} />
    </div>
  );
}


/**
 * Fail soft: an unreachable API renders a visible "data unavailable" state
 * rather than a 500. On a free-tier deployment the backend spins down when
 * idle, so a cold visit must not show a server error page.
 */
export default async function ScenariosPage() {
  try {
    return await ScenariosPageContent();
  } catch (error) {
    return (
      <DataUnavailable
        page="The scenario laboratory"
        detail={error instanceof Error ? error.message : String(error)}
      />
    );
  }
}
