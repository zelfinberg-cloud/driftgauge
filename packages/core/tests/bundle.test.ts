import { describe, expect, it } from "vitest";
import { buildBundle, keyId, verifyBundle } from "../src/bundle.js";
import { generateKeyPair } from "../src/crypto/ed25519.js";
import { demoBundle, demoKeyPair } from "../src/demo.js";
import { createSimulatedProvider } from "../src/providers/simulated.js";
import { runSuite } from "../src/runner.js";

describe("signed result bundles", () => {
  it("round-trips sign → verify", async () => {
    const kp = generateKeyPair();
    const run = await runSuite({ provider: createSimulatedProvider(), model: "sim/a", repeat: 2 });
    const b = buildBundle({ provider: "simulated", model: "sim/a", endpointHost: "simulated.local", simulated: true, startedAt: "2026-12-01T00:00:00Z", finishedAt: "2026-12-01T00:01:00Z", ...run }, kp.privateKey);
    expect(b.signer.key_id).toBe(keyId(kp.publicKey));
    expect(b.bundle_id).toMatch(/^dgb_[0-9a-f]{24}$/);
    const v = await verifyBundle(JSON.parse(JSON.stringify(b)), { trustedKeyIds: [b.signer.key_id] });
    expect(v.valid).toBe(true);
    expect(v.trusted).toBe(true);
    expect(v.checks.every((c) => c.ok)).toBe(true);
  });
  it("detects tampering with results, summary, signer and suite", async () => {
    const base = demoBundle("sim/atlas-large");
    const t1 = structuredClone(base);
    t1.results[3]!.pass = !t1.results[3]!.pass;
    expect((await verifyBundle(t1)).valid).toBe(false);
    const t2 = structuredClone(base);
    t2.summary.json_valid.value = 1;
    const v2 = await verifyBundle(t2);
    expect(v2.checks.find((c) => c.id === "signature")!.ok).toBe(false);
    expect(v2.checks.find((c) => c.id === "summary")!.ok).toBe(false);
    const t3 = structuredClone(base);
    t3.signer.public_key = generateKeyPair().publicKey;
    expect((await verifyBundle(t3)).valid).toBe(false);
    const t4 = structuredClone(base);
    t4.suite.sha256 = "0".repeat(64);
    expect((await verifyBundle(t4)).checks.find((c) => c.id === "suite")!.ok).toBe(false);
  });
  it("rejects malformed input and reports untrusted signers", async () => {
    expect((await verifyBundle(null)).valid).toBe(false);
    expect((await verifyBundle({ schema: "other" })).checks[0]!.id).toBe("schema");
    const v = await verifyBundle(demoBundle("sim/relay-auto"), { trustedKeyIds: ["dg1_nope"] });
    expect(v.valid).toBe(true);
    expect(v.trusted).toBe(false);
  });
  it("demo bundles are deterministic and signed by the public demo key", () => {
    const a = demoBundle("sim/cobalt-pro");
    expect(a).toEqual(demoBundle("sim/cobalt-pro"));
    expect(a.simulated).toBe(true);
    expect(a.signer.public_key).toBe(demoKeyPair().publicKey);
  });
});
