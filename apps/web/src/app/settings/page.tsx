import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { ApiKeys } from "@/components/api-keys";
import { CheckoutButton } from "@/components/checkout-button";
import { Card, PageHeader } from "@/components/ui";
import { config } from "@/server/config";
import { getRepository } from "@/server/context";
import { billingConfigured, currentPlan, PLANS } from "@/server/services/billing";

export const metadata: Metadata = { title: "API & billing" };

export default function Settings() {
  const repo = getRepository();
  const plan = currentPlan(repo);
  const base = config.appUrl;
  return (
    <AppShell active="/settings">
      <PageHeader eyebrow="Workspace" title="API & billing" sub={<>Current plan: <strong className="capitalize">{plan}</strong>{billingConfigured() ? "" : " · billing not configured on this server"}</>} />
      <div className="space-y-6 px-5 py-6 md:px-10">
        <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
          <Card title="API keys" testId="api-keys"><ApiKeys initial={repo.listApiKeys()} /></Card>
          <Card title="API quickstart">
            <pre className="mono overflow-x-auto rounded-xl bg-midnight p-4 text-[12px] leading-relaxed text-white/85">{`# Upload a signed bundle from the CLI or Action
curl -X POST ${base}/api/v1/bundles \\
  -H "Authorization: Bearer $DRIFTGAUGE_KEY" \\
  -H "content-type: application/json" \\
  --data @.driftgauge/runs/latest.json

# Read scorecards and incidents
curl -H "Authorization: Bearer $DRIFTGAUGE_KEY" ${base}/api/v1/models
curl -H "Authorization: Bearer $DRIFTGAUGE_KEY" "${base}/api/v1/incidents?open=true"`}</pre>
            <p className="mt-3 text-[12.5px] text-muted">Endpoints: <span className="mono">GET /api/v1/models</span>, <span className="mono">GET /api/v1/models/&lt;id&gt;</span>, <span className="mono">GET /api/v1/incidents</span>, <span className="mono">GET|POST /api/v1/bundles</span>, <span className="mono">GET /api/v1/bundles/&lt;id&gt;</span>. Public: <span className="mono">POST /api/verify</span>, <span className="mono">/.well-known/driftgauge-keys.json</span>.</p>
          </Card>
        </div>
        <Card title="Plans" testId="plans">
          <div className="grid gap-4 md:grid-cols-3">
            {PLANS.map((p) => (
              <div key={p.id} className={"flex flex-col rounded-2xl border p-5 " + (p.id === plan ? "border-link ring-1 ring-link/30" : "border-line")}>
                <p className="text-[15px] font-semibold">{p.name}</p>
                <p className="mt-1"><span className="tabular text-[28px] font-bold tracking-tight">${p.price}</span><span className="text-muted">{p.price ? "/mo" : ""}</span></p>
                <p className="mt-1 text-[13px] text-sub">{p.blurb}</p>
                <ul className="mt-3 flex-1 space-y-1.5 text-[13px] text-sub">{p.features.map((x) => <li key={x}>✓ {x}</li>)}</ul>
                <div className="mt-4">{p.id === "community" ? <p className="text-[12.5px] text-muted">Self-hosted — no checkout needed.</p> : <CheckoutButton plan={p.id} label={"Upgrade to " + p.name} />}</div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[12.5px] text-muted">Checkout uses Paddle and returns 503 until <span className="mono">PADDLE_API_KEY</span>, <span className="mono">PADDLE_PRICE_TEAM</span> and <span className="mono">PADDLE_PRICE_SCALE</span> are set. Entitlements change only through HMAC-verified webhooks.</p>
        </Card>
      </div>
    </AppShell>
  );
}
