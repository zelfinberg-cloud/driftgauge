import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildBundle, createSimulatedProvider, demoBundle, generateKeyPair, runSuite, type ResultBundle } from "@driftgauge/core";

const ORIGIN = "http://localhost:3200";
const SECRET = "pdl_ntfset_test_secret_0123456789";
const dir = mkdtempSync(join(tmpdir(), "dg-web-"));

type H = (req: Request, ctx: { params: Promise<Record<string, unknown>> }) => Promise<Response>;
async function call(h: unknown, method: string, path: string, opts: { body?: unknown; raw?: string; headers?: Record<string, string>; params?: Record<string, unknown>; origin?: string | null } = {}) {
  const headers: Record<string, string> = { host: "localhost:3200", ...(opts.origin === null ? {} : { origin: opts.origin ?? ORIGIN }), ...opts.headers };
  let body: string | undefined;
  if (opts.raw !== undefined) body = opts.raw;
  else if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers["content-type"] ??= "application/json";
  }
  const res = await (h as H)(new Request(ORIGIN + path, { method, headers, body }), { params: Promise.resolve(opts.params ?? {}) });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, json };
}

let R: Record<string, any>;
let key = "";
const auth = () => ({ authorization: "Bearer " + key });

beforeAll(async () => {
  process.env.DATABASE_URL = "file:" + join(dir, "test.db");
  delete process.env.PADDLE_API_KEY;
  delete process.env.PADDLE_WEBHOOK_SECRET;
  R = {
    health: await import("../src/app/api/health/route"),
    verify: await import("../src/app/api/verify/route"),
    demo: await import("../src/app/api/demo/bundle/route"),
    keys: await import("../src/app/api/keys/route"),
    key: await import("../src/app/api/keys/[id]/route"),
    models: await import("../src/app/api/v1/models/route"),
    model: await import("../src/app/api/v1/models/[...id]/route"),
    incidents: await import("../src/app/api/v1/incidents/route"),
    bundles: await import("../src/app/api/v1/bundles/route"),
    bundle: await import("../src/app/api/v1/bundles/[id]/route"),
    checkout: await import("../src/app/api/billing/checkout/route"),
    paddle: await import("../src/app/api/webhooks/paddle/route"),
    wellKnown: await import("../src/app/api/well-known/keys/route"),
    download: await import("../src/app/reports/[slug]/download/route"),
    http: await import("../src/server/security/http")
  };
});

afterAll(() => {
  delete process.env.DATABASE_URL;
});

describe("public endpoints", () => {
  it("health reports the seeded simulated fleet", async () => {
    const r = await call(R.health.GET, "GET", "/api/health");
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ status: "ok", models: 8 });
  });
  it("verifies the signed sample and rejects tampering", async () => {
    const sample = (await call(R.demo.GET, "GET", "/api/demo/bundle?model=sim/cobalt-pro")).json as ResultBundle;
    expect(sample.simulated).toBe(true);
    const ok = await call(R.verify.POST, "POST", "/api/verify", { body: sample });
    expect(ok.json.valid).toBe(true);
    sample.results[0]!.latency_ms += 1;
    const bad = await call(R.verify.POST, "POST", "/api/verify", { body: sample });
    expect(bad.json.valid).toBe(false);
    expect(bad.json.checks.find((c: any) => c.id === "signature").ok).toBe(false);
    expect((await call(R.verify.POST, "POST", "/api/verify", { raw: "{", headers: { "content-type": "application/json" } })).status).toBe(400);
    expect((await call(R.verify.POST, "POST", "/api/verify", { raw: "{}", headers: { "content-type": "text/plain" } })).status).toBe(415);
    expect((await call(R.demo.GET, "GET", "/api/demo/bundle?model=nope")).status).toBe(404);
  });
  it("publishes the demo key as untrusted", async () => {
    const r = await call(R.wellKnown.GET, "GET", "/.well-known/driftgauge-keys.json");
    expect(r.json.keys[0].trusted).toBe(false);
    expect(r.json.keys[0].key_id).toBe(demoBundle("sim/atlas-large").signer.key_id);
  });
  it("serves quarterly reports as downloadable, script-free HTML", async () => {
    const r = await call(R.download.GET, "GET", "/reports/2026-q4/download", { params: { slug: "2026-q4" } });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("driftgauge-report-2026-q4.html");
    expect(String(r.json)).toContain("Simulated data.");
    expect(String(r.json)).not.toMatch(/<script/i);
    expect((await call(R.download.GET, "GET", "/reports/x/download", { params: { slug: "../etc" } })).status).toBe(404);
  });
});

describe("API keys", () => {
  it("rejects unauthenticated and cross-origin requests", async () => {
    expect((await call(R.models.GET, "GET", "/api/v1/models")).status).toBe(401);
    expect((await call(R.models.GET, "GET", "/api/v1/models", { headers: { authorization: "Bearer dg_live_" + "x".repeat(32) } })).status).toBe(401);
    expect((await call(R.keys.POST, "POST", "/api/keys", { body: { name: "evil" }, origin: "https://evil.example" })).status).toBe(403);
    expect((await call(R.keys.POST, "POST", "/api/keys", { body: { name: "  " } })).status).toBe(422);
  });
  it("creates a key shown once and stores only its hash", async () => {
    const r = await call(R.keys.POST, "POST", "/api/keys", { body: { name: "ci" } });
    expect(r.status).toBe(201);
    key = r.json.key;
    expect(key).toMatch(/^dg_live_/);
    const list = await call(R.keys.GET, "GET", "/api/keys");
    expect(JSON.stringify(list.json)).not.toContain(key);
    expect(list.json.data[0].prefix).toBe(key.slice(0, 14));
  });
  it("lists models, model detail and incidents", async () => {
    const m = await call(R.models.GET, "GET", "/api/v1/models", { headers: auth() });
    expect(m.status).toBe(200);
    expect(m.json.simulated).toBe(true);
    expect(m.json.data).toHaveLength(8);
    const d = await call(R.model.GET, "GET", "/api/v1/models/sim/atlas-large?from=2026-12-01", { headers: auth(), params: { id: ["sim", "atlas-large"] } });
    expect(d.json.days).toHaveLength(13);
    expect(d.json.incidents.map((i: any) => i.metric).sort()).toEqual(["drift", "json_valid"]);
    expect((await call(R.model.GET, "GET", "/api/v1/models/x", { headers: auth(), params: { id: ["x"] } })).status).toBe(404);
    const open = await call(R.incidents.GET, "GET", "/api/v1/incidents?open=true", { headers: auth() });
    expect(open.json.data).toHaveLength(6);
  });
});

describe("bundle ingest", () => {
  const signer = generateKeyPair();
  async function bundleFor(model: string, day: string, profile = {}, simulated = true) {
    const run = await runSuite({ provider: createSimulatedProvider({ seed: day, profile }), model, repeat: 4 });
    return buildBundle({ provider: "simulated", model, endpointHost: "simulated.local", simulated, startedAt: day + "T06:00:00Z", finishedAt: day + "T06:02:00Z", ...run }, signer.privateKey);
  }
  it("ingests, de-duplicates and rejects invalid bundles", async () => {
    const b = await bundleFor("acme/router", "2026-12-01");
    const r1 = await call(R.bundles.POST, "POST", "/api/v1/bundles", { headers: auth(), body: b });
    expect(r1.status).toBe(201);
    expect(r1.json).toMatchObject({ model: "acme/router", day: "2026-12-01", duplicate: false });
    expect((await call(R.bundles.POST, "POST", "/api/v1/bundles", { headers: auth(), body: b })).json.duplicate).toBe(true);
    const t = structuredClone(b);
    t.summary.error.k = 0;
    t.results[5]!.error = !t.results[5]!.error;
    const bad = await call(R.bundles.POST, "POST", "/api/v1/bundles", { headers: auth(), body: t });
    expect(bad.status).toBe(422);
    expect(bad.json.error.code).toBe("BUNDLE_INVALID");
    expect((await call(R.bundles.POST, "POST", "/api/v1/bundles", { body: b })).status).toBe(401);
    const got = await call(R.bundle.GET, "GET", "/api/v1/bundles/" + b.bundle_id, { headers: auth(), params: { id: b.bundle_id } });
    expect(got.json.bundle_id).toBe(b.bundle_id);
    const list = await call(R.bundles.GET, "GET", "/api/v1/bundles?model=acme/router", { headers: auth() });
    expect(list.json.data).toHaveLength(1);
  });
  it("refuses to mix real and simulated bundles under one model", async () => {
    const real = await bundleFor("sim/atlas-large", "2026-12-14", {}, false);
    const r = await call(R.bundles.POST, "POST", "/api/v1/bundles", { headers: auth(), body: real });
    expect(r.status).toBe(409);
  });
  it("detects a step change from uploaded daily bundles", async () => {
    for (let i = 0; i < 40; i++) {
      const day = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
      const b = await bundleFor("acme/extractor", day, i >= 22 ? { jsonFail: 0.35 } : { jsonFail: 0.0 });
      const r = await call(R.bundles.POST, "POST", "/api/v1/bundles", { headers: auth(), body: b });
      expect(r.status).toBe(201);
    }
    const inc = await call(R.incidents.GET, "GET", "/api/v1/incidents?model=acme/extractor", { headers: auth() });
    const json = inc.json.data.find((i: any) => i.metric === "json_valid");
    expect(json).toBeDefined();
    expect(json.start_day).toBe("2026-10-23");
    expect(json.severity).toBe("critical");
  });
  it("revoked keys stop working", async () => {
    const list = await call(R.keys.GET, "GET", "/api/keys");
    const id = list.json.data[0].id;
    expect((await call(R.key.DELETE, "DELETE", "/api/keys/" + id, { params: { id } })).status).toBe(200);
    expect((await call(R.models.GET, "GET", "/api/v1/models", { headers: auth() })).status).toBe(401);
    expect((await call(R.key.DELETE, "DELETE", "/api/keys/" + id, { params: { id } })).status).toBe(404);
  });
});

describe("billing", () => {
  it("checkout returns 503 until Paddle is configured", async () => {
    const r = await call(R.checkout.POST, "POST", "/api/billing/checkout", { body: { plan: "team" } });
    expect(r.status).toBe(503);
    expect(r.json.error.code).toBe("BILLING_NOT_CONFIGURED");
    expect((await call(R.checkout.POST, "POST", "/api/billing/checkout", { body: { plan: "gold" } })).status).toBe(422);
  });
  it("webhook: 503 without secret, HMAC verification, idempotency and stale-event handling", async () => {
    const event = (id: string, at: string, status = "active") => JSON.stringify({ event_id: id, event_type: "subscription.updated", occurred_at: at, data: { id: "sub_1", customer_id: "ctm_1", status, items: [{ price: { id: "pri_team" } }], current_billing_period: { ends_at: "2027-01-14T00:00:00Z" } } });
    const sign = (body: string, ts = Math.floor(Date.now() / 1000)) => `ts=${ts};h1=${createHmac("sha256", SECRET).update(ts + ":" + body).digest("hex")}`;
    const body = event("evt_1", "2026-12-13T10:00:00Z");
    expect((await call(R.paddle.POST, "POST", "/api/webhooks/paddle", { raw: body, headers: { "paddle-signature": sign(body) } })).status).toBe(503);
    process.env.PADDLE_WEBHOOK_SECRET = SECRET;
    process.env.PADDLE_PRICE_TEAM = "pri_team";
    try {
      expect((await call(R.paddle.POST, "POST", "/api/webhooks/paddle", { raw: body, headers: { "paddle-signature": "ts=1;h1=00" } })).status).toBe(401);
      expect((await call(R.paddle.POST, "POST", "/api/webhooks/paddle", { raw: body, headers: { "paddle-signature": sign(body, 1000) } })).status).toBe(401);
      const ok = await call(R.paddle.POST, "POST", "/api/webhooks/paddle", { raw: body, headers: { "paddle-signature": sign(body) } });
      expect(ok.json).toMatchObject({ received: true, duplicate: false, status: "processed" });
      expect((await call(R.paddle.POST, "POST", "/api/webhooks/paddle", { raw: body, headers: { "paddle-signature": sign(body) } })).json.duplicate).toBe(true);
      const stale = event("evt_0", "2026-12-12T10:00:00Z", "canceled");
      expect((await call(R.paddle.POST, "POST", "/api/webhooks/paddle", { raw: stale, headers: { "paddle-signature": sign(stale) } })).json.status).toBe("stale");
      const { getRepository } = await import("../src/server/context");
      const { currentPlan } = await import("../src/server/services/billing");
      expect(currentPlan(getRepository())).toBe("team");
    } finally {
      delete process.env.PADDLE_WEBHOOK_SECRET;
      delete process.env.PADDLE_PRICE_TEAM;
    }
  });
  it("rate limits noisy clients", async () => {
    R.http.resetRateLimits();
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await call(R.checkout.POST, "POST", "/api/billing/checkout", { body: { plan: "team" }, headers: { "x-forwarded-for": "9.9.9.9" } })).status;
    expect(last).toBe(429);
  });
});
