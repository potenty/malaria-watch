import { PhasePlaceholder } from "@/components/phase-placeholder";

export default function EvidencePage() {
  return (
    <PhasePlaceholder
      title="Validation and evidence centre"
      phase="Phase 5"
      summary="Retrospective evidence on whether the adaptive strategy actually outperforms the baselines. This page will show recorded experiment outputs only."
      planned={[
        "Geographic holdout: strategies see only the training regions, so none can benefit from having seen a region already.",
        "Simulated collection draws from the real held-out survey records rather than from a generative model.",
        "Metrics: error against the full-data estimate, mean credible-interval width, threshold-classification accuracy, empirical interval coverage, and regions moved out of insufficient evidence.",
        "At least 200 seeds per strategy-and-budget cell, reported as mean with dispersion and paired differences.",
        "Robustness sweeps over the intra-cluster correlation, the prior, the recency half-life, the holdout fraction and the minimum batch size.",
        "A stated ceiling: performance is only measurable where surveys already exist, which biases evaluation toward already-sampled regions.",
        "If the adaptive strategy does not beat the baselines, this page will say so.",
      ]}
    />
  );
}
