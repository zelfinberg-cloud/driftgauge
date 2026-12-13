import Link from "next/link";
import type { Severity } from "@driftgauge/core";

export function Logo({ dark = true, size = 28 }: { dark?: boolean; size?: number }) {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="DriftGauge home">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill={dark ? "#1A2740" : "#0B1220"} />
        <path d="M14 40a18 18 0 0 1 36 0" fill="none" stroke={dark ? "#2B3B5C" : "#1E2C45"} strokeWidth="6" strokeLinecap="round" />
        <path d="M14 40a18 18 0 0 1 24.5-16.8" fill="none" stroke="#22D3EE" strokeWidth="6" strokeLinecap="round" />
        <path d="M32 40l9-12" stroke="#F8FAFC" strokeWidth="4" strokeLinecap="round" />
        <circle cx="32" cy="40" r="4" fill="#F8FAFC" />
      </svg>
      <span className={"text-[15.5px] font-semibold tracking-tight " + (dark ? "text-white" : "text-ink")}>DriftGauge</span>
    </Link>
  );
}

export function Card({ title, action, children, className = "", id, padded = true, testId }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; id?: string; padded?: boolean; testId?: string }) {
  return (
    <section id={id} data-testid={testId} className={"min-w-0 rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] " + className}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="text-[14.5px] font-semibold text-ink">{title}</h2>
          {action}
        </div>
      )}
      <div className={padded ? "p-5" : ""}>{children}</div>
    </section>
  );
}

export function PageHeader({ eyebrow, title, children, sub }: { eyebrow: string; title: React.ReactNode; children?: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line bg-surface px-5 py-6 md:px-10">
      <div className="min-w-0">
        <p className="mono text-[11px] uppercase tracking-[0.16em] text-muted">{eyebrow}</p>
        <h1 className="mt-1.5 text-[26px] font-bold tracking-tight text-ink md:text-[28px]">{title}</h1>
        {sub && <div className="mt-1 text-[14px] text-sub">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

export function SimBanner({ compact = false }: { compact?: boolean }) {
  return (
    <div role="note" data-testid="sim-banner" className={"flex items-start gap-2.5 rounded-xl border border-amber-300/70 bg-amber-50 text-amber-900 " + (compact ? "px-3 py-2 text-[12.5px]" : "px-4 py-3 text-[13.5px]")}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mt-0.5 shrink-0" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg>
      <p><strong className="font-semibold">Simulated demo data.</strong> Models named <span className="mono text-[0.92em]">sim/…</span> are fictional and every number comes from DriftGauge&apos;s deterministic simulated provider with scripted incidents. Nothing here is a measurement of any real vendor. Run the probe suite on your own keys for real data.</p>
    </div>
  );
}

const SEV: Record<Severity, string> = { critical: "bg-red-50 text-red-700 ring-red-200", major: "bg-amber-50 text-amber-800 ring-amber-200", minor: "bg-blue-50 text-blue-700 ring-blue-200" };

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <span className={"mono inline-flex items-center rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider ring-1 ring-inset " + SEV[severity]}>{severity}</span>;
}

export function StatusPill({ resolved }: { resolved: string | null }) {
  return resolved ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200"><span className="size-1.5 rounded-full bg-emerald-500" />Resolved {resolved}</span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-50 px-2 py-0.5 text-[12px] font-medium text-red-700 ring-1 ring-inset ring-red-200"><span className="size-1.5 animate-pulse rounded-full bg-red-500" />Open</span>
  );
}

const GRADE: Record<string, string> = { A: "bg-emerald-100 text-emerald-800", B: "bg-sky-100 text-sky-800", C: "bg-yellow-100 text-yellow-800", D: "bg-orange-100 text-orange-800", F: "bg-red-100 text-red-800" };

export function Grade({ grade, size = "sm" }: { grade: string; size?: "sm" | "lg" }) {
  const s = size === "lg" ? "size-14 rounded-2xl text-[28px]" : "size-7 rounded-lg text-[14px]";
  return <span aria-label={"Grade " + grade} className={"inline-grid shrink-0 place-items-center font-bold " + s + " " + (GRADE[grade] ?? GRADE.C)}>{grade}</span>;
}

/** Renders a trusted, server-generated SVG chart from @driftgauge/core (all text is escaped there). */
export function Chart({ svg, className = "", testId }: { svg: string; className?: string; testId?: string }) {
  return <div data-testid={testId} className={"dg-chart-wrap " + className} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function Kpi({ label, value, hint, tone = "default", testId }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "default" | "bad" | "good"; testId?: string }) {
  const color = tone === "bad" ? "text-red-600" : tone === "good" ? "text-emerald-600" : "text-ink";
  return (
    <div data-testid={testId} className="rounded-2xl border border-line bg-surface px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <p className="text-[12.5px] font-medium text-muted">{label}</p>
      <p className={"tabular mt-1 text-[26px] font-bold tracking-tight " + color}>{value}</p>
      {hint && <p className="mt-0.5 text-[12.5px] text-muted">{hint}</p>}
    </div>
  );
}
