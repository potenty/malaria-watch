import Link from "next/link";
import { HeroField } from "@/components/hero-field";
import { RegionSearch } from "@/components/region-search";
import { ValidationHeadline } from "@/components/validation-headline";
import {
  CountUp,
  RegionDotGrid,
  StreamOverlap,
} from "@/components/figures";
import { KindTag, num } from "@/components/primitives";
import { getGaps, getMeta, getValidation } from "@/lib/api";

/**
 * The landing page: a full-viewport hero, then short summary sections that lead
 * into the full pages rather than duplicating the dashboard.
 *
 * Data is fetched with allSettled, deliberately. The hero carries the product's
 * primary action and must render whether or not the API is awake, so a failed
 * fetch degrades only the section that needed it, never the page.
 *
 * HeroField does all its work in an effect, so it server-renders to a bare
 * <canvas> and cannot block first paint; a CSS ground sits beneath it for the
 * no-WebGL case.
 */
export const dynamic = "force-dynamic";

const NAV = [
  { href: "/methods", label: "How it works" },
  { href: "/evidence", label: "Does it work?" },
  { href: "/gaps", label: "Gaps" },
  { href: "/sampling", label: "Sampling" },
  { href: "/regions", label: "Regions" },
];

const CLOSING = [
  {
    href: "/gaps",
    label: "Gaps",
    blurb: "Which regions to survey next, and the formula behind each score.",
  },
  {
    href: "/sampling",
    label: "Sampling",
    blurb: "Allocate a budget under an objective you choose.",
  },
  {
    href: "/regions",
    label: "Regions",
    blurb: "Every region, its surveys and its posterior.",
  },
  {
    href: "/evidence",
    label: "Evidence",
    blurb: "The pre-registered holdout, in full.",
  },
];

export default async function Landing() {
  const [metaResult, gapsResult, validationResult] = await Promise.allSettled([
    getMeta(),
    getGaps("pfhrp2"),
    getValidation(),
  ]);

  const meta = metaResult.status === "fulfilled" ? metaResult.value : null;
  const gaps = gapsResult.status === "fulfilled" ? gapsResult.value : null;
  const validation =
    validationResult.status === "fulfilled" ? validationResult.value : null;

  const gapCounts = new Map<string, number>();
  for (const region of gaps?.regions ?? []) {
    gapCounts.set(region.gap_type, (gapCounts.get(region.gap_type) ?? 0) + 1);
  }
  const neverSurveyed =
    (gapCounts.get("genomic_only") ?? 0) + (gapCounts.get("no_evidence") ?? 0);
  const totalRegions = gaps?.regions.length ?? meta?.regions_total ?? null;

  return (
    <>
      {/* ================================ Hero ============================ */}
      <section className="relative flex min-h-dvh w-full flex-col overflow-hidden bg-canvas">
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(120% 90% at 20% 15%, #0b2230 0%, #091525 45%, #060a12 100%)",
          }}
        />
        <HeroField />

        {/* Legibility scrim. The 0.46 mid band is what the measured contrast
            against a fully revealed ring required, not a taste call. */}
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(6,10,18,0.72) 0%, rgba(6,10,18,0.46) 34%, rgba(6,10,18,0.46) 56%, rgba(6,10,18,0.78) 80%, rgba(6,10,18,0.95) 100%)",
          }}
        />

        <div className="relative flex min-h-dvh flex-col">
          <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 sm:px-8 sm:py-5">
            <Link href="/dashboard" className="flex items-center gap-2">
              <span
                aria-hidden
                className="h-1.5 w-1.5 rounded-full bg-accent"
                style={{ boxShadow: "0 0 10px var(--accent)" }}
              />
              <span className="text-[12px] font-medium tracking-tight text-ink">
                MalariaWatch
              </span>
            </Link>
            <nav className="flex flex-wrap items-center gap-x-5 gap-y-1.5 sm:ml-auto">
              {NAV.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className="transition-quick text-[12px] text-ink-dim hover:text-ink"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </header>

          <div className="flex min-h-0 flex-1 flex-col justify-center gap-7 px-5 py-6 sm:px-8">
            <h1 className="hero-display max-w-[13ch] text-ink">
              where is
              <br />
              malaria
              <br />
              invisible?
            </h1>

            {/* The primary action: try the tool without navigating first. */}
            <RegionSearch />
          </div>

          <div className="grid shrink-0 grid-cols-1 items-end gap-6 px-5 pb-12 sm:px-8 sm:pb-14 lg:grid-cols-[minmax(0,44ch)_1fr]">
            <p className="text-[13px] leading-relaxed text-ink-dim sm:text-[13.5px]">
              Malaria rapid tests look for a protein some parasites no longer
              make. In{" "}
              <span className="numeric text-ink">
                {neverSurveyed > 0 && totalRegions
                  ? `${neverSurveyed} of ${totalRegions} regions`
                  : "most regions"}
              </span>{" "}
              nobody has checked whether the tests still work. MalariaWatch
              shows where deletions have been found and where to look next.
            </p>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap lg:justify-end">
              <HeroLink href="/dashboard">
                Where have deletions been found?
              </HeroLink>
              <HeroLink href="/sampling">Prioritise a survey budget</HeroLink>
            </div>
          </div>

          <div className="pointer-events-none absolute right-0 bottom-3 left-0 flex justify-center">
            <span className="label flex items-center gap-2 text-ink-muted">
              <span className="scroll-cue" aria-hidden>
                ↓
              </span>
              More below
            </span>
          </div>
        </div>
      </section>

      {/* ========================== Summary sections ====================== */}
      <div className="mx-auto max-w-[1400px] px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <SectionHead
          eyebrow="What we tested"
          title="Does targeted sampling beat the obvious rule?"
        />
        {validation ? (
          <ValidationHeadline data={validation} />
        ) : (
          <Fallback
            href="/evidence"
            label="The validation summary needs the API, which did not respond."
          />
        )}

        <div className="mt-12">
          <SectionHead
            eyebrow="The evidence base"
            title="What the data actually covers"
          />
          {meta ? (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              {/* The proportion, drawn rather than asserted: one dot per
                  admin-1 region, dimmed where prevalence cannot be estimated. */}
              <div className="panel px-5 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="label">Evidence coverage</span>
                  <span className="text-[11px] text-ink-muted">
                    One dot per admin-1 region · pfhrp2
                  </span>
                </div>
                <div className="mt-3.5">
                  <RegionDotGrid
                    total={meta.regions_total}
                    dimmed={meta.regions_insufficient_evidence}
                    litLabel="have enough evidence to estimate prevalence"
                    dimmedLabel="insufficient evidence"
                  />
                </div>
                <p className="mt-3 border-t border-hairline pt-2.5 text-[11px] leading-snug text-ink-muted">
                  <span className="text-signal-low">
                    Not a finding of low risk.
                  </span>{" "}
                  A dimmed dot means prevalence there is unknown, not that it is
                  low. Those regions score{" "}
                  <span className="text-ink">high</span> on surveillance
                  priority for exactly that reason.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1">
                <Tally
                  label="Genomic samples"
                  value={meta.total_genomic_samples}
                  unit="Pf7 analysis set"
                  note={`${num(meta.regions_with_genomic_samples)} admin-1 regions sampled. Coverage and callability only — Pf7 is never used for prevalence.`}
                />
                <Tally
                  label="Survey tests · pfhrp2"
                  value={meta.total_survey_tests}
                  unit={`${num(meta.total_survey_deletions)} deletions`}
                  note={`${num(meta.usable_surveys)} usable surveys, ${num(meta.excluded_surveys)} excluded for bias or size — the exclusions are shown, not hidden.`}
                />
                <Tally
                  label="Regions with detections"
                  value={meta.regions_with_detections.pfhrp2}
                  unit="pfhrp2"
                  note={`pfhrp3 ${num(meta.regions_with_detections.pfhrp3)} · dual ${num(meta.regions_with_detections.dual)} — counted separately, never summed.`}
                />
              </div>
            </div>
          ) : (
            <Fallback
              href="/dashboard"
              label="The counts need the API, which did not respond."
            />
          )}
        </div>

        <div className="mt-12">
          <SectionHead
            eyebrow="Where the streams reach"
            title="Two surveillance streams, and how little they overlap"
          />
          {gaps ? (
            <>
              <div className="panel px-4 py-6 sm:px-8 sm:py-8">
                <StreamOverlap
                  surveyed={
                    (gapCounts.get("survey_only") ?? 0) +
                    (gapCounts.get("both_streams") ?? 0)
                  }
                  sequenced={
                    (gapCounts.get("genomic_only") ?? 0) +
                    (gapCounts.get("both_streams") ?? 0)
                  }
                  both={gapCounts.get("both_streams") ?? 0}
                  neither={gapCounts.get("no_evidence") ?? 0}
                />
              </div>
              <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-dim">
                Circle area is proportional to the number of regions and the
                centre distance is solved so the drawn overlap equals the real
                intersection — the lens is measured, not drawn to taste. Teal
                fill marks a prevalence survey; the dot overlay marks genomic
                sampling, the same encoding the map uses. Scattered marks are the{" "}
                <span className="numeric text-ink">
                  {num(gapCounts.get("no_evidence") ?? 0)}
                </span>{" "}
                regions neither stream reaches — unmeasured, which is not the
                same as low risk.{" "}
                <Link
                  href="/gaps"
                  className="transition-quick text-accent hover:text-accent-bright"
                >
                  See the full typology →
                </Link>
              </p>
            </>
          ) : (
            <Fallback
              href="/gaps"
              label="The typology needs the API, which did not respond."
            />
          )}
        </div>

        <div className="mt-12 grid grid-cols-1 gap-3 border-t border-hairline pt-7 sm:grid-cols-2 xl:grid-cols-4">
          {CLOSING.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="group panel panel-interactive transition-quick rounded-sm px-4 py-3.5 hover:border-accent/40"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="section-heading text-[15px] text-ink">
                  {item.label}
                </span>
                <span
                  aria-hidden
                  className="transition-quick text-accent group-hover:translate-x-0.5"
                >
                  →
                </span>
              </div>
              <p className="mt-1 text-[11.5px] leading-snug text-ink-muted">
                {item.blurb}
              </p>
            </Link>
          ))}
        </div>

        <p className="mt-8 max-w-4xl text-[11px] leading-relaxed text-ink-muted">
          MalariaWatch prioritises surveillance. It does not diagnose malaria,
          does not detect deletions in individual patients, and does not prevent
          transmission. Prevalence comes from WHO Malaria Threats Map surveys;
          MalariaGEN Pf7 supplies coverage and callability only, never
          prevalence.
        </p>
      </div>
    </>
  );
}

function SectionHead({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="mb-4">
      <span className="label text-accent">{eyebrow}</span>
      <h2 className="section-heading mt-1 text-[19px] text-ink sm:text-[22px]">
        {title}
      </h2>
    </div>
  );
}

/**
 * An observed count that climbs from zero as it scrolls into view, with its
 * unit and caveat beneath. The final value is in the server markup, so the
 * figure is legible without scripting and under reduced motion.
 */
function Tally({
  label,
  value,
  unit,
  note,
}: {
  label: string;
  value: number;
  unit: string;
  note: string;
}) {
  return (
    <div className="panel px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <span className="label">{label}</span>
        <KindTag kind="observed" />
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <CountUp
          value={value}
          className="numeric text-[28px] leading-none text-ink"
        />
        <span className="text-[11px] text-ink-muted">{unit}</span>
      </div>
      <p className="mt-2 text-[11px] leading-snug text-ink-muted">{note}</p>
    </div>
  );
}

function Fallback({ href, label }: { href: string; label: string }) {
  return (
    <div className="rounded-sm border border-hairline bg-panel px-4 py-3">
      <p className="text-[12.5px] text-ink-dim">
        {label}{" "}
        <Link
          href={href}
          className="transition-quick text-accent hover:text-accent-bright"
        >
          Open the full page →
        </Link>
      </p>
    </div>
  );
}

function HeroLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group transition-quick inline-flex items-center justify-between gap-3 rounded-sm border border-hairline bg-panel/50 px-4 py-3 text-[13px] text-ink-dim backdrop-blur-sm hover:border-accent/40 hover:text-ink sm:justify-start"
    >
      {children}
      <span
        aria-hidden
        className="transition-quick text-accent group-hover:translate-x-0.5"
      >
        →
      </span>
    </Link>
  );
}
