import Link from "next/link";
import { Logo } from "./ui";

const NAV = [
  { href: "/dashboard", label: "Fleet health", icon: "M3 12h4l3-8 4 16 3-8h4" },
  { href: "/incidents", label: "Incidents", icon: "M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" },
  { href: "/reports", label: "Reports", icon: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Zm0 0v6h6M8 13h8M8 17h5" },
  { href: "/verify", label: "Verify bundle", icon: "M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6l-8-3Zm-3 9 2 2 4-4" },
  { href: "/settings", label: "API & billing", icon: "M15 7a4 4 0 1 1-3.9 4.9L4 19v2h3v-2h2v-2h2l1.1-1.1A4 4 0 0 1 15 7Zm1 2h.01" }
];

function Icon({ d }: { d: string }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

export function AppShell({ active, children }: { active: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-paper md:flex">
      <div className="hidden w-[236px] shrink-0 bg-midnight md:block">
      <aside className="sticky top-0 flex h-screen flex-col px-4 py-5 text-white">
        <div className="px-2"><Logo /></div>
        <nav aria-label="Primary" className="mt-8 space-y-1">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={active === n.href ? "page" : undefined} className={"flex items-center gap-3 rounded-[10px] px-3 py-2 text-[14px] transition " + (active === n.href ? "bg-white/[0.09] font-medium text-white" : "text-white/60 hover:bg-white/[0.05] hover:text-white")}>
              <Icon d={n.icon} />
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="mt-auto rounded-xl border border-white/[0.08] bg-panel p-3 text-[12px] leading-relaxed text-white/55">
          <p className="font-medium text-white/80">Self-hosted · SQLite</p>
          <p className="mt-1">Suite <span className="mono text-gauge">dg-core@2026.12.0</span></p>
          <a className="mt-1 inline-block text-gauge hover:underline" href="/.well-known/driftgauge-keys.json">signing keys ↗</a>
        </div>
      </aside>
      </div>
      <header className="sticky top-0 z-30 bg-midnight px-4 pb-2 pt-3 text-white md:hidden">
        <Logo size={26} />
        <nav aria-label="Primary" className="-mx-1 mt-2 flex gap-1 overflow-x-auto pb-1">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={active === n.href ? "page" : undefined} className={"whitespace-nowrap rounded-lg px-3 py-1.5 text-[13px] " + (active === n.href ? "bg-white/10 text-white" : "text-white/65")}>{n.label}</Link>
          ))}
        </nav>
      </header>
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
