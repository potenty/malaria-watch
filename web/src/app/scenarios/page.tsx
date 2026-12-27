import { ScenarioLab } from "@/components/scenario-lab";
import { getDefaultScenarios } from "@/lib/api";

export const revalidate = 300;

export default async function ScenariosPage() {
  const initial = await getDefaultScenarios();

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-6 lg:px-8">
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
