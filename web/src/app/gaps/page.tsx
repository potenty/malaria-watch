import { PhasePlaceholder } from "@/components/phase-placeholder";

export default function GapsPage() {
  return (
    <PhasePlaceholder
      title="Surveillance gap identification"
      phase="Phase 3"
      summary="Where additional genomic surveillance would be most valuable, and why — with every score decomposed into the data that produced it."
      planned={[
        "Five scored components, each with a published formula: estimate uncertainty, credible signal above the 5% threshold, evidence deficit, staleness, and neighbouring-region signal.",
        "Regions with no usable evidence score high, never low: insufficient data is a reason to look, not a reason to relax.",
        "User-adjustable component weights, with the default framework labelled as such and the weighted and unweighted rankings shown together.",
        "Per-region derivation in plain sentences naming the contributing data — sample counts, callability, last year sampled, neighbouring signal.",
        "Optional burden weighting from MAP PfPR2-10 and all-age Pf mortality rasters, off by default and labelled by the age basis each actually measures.",
      ]}
    />
  );
}
