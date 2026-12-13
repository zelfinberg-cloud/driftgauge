import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { main, type Io } from "../src/index.js";

function io(cwd: string, env: Record<string, string | undefined> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const value: Io = { out: (s) => out.push(s), err: (s) => err.push(s), env, cwd, now: () => new Date("2026-12-13T08:00:00.000Z") };
  return { io: value, out, err, text: () => out.join("\n") };
}

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "dg-cli-"));
});

describe("driftgauge CLI", () => {
  it("prints help and version", async () => {
    const h = io(dir);
    expect(await main([], h.io)).toBe(0);
    expect(h.text()).toContain("driftgauge run --provider");
    const v = io(dir);
    expect(await main(["--version"], v.io)).toBe(0);
    expect(v.text()).toBe("0.1.0");
  });
  it("lists the suite", async () => {
    const s = io(dir);
    expect(await main(["suite", "--json"], s.io)).toBe(0);
    const j = JSON.parse(s.text());
    expect(j.probes).toHaveLength(24);
    expect(j.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it("runs the simulated provider offline, signs, and verifies", async () => {
    const r = io(dir);
    expect(await main(["run", "--provider", "simulated", "--model", "sim/test", "--repeat", "2", "--out", "run.json", "--quiet"], r.io)).toBe(0);
    expect(r.text()).toContain("SIMULATED");
    expect(statSync(join(dir, ".driftgauge/key.json")).mode & 0o777).toBe(0o600);
    const v = io(dir);
    expect(await main(["verify", "run.json"], v.io)).toBe(0);
    expect(v.text()).toContain("VALID");
    const b = JSON.parse(readFileSync(join(dir, "run.json"), "utf8"));
    expect(b.finished_at).toBe("2026-12-13T08:00:00.000Z");
    b.summary.json_valid.value = 0.5;
    writeFileSync(join(dir, "tampered.json"), JSON.stringify(b));
    const t = io(dir);
    expect(await main(["verify", "tampered.json", "--json"], t.io)).toBe(1);
    expect(JSON.parse(t.text())[0].valid).toBe(false);
    const u = io(dir);
    expect(await main(["verify", "run.json", "--trust", "dg1_other"], u.io)).toBe(1);
  });
  it("maps errors to exit codes", async () => {
    expect(await main(["run", "--provider", "openai", "--model", "x"], io(dir).io)).toBe(3);
    expect(await main(["run", "--provider", "nope", "--model", "x"], io(dir).io)).toBe(3);
    expect(await main(["run", "--provider", "simulated"], io(dir).io)).toBe(2);
    expect(await main(["run", "--provider", "simulated", "--model", "x", "--repeat", "0"], io(dir).io)).toBe(2);
    expect(await main(["frobnicate"], io(dir).io)).toBe(2);
    expect(await main(["verify", "--bogus"], io(dir).io)).toBe(2);
    expect(await main(["analyze", "missing-dir"], io(dir).io)).toBe(2);
  });
  it("writes the demo fleet, analyzes, compares and reports", async () => {
    const d = io(dir);
    expect(await main(["demo", "--out", "demo"], d.io)).toBe(0);
    expect(existsSync(join(dir, "demo/fleet.simulated.json"))).toBe(true);
    const a = io(dir);
    expect(await main(["analyze", "demo", "--json"], a.io)).toBe(0);
    expect(JSON.parse(a.text()).models).toHaveLength(8);
    const c = io(dir);
    expect(await main(["compare", "demo/sim_meridian-flash.bundle.json", "demo/sim_atlas-large.bundle.json"], c.io)).toBe(1);
    expect(c.text()).toContain("REGRESSED");
    const same = io(dir);
    expect(await main(["compare", "demo/sim_meridian-flash.bundle.json", "demo/sim_meridian-flash.bundle.json"], same.io)).toBe(0);
    const r = io(dir);
    expect(await main(["report", "--demo", "--out", "out/report.html"], r.io)).toBe(0);
    const html = readFileSync(join(dir, "out/report.html"), "utf8");
    expect(html).toContain("Simulated data.");
    expect(html).toContain("Q4 2026");
  });
  it("gates a run against a baseline", async () => {
    const r = io(dir);
    expect(await main(["run", "--provider", "simulated", "--model", "sim/atlas-large", "--repeat", "2", "--out", "cand.json", "--baseline", "demo/sim_meridian-flash.bundle.json", "--quiet"], r.io)).toBe(1);
    // Default simulated latency (620 ms median) is ~1.7× the fast demo baseline → p50 regression.
    expect(r.err.join(" ")).toContain("Regression vs baseline: p50");
    const k = io(dir);
    expect(await main(["keygen", "--out", ".driftgauge/key.json"], k.io)).toBe(2);
  });
  it("works as a real executable", () => {
    const bin = fileURLToPath(new URL("../dist/index.js", import.meta.url));
    if (!existsSync(bin)) return;
    expect(execFileSync(process.execPath, [bin, "--help"], { encoding: "utf8" })).toContain("Exit codes");
    const res = spawnSync(process.execPath, [bin, "run", "--provider", "simulated", "--model", "sim/bin", "--repeat", "1", "--out", "bin.json", "--quiet"], { cwd: dir, encoding: "utf8" });
    expect(res.status).toBe(0);
    expect(spawnSync(process.execPath, [bin, "nope"], { encoding: "utf8" }).status).toBe(2);
  });
});
