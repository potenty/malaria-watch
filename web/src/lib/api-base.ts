/**
 * Resolving the API base URL.
 *
 * This existed as two copies of a lenient helper that prepended `https://` to
 * whatever it was given. Render's `fromService: { property: host }` supplies the
 * BARE SERVICE NAME ("malariawatch-api"), not a public hostname, so that helper
 * produced `https://malariawatch-api` — a confident-looking URL that DNS cannot
 * resolve, and every server-side fetch died with getaddrinfo ENOTFOUND.
 *
 * The lesson is that a lenient normaliser turned a configuration error into a
 * runtime mystery. This one refuses a value that cannot be a public host and
 * says why, so the misconfiguration is visible at the source.
 */

const LOCAL_FALLBACK = "http://127.0.0.1:8000";

export interface ResolvedBase {
  url: string;
  source: string;
  /** Set when a value was supplied but rejected, for the diagnostics panel. */
  problem?: string;
}

/** True for a host that could resolve publicly, or an explicit local address. */
function isPlausibleHost(host: string): boolean {
  if (!host) return false;
  const bare = host.split(":")[0];
  if (bare === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(bare)) return true;
  // A public hostname needs at least one dot. A bare Render service name
  // ("malariawatch-api") has none, and that is exactly the bug this catches.
  return bare.includes(".");
}

export function resolveBase(
  candidates: { value: string | undefined; source: string }[],
): ResolvedBase {
  for (const candidate of candidates) {
    const raw = candidate.value?.trim().replace(/\/+$/, "");
    if (!raw) continue;

    // A local address without a scheme means http: nothing serves TLS on
    // localhost in development.
    const isLocal =
      /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|$)/.test(raw);
    const withScheme = /^https?:\/\//.test(raw)
      ? raw
      : `${isLocal ? "http" : "https"}://${raw}`;

    let host: string;
    try {
      host = new URL(withScheme).host;
    } catch {
      return {
        url: LOCAL_FALLBACK,
        source: candidate.source,
        problem: `${candidate.source}="${raw}" is not a valid URL.`,
      };
    }

    if (!isPlausibleHost(host)) {
      return {
        url: LOCAL_FALLBACK,
        source: candidate.source,
        problem:
          `${candidate.source}="${raw}" is not a resolvable host. It looks like ` +
          `a bare Render service name. Set it to the full URL, e.g. ` +
          `https://${raw}.onrender.com — note that Render's ` +
          `fromService/property:host yields the bare name and must not be used here.`,
      };
    }

    return { url: withScheme, source: candidate.source };
  }

  return {
    url: LOCAL_FALLBACK,
    source: "fallback",
    problem:
      "No API URL was configured (API_URL or NEXT_PUBLIC_API_URL); " +
      "falling back to localhost, which will not resolve in a deployment.",
  };
}
