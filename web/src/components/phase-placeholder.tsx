import { Panel } from "@/components/primitives";

/**
 * An honest placeholder for a feature that is designed but not yet built.
 * Deliberately shows no numbers: a page that displayed invented figures would
 * violate the project's integrity rules.
 */
export function PhasePlaceholder({
  title,
  phase,
  summary,
  planned,
}: {
  title: string;
  phase: string;
  summary: string;
  planned: string[];
}) {
  return (
    <div className="mx-auto max-w-[1400px] px-5 py-6 lg:px-8">
      <header className="mb-5">
        <div className="flex items-center gap-2">
          <h1 className="text-[20px] font-semibold tracking-tight text-ink">
            {title}
          </h1>
          <span
            className="label rounded-sm border border-hairline-strong px-1.5 py-px"
            style={{ fontSize: 10 }}
          >
            {phase} — not yet built
          </span>
        </div>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ink-dim">
          {summary}
        </p>
      </header>

      <Panel
        title="Planned behaviour"
        subtitle="Specified in docs/ARCHITECTURE.md. No figures are shown here until the computation behind them exists."
      >
        <ul className="space-y-2">
          {planned.map((item) => (
            <li
              key={item}
              className="flex gap-2 text-[12.5px] leading-relaxed text-ink-dim"
            >
              <span className="text-ink-muted">·</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
