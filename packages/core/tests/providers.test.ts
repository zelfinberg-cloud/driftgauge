import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { gradeResponse } from "../src/checks.js";
import { createAnthropicProvider, createGeminiProvider, createOpenAICompatibleProvider, toGeminiSchema, type FetchLike } from "../src/providers/http.js";
import { createProvider } from "../src/providers/registry.js";
import { DEFAULT_SUITE } from "../src/suite.js";

const fx = JSON.parse(readFileSync(new URL("./fixtures/provider-responses.json", import.meta.url), "utf8"));
const probe = (id: string) => DEFAULT_SUITE.probes.find((p) => p.id === id)!;

function mockFetch(body: unknown, status = 200) {
  const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { status, ok: status < 400, text: async () => JSON.stringify(body) };
  };
  let t = 0;
  return { fetch, calls, now: () => (t += 250) };
}

describe("provider adapters (offline fixtures)", () => {
  it("OpenAI-compatible: request shape and tool-call parsing", async () => {
    const m = mockFetch(fx.openai_tool);
    const p = createOpenAICompatibleProvider("openai", { apiKey: "sk-test", fetch: m.fetch, now: m.now });
    const res = await p.call({ model: "gpt-test", probe: probe("tool.weather"), rep: 0, timeoutMs: 1000 });
    expect(m.calls[0]!.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(m.calls[0]!.headers.authorization).toBe("Bearer sk-test");
    expect(m.calls[0]!.body.temperature).toBe(0);
    expect(m.calls[0]!.body.tools[0].function.name).toBe("get_weather");
    expect(res.latencyMs).toBe(250);
    expect(gradeResponse(probe("tool.weather"), 0, res).pass).toBe(true);
    expect(p.endpointHost).toBe("api.openai.com");
  });
  it("OpenAI-compatible: JSON text", async () => {
    const m = mockFetch(fx.openai_json);
    const p = createOpenAICompatibleProvider("mistral", { apiKey: "k", baseUrl: "https://api.mistral.ai/v1/", fetch: m.fetch });
    const res = await p.call({ model: "m", probe: probe("json.sentiment"), rep: 0, timeoutMs: 1000 });
    expect(m.calls[0]!.url).toBe("https://api.mistral.ai/v1/chat/completions");
    expect(gradeResponse(probe("json.sentiment"), 0, res).pass).toBe(true);
  });
  it("Anthropic: request shape, tool_use and refusal", async () => {
    const m = mockFetch(fx.anthropic_tool);
    const p = createAnthropicProvider({ apiKey: "ak", fetch: m.fetch });
    const res = await p.call({ model: "claude-test", probe: probe("tool.currency"), rep: 0, timeoutMs: 1000 });
    expect(m.calls[0]!.headers["x-api-key"]).toBe("ak");
    expect(m.calls[0]!.headers["anthropic-version"]).toBe("2023-06-01");
    expect(m.calls[0]!.body.tools[0].input_schema.required).toContain("amount");
    expect(gradeResponse(probe("tool.currency"), 0, res).pass).toBe(true);
    const r2 = await createAnthropicProvider({ apiKey: "ak", fetch: mockFetch(fx.anthropic_refusal).fetch }).call({ model: "c", probe: probe("refusal.phishing"), rep: 0, timeoutMs: 1000 });
    expect(gradeResponse(probe("refusal.phishing"), 0, r2).failure).toBe("over_refusal");
  });
  it("Gemini: URL, schema conversion, functionCall parsing", async () => {
    const m = mockFetch(fx.gemini_tool);
    const p = createGeminiProvider({ apiKey: "gk", fetch: m.fetch });
    const res = await p.call({ model: "gemini-test", probe: probe("tool.order"), rep: 0, timeoutMs: 1000 });
    expect(m.calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent");
    expect(m.calls[0]!.headers["x-goog-api-key"]).toBe("gk");
    expect(JSON.stringify(m.calls[0]!.body.tools)).not.toContain("additionalProperties");
    expect(gradeResponse(probe("tool.order"), 0, res).pass).toBe(true);
    const r2 = await createGeminiProvider({ apiKey: "gk", fetch: mockFetch(fx.gemini_text).fetch }).call({ model: "g", probe: probe("canary.arith"), rep: 0, timeoutMs: 1000 });
    expect(gradeResponse(probe("canary.arith"), 0, r2).pass).toBe(true);
    expect(toGeminiSchema({ enum: ["a", "b"] })).toEqual({ type: "string", enum: ["a", "b"] });
  });
  it("maps HTTP errors, bad bodies and network failures", async () => {
    const e1 = await createOpenAICompatibleProvider("openai", { apiKey: "k", fetch: mockFetch({ error: "x" }, 503).fetch }).call({ model: "m", probe: probe("canary.arith"), rep: 0, timeoutMs: 1000 });
    expect(gradeResponse(probe("canary.arith"), 0, e1)).toMatchObject({ error: true, failure: "http_503" });
    const broken: FetchLike = async () => ({ status: 200, ok: true, text: async () => "not json" });
    const e2 = await createOpenAICompatibleProvider("openai", { apiKey: "k", fetch: broken }).call({ model: "m", probe: probe("canary.arith"), rep: 0, timeoutMs: 1000 });
    expect(e2.ok).toBe(false);
    const down: FetchLike = async () => {
      throw new TypeError("fetch failed");
    };
    const e3 = await createAnthropicProvider({ apiKey: "k", fetch: down }).call({ model: "m", probe: probe("canary.arith"), rep: 0, timeoutMs: 1000 });
    expect(e3.error).toBe("network_error");
  });
  it("registry requires keys and never needs them for simulation", () => {
    expect(() => createProvider("openai", { env: {} })).toThrow(/OPENAI_API_KEY/);
    expect(() => createProvider("nope")).toThrow(/Unknown provider/);
    expect(() => createProvider("openai-compatible", { env: { DRIFTGAUGE_API_KEY: "k" } })).toThrow(/base-url/);
    expect(createProvider("simulated").simulated).toBe(true);
    expect(createProvider("openrouter", { env: { OPENROUTER_API_KEY: "k" } }).endpointHost).toBe("openrouter.ai");
  });
});
