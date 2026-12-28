"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/dashboard", label: "Dashboard", hint: "Global intelligence" },
  { href: "/regions", label: "Regions", hint: "Regional investigation" },
  { href: "/gaps", label: "Gaps", hint: "Surveillance priorities" },
  { href: "/sampling", label: "Sampling", hint: "Adaptive allocation" },
  { href: "/scenarios", label: "Scenarios", hint: "Simulation laboratory" },
  { href: "/evidence", label: "Evidence", hint: "Validation results" },
  { href: "/methods", label: "Methods", hint: "Data and provenance" },
];

export function Nav() {
  const pathname = usePathname();

  return (
    <nav className="shrink-0 border-b border-hairline bg-panel lg:w-56 lg:border-r lg:border-b-0">
      <Link
        href="/"
        className="transition-quick flex items-center gap-2.5 px-5 py-4 hover:bg-panel-raised/40"
      >
        <span
          aria-hidden
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
          style={{ boxShadow: "0 0 10px var(--accent)" }}
        />
        <div>
          <div className="text-[12px] font-medium tracking-tight text-ink">
            MalariaWatch
          </div>
          <div className="label" style={{ fontSize: 10 }}>
            pfhrp2 / pfhrp3 surveillance
          </div>
        </div>
      </Link>

      <ul className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible lg:pb-4">
        {LINKS.map((link) => {
          // No link points at "/" any more: that is the hero, reached via the
          // brand mark above.
          const active = pathname.startsWith(link.href);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`transition-quick block rounded px-2.5 py-2 whitespace-nowrap ${
                  active
                    ? "border-l-2 border-accent bg-accent/10 text-ink"
                    : "border-l-2 border-transparent text-ink-dim hover:bg-panel-raised/60 hover:text-ink"
                }`}
              >
                <span className="text-[12.5px]">{link.label}</span>
                <span className="label mt-0.5 hidden lg:block" style={{ fontSize: 10 }}>
                  {link.hint}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <p className="hidden px-5 pb-5 text-[10px] leading-relaxed text-ink-muted lg:block">
        Decision support for surveillance prioritisation. Does not diagnose
        malaria or detect deletions in individual patients.
      </p>
    </nav>
  );
}
