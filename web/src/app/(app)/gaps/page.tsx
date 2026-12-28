import { GapExplorer } from "@/components/gap-explorer";
import { getGaps } from "@/lib/api";
import { DataUnavailable } from "@/components/data-unavailable";
import { PageHeader } from "@/components/primitives";

// Rendered at request time, not build time. These pages read the API, and a
// fresh deployment builds the frontend before the API is necessarily live, so
// prerendering here would make the first deploy fail on an unreachable API.
export const dynamic = "force-dynamic";

async function GapsPageContent() {
  const gaps = await getGaps("pfhrp2");

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <PageHeader eyebrow="Surveillance priorities" title="Surveillance gap identification">
          Where additional pfhrp2 surveillance would be most valuable, and why.
          Every score decomposes into named components with published formulas and
          the specific data behind each one — a region is never simply assigned a
          risk rating.
        </PageHeader>

      <GapExplorer initial={gaps} />
    </div>
  );
}


/**
 * Fail soft: an unreachable API renders a visible "data unavailable" state
 * rather than a 500. On a free-tier deployment the backend spins down when
 * idle, so a cold visit must not show a server error page.
 */
export default async function GapsPage() {
  try {
    return await GapsPageContent();
  } catch (error) {
    return (
      <DataUnavailable
        page="Surveillance gaps"
        detail={error instanceof Error ? error.message : String(error)}
      />
    );
  }
}
