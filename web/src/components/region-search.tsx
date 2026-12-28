"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { RegionSummary } from "@/lib/types";
import { getRegionsClient } from "@/lib/client-api";

/**
 * The hero's primary action: find a region and go straight to it.
 *
 * The list is fetched client-side after mount rather than server-side, so the
 * hero stays statically prerendered and renders instantly even when the API is
 * asleep. While the list is loading, or if it fails, the input stays usable and
 * submitting falls through to the region index rather than dead-ending.
 */

const MAX_RESULTS = 7;

function normalise(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function RegionSearch() {
  const router = useRouter();
  const [regions, setRegions] = useState<RegionSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    getRegionsClient("pfhrp2")
      .then((rows) => {
        if (!cancelled) setRegions(rows);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Precompute the haystack once, not on every keystroke.
  const indexed = useMemo(
    () =>
      (regions ?? []).map((r) => ({
        region: r,
        haystack: normalise(`${r.admin1} ${r.country} ${r.region_id}`),
        name: normalise(r.admin1),
      })),
    [regions],
  );

  const results = useMemo(() => {
    const q = normalise(query.trim());
    if (q.length < 2) return [];
    const hits = indexed.filter((entry) => entry.haystack.includes(q));
    // A name that starts with the query is the likelier intent.
    hits.sort((a, b) => {
      const aStarts = a.name.startsWith(q) ? 0 : 1;
      const bStarts = b.name.startsWith(q) ? 0 : 1;
      return aStarts - bStarts || a.name.localeCompare(b.name);
    });
    return hits.slice(0, MAX_RESULTS).map((h) => h.region);
  }, [indexed, query]);

  // Close on outside click.
  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const go = (region: RegionSummary) => {
    setOpen(false);
    router.push(`/regions/${region.region_id}`);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (results.length === 0) return;
      event.preventDefault();
      setOpen(true);
      setActive((current) => {
        const next = event.key === "ArrowDown" ? current + 1 : current - 1;
        return (next + results.length) % results.length;
      });
      return;
    }
    if (event.key === "Enter") {
      if (results[active]) {
        event.preventDefault();
        go(results[active]);
      } else if (query.trim()) {
        // No match, or the list never loaded: the index can still take it.
        router.push("/regions");
      }
    }
  };

  const showList = open && query.trim().length >= 2;
  const listId = "region-search-results";

  return (
    <div ref={rootRef} className="relative w-full max-w-2xl">
      <label htmlFor="region-search" className="sr-only">
        Search a region or country
      </label>

      <div className="relative">
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-[15px] text-ink-muted"
        >
          ⌕
        </span>
        <input
          id="region-search"
          type="search"
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          placeholder="Search a region or country"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            // Reset the highlight here, in the event that changes the query,
            // rather than in an effect reacting to it.
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="transition-quick w-full rounded-sm border border-hairline-strong bg-panel/70 py-3.5 pr-4 pl-11 text-[15px] text-ink shadow-[0_8px_32px_rgba(2,6,18,0.45)] backdrop-blur-md outline-none placeholder:text-ink-muted hover:border-accent/40 focus:border-accent/70 focus:ring-1 focus:ring-accent/30 sm:py-4 sm:text-[16px]"
        />
      </div>

      <p className="mt-1.5 text-[11px] text-ink-muted">
        {failed
          ? "Region list unavailable — press Enter to browse all regions."
          : regions === null
            ? "Loading 203 regions…"
            : `${regions.length} admin-1 regions · type at least two letters`}
      </p>

      {showList && results.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute top-full right-0 left-0 z-20 mt-1.5 overflow-hidden rounded-sm border border-hairline-strong bg-panel/95 shadow-[0_18px_48px_rgba(2,6,18,0.7)] backdrop-blur-md"
        >
          {results.map((region, index) => (
            <li key={region.region_id} role="option" aria-selected={index === active}>
              <button
                type="button"
                onMouseEnter={() => setActive(index)}
                onClick={() => go(region)}
                className={`transition-quick flex w-full items-baseline justify-between gap-3 px-4 py-2.5 text-left ${
                  index === active ? "bg-accent/12" : "hover:bg-accent/8"
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] text-ink">
                    {region.admin1}
                  </span>
                  <span className="block truncate text-[11px] text-ink-muted">
                    {region.country}
                  </span>
                </span>
                <span className="numeric shrink-0 text-[10.5px] text-ink-muted">
                  {region.region_id}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {showList && regions !== null && results.length === 0 && (
        <div className="absolute top-full right-0 left-0 z-20 mt-1.5 rounded-sm border border-hairline bg-panel/95 px-4 py-2.5 text-[12px] text-ink-dim backdrop-blur-md">
          No region matches “{query.trim()}”.
        </div>
      )}
    </div>
  );
}
