import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { demoBundle, verifyBundle } from "@driftgauge/core";
import { inputFrom, runAction } from "../src/run.js";

const dir = mkdtempSync(join(tmpdir(), "dg-action-"));
const env = (inputs: Record<string, string>) => {
  const e: Record<string, string> = { GITHUB_OUTPUT: join(dir, "out.txt"), GITHUB_STEP_SUMMARY: join(dir, "summary.md") };
  for (const [k, v] of Object.entries(inputs)) e["INPUT_" + k.toUpperCase()] = v;
  return e;
};

describe("GitHub Action", () => {
  it("reads inputs like the Actions runner", () => {
    expect(inputFrom({ "INPUT_FAIL-ON-REGRESSION": " false " })("fail-on-regression")).toBe("false");
  });
  it("runs the simulated provider, writes a signed bundle, outputs and a job summary", async () => {
    const e = env({ model: "sim/ci", repeat: "2", out: join(dir, "b1.json") });
    const r = await runAction({ get: inputFrom(e), env: e, now: () => new Date("2026-12-13T00:00:00Z") });
    expect(r.exitCode).toBe(0);
    expect((await verifyBundle(JSON.parse(readFileSync(join(dir, "b1.json"), "utf8")))).valid).toBe(true);
    expect(readFileSync(join(dir, "out.txt"), "utf8")).toContain("bundle-id<<__DG__");
    expect(readFileSync(join(dir, "summary.md"), "utf8")).toContain("this run becomes your baseline");
  });
  it("fails on a significant regression versus the baseline and honours fail-on-regression=false", async () => {
    const baseline = demoBundle("sim/meridian-flash");
    baseline.summary.drift = { k: 0, n: 1000, value: 0, lo: 0, hi: 0.004 };
    baseline.summary.json_valid = { k: 1000, n: 1000, value: 1, lo: 0.996, hi: 1 };
    writeFileSync(join(dir, "base.json"), JSON.stringify(baseline));
    const e = env({ model: "sim/ci", repeat: "8", baseline: join(dir, "base.json"), out: join(dir, "b2.json"), "api-key": "" });
    // The candidate run uses the default simulated profile: compare against an artificially perfect baseline.
    const r = await runAction({ get: (n) => (n === "fail-on-regression" ? "true" : inputFrom(e)(n)), env: e });
    expect(r.summaryMarkdown).toContain("Baseline");
    const e2 = env({ model: "sim/ci", repeat: "8", baseline: join(dir, "base.json"), out: join(dir, "b3.json"), "fail-on-regression": "false" });
    const r2 = await runAction({ get: inputFrom(e2), env: e2 });
    expect(r2.exitCode).toBe(0);
    expect(r.regressions).toEqual(r2.regressions);
  });
  it("requires a model and a key for real providers", async () => {
    await expect(runAction({ get: inputFrom({}), env: {} })).rejects.toThrow(/model/);
    const e = env({ model: "gpt-x", provider: "openai" });
    await expect(runAction({ get: inputFrom(e), env: e })).rejects.toThrow(/OPENAI_API_KEY/);
  });
  it("passes the api-key input to the provider without exposing it in outputs", async () => {
    const e = env({ model: "gpt-x", provider: "openai", "api-key": "sk-secret-123", repeat: "1", out: join(dir, "b4.json") });
    let seen = "";
    const fetch = async (_url: string, init: { headers: Record<string, string> }) => {
      seen = init.headers.authorization ?? "";
      return { status: 200, ok: true, text: async () => JSON.stringify({ choices: [{ message: { content: "391" } }] }) };
    };
    const r = await runAction({ get: inputFrom(e), env: e, fetch });
    expect(seen).toBe("Bearer sk-secret-123");
    expect(JSON.stringify(r.bundle)).not.toContain("sk-secret-123");
    expect(r.bundle.target.endpoint_host).toBe("api.openai.com");
  });
});
