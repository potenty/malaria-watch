import { PhasePlaceholder } from "@/components/phase-placeholder";

export default function ScenariosPage() {
  return (
    <PhasePlaceholder
      title="Scenario laboratory"
      phase="Phase 4"
      summary="Vary the budget, geographic focus, target gene, allocation strategy, constraints and optimisation objective, then compare the consequences side by side."
      planned={[
        "Configurable scenarios across budget, geography, gene, strategy, sampling constraints and objective.",
        "Side-by-side comparison of surveillance coverage and estimated uncertainty under each configuration.",
        "Explicit trade-off explanations rather than a single ranked winner.",
        "Every scenario banner-labelled as hypothetical.",
      ]}
    />
  );
}
