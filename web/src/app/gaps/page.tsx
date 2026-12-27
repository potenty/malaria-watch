import { GapExplorer } from "@/components/gap-explorer";
import { getGaps } from "@/lib/api";

export const revalidate = 300;

export default async function GapsPage() {
  const gaps = await getGaps("pfhrp2");

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-6 lg:px-8">
      <header className="mb-5">
        <h1 className="text-[20px] font-semibold tracking-tight text-ink">
          Surveillance gap identification
        </h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-dim">
          Where additional pfhrp2 surveillance would be most valuable, and why.
          Every score decomposes into named components with published formulas and
          the specific data behind each one — a region is never simply assigned a
          risk rating.
        </p>
      </header>

      <GapExplorer initial={gaps} />
    </div>
  );
}
