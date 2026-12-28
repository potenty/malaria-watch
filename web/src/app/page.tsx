import Link from "next/link";
import { HeroField } from "@/components/hero-field";

/**
 * The hero: the product's entry point.
 *
 * HeroField is a client component whose work happens entirely in an effect, so
 * it server-renders to a bare <canvas> and cannot block first paint. The
 * headline, copy and links are server-rendered and readable before any WebGL
 * context exists — and stay readable if one never does, because a CSS gradient
 * sits beneath the canvas.
 */

const NAV = [
  { href: "/methods", label: "How it works" },
  { href: "/evidence", label: "Does it work?" },
  { href: "/gaps", label: "Gaps" },
  { href: "/sampling", label: "Sampling" },
  { href: "/regions", label: "Evidence" },
];

export default function Hero() {
  return (
    <main className="relative h-dvh w-full overflow-hidden bg-canvas">
      {/* Static ground, visible before and without WebGL. */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(120% 90% at 18% 12%, #0d2b38 0%, #0a1726 42%, #070b14 100%)",
        }}
      />
      <HeroField />

      {/* Legibility scrim: the field is decorative, the words are not. */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(7,11,20,0.72) 0%, rgba(7,11,20,0.30) 38%, rgba(7,11,20,0.55) 72%, rgba(7,11,20,0.88) 100%)",
        }}
      />

      <div className="relative flex h-full flex-col">
        {/* Slim top nav */}
        <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4 sm:px-8 sm:py-5">
          <Link href="/dashboard" className="group flex items-center gap-2">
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

        {/* Display headline */}
        <div className="flex min-h-0 flex-1 items-center px-5 sm:px-8">
          <h1 className="hero-display max-w-[16ch] text-ink">
            which region
            <br />
            do you survey
            <br />
            first?
          </h1>
        </div>

        {/* Foot: the claim on the left, the two routes in on the right. */}
        <div className="grid shrink-0 grid-cols-1 items-end gap-6 px-5 pb-6 sm:px-8 sm:pb-8 lg:grid-cols-[minmax(0,42ch)_1fr]">
          <p className="text-[13px] leading-relaxed text-ink-dim sm:text-[13.5px]">
            Malaria rapid tests look for a protein some parasites no longer
            make. In{" "}
            <span className="numeric text-ink">106 of 203 regions</span> nobody
            has checked whether the tests still work. MalariaWatch shows where
            deletions have been found and where to look next.
          </p>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap lg:justify-end">
            <HeroLink href="/dashboard" primary>
              Where have deletions been found?
            </HeroLink>
            <HeroLink href="/sampling">Prioritise a survey budget</HeroLink>
          </div>
        </div>
      </div>
    </main>
  );
}

function HeroLink({
  href,
  children,
  primary = false,
}: {
  href: string;
  children: React.ReactNode;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className={
        "group transition-quick inline-flex items-center justify-between gap-3 rounded-sm border px-4 py-3 text-[13px] backdrop-blur-sm sm:justify-start " +
        (primary
          ? "border-accent/45 bg-accent/10 text-ink hover:border-accent/75 hover:bg-accent/15"
          : "border-hairline bg-panel/50 text-ink-dim hover:border-accent/40 hover:text-ink")
      }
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
