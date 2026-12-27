import { PhasePlaceholder } from "@/components/phase-placeholder";

export default function SamplingPage() {
  return (
    <PhasePlaceholder
      title="Adaptive sampling engine"
      phase="Phase 4"
      summary="Given a hypothetical sampling budget, where would additional genomic sampling buy the most information — and how does that compare with simpler allocation rules?"
      planned={[
        "Expected information gain computed exactly under the Beta-Binomial predictive distribution: expected reduction in posterior variance, in entropy, and in threshold-misclassification probability.",
        "Greedy marginal-gain allocation over a budget, subject to a minimum viable batch per site and per-region capacity caps.",
        "Four baselines for comparison: random, prevalence-proportional, coverage-based, and uniform.",
        "Per-recommendation reasoning: samples allocated, expected information gain, expected narrowing of the credible interval, and why the region was selected.",
        "Results labelled as model-based expectations under stated assumptions, never as predicted field outcomes.",
      ]}
    />
  );
}
