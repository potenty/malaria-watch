import Link from "next/link";
import { API_BASE } from "@/lib/api";

/**
 * Shown when the API cannot be reached during server rendering.
 *
 * A cold visit to a free-tier deployment hits a backend that has spun down and
 * takes some seconds to wake. That must read as "the data is not here yet", not
 * as a server error page, and it must never be mistaken for a finding: an empty
 * dashboard could otherwise be read as "no deletions detected".
 */
export function DataUnavailable({
  page,
  detail,
}: {
  page: string;
  detail?: string;
}) {
  const misconfigured = API_BASE.problem;

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-5 sm:py-6 lg:px-8">
      <div className="rounded-sm border border-signal-low/40 bg-signal-low/5 px-4 py-4 elev-1">
        <span className="label text-signal-low">Data unavailable</span>
        <h1 className="mt-1.5 text-[17px] font-semibold tracking-tight text-ink">
          {page} could not be loaded
        </h1>
        <p className="mt-2 max-w-3xl text-[12.5px] leading-relaxed text-ink-dim">
          The analysis API did not respond, so this page has nothing to show.{" "}
          <span className="text-ink">
            This is a connection problem, not a finding.
          </span>{" "}
          Nothing here should be read as an absence of deletions or as evidence
          that a region is low risk.
        </p>

        <p className="mt-2.5 text-[12px] leading-relaxed text-ink-dim">
          On a free-tier deployment the backend spins down when idle and takes
          roughly 30–60 seconds to wake. If this is a first visit after a quiet
          period, reloading shortly should work.
        </p>

        <div className="mt-3.5 border-t border-hairline pt-3">
          <span className="label">Diagnostics</span>
          <dl className="mt-1.5 space-y-1">
            <Row label="API base" value={API_BASE.url} />
            <Row label="Configured by" value={API_BASE.source} />
            {detail && <Row label="Error" value={detail} />}
          </dl>
          {misconfigured && (
            <p className="mt-2 rounded-sm border border-signal-high/40 bg-signal-high/5 px-2.5 py-2 text-[11px] leading-snug text-ink-dim">
              <span className="text-signal-high">Configuration problem — </span>
              {misconfigured}
            </p>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
          <Link
            href="/methods"
            className="transition-quick text-[12px] text-accent hover:text-accent-bright"
          >
            Methods and provenance →
          </Link>
          <span className="text-[11px] text-ink-muted">
            Methods pages that need no live data still render.
          </span>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <dt className="text-[10.5px] text-ink-muted">{label}</dt>
      <dd className="numeric text-[11px] break-all text-ink-dim">{value}</dd>
    </div>
  );
}
