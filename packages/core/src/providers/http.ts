import type { JsonSchema } from "../schema.js";
import type { Probe, ProviderAdapter, ProviderRequest, ProviderResponse, ToolCall } from "../types.js";

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; ok: boolean; text(): Promise<string> }>;

export interface HttpAdapterOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: FetchLike;
  /** Injected clock for deterministic tests. Defaults to performance.now(). */
  now?: () => number;
  extraHeaders?: Record<string, string>;
}

type Shape = { url: string; headers: Record<string, string>; body: unknown };

async function timedPost(opts: HttpAdapterOptions, req: ProviderRequest, shape: Shape, parse: (json: any) => { text: string; toolCalls: ToolCall[] }): Promise<ProviderResponse> {
  const doFetch: FetchLike = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
  const now = opts.now ?? (() => performance.now());
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), req.timeoutMs);
  const t0 = now();
  try {
    const res = await doFetch(shape.url, { method: "POST", headers: { "content-type": "application/json", ...shape.headers, ...opts.extraHeaders }, body: JSON.stringify(shape.body), signal: ac.signal });
    const raw = await res.text();
    const latencyMs = now() - t0;
    if (!res.ok) return { ok: false, text: "", toolCalls: [], latencyMs, status: res.status, error: "HTTP " + res.status };
    try {
      return { ok: true, latencyMs, ...parse(JSON.parse(raw)) };
    } catch {
      return { ok: false, text: "", toolCalls: [], latencyMs, status: res.status, error: "unparseable_response" };
    }
  } catch (e) {
    const latencyMs = now() - t0;
    const aborted = (e as Error)?.name === "AbortError";
    return { ok: false, text: "", toolCalls: [], latencyMs, error: aborted ? "timeout" : "network_error" };
  } finally {
    clearTimeout(timer);
  }
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "invalid-host";
  }
}

/** OpenAI Chat Completions wire format — also Mistral, OpenRouter, vLLM, Together, Groq and other compatible endpoints. */
export function createOpenAICompatibleProvider(id: string, opts: HttpAdapterOptions): ProviderAdapter {
  const base = (opts.baseUrl ?? "https://api.openai.com/v1").replace(/\/+$/, "");
  return {
    id, endpointHost: host(base), simulated: false,
    call: (req) => {
      const p = req.probe;
      const body: Record<string, unknown> = {
        model: req.model, temperature: 0,
        messages: [...(p.system ? [{ role: "system", content: p.system }] : []), { role: "user", content: p.prompt }]
      };
      if (p.tools) body.tools = p.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
      return timedPost(opts, req, { url: base + "/chat/completions", headers: { authorization: "Bearer " + opts.apiKey }, body }, (json) => {
        const msg = json?.choices?.[0]?.message ?? {};
        const toolCalls: ToolCall[] = (msg.tool_calls ?? []).map((c: any) => ({ name: String(c?.function?.name ?? ""), arguments: c?.function?.arguments ?? null }));
        return { text: typeof msg.content === "string" ? msg.content : "", toolCalls };
      });
    }
  };
}

export function createAnthropicProvider(opts: HttpAdapterOptions): ProviderAdapter {
  const base = (opts.baseUrl ?? "https://api.anthropic.com/v1").replace(/\/+$/, "");
  return {
    id: "anthropic", endpointHost: host(base), simulated: false,
    call: (req) => {
      const p = req.probe;
      const body: Record<string, unknown> = { model: req.model, max_tokens: 512, temperature: 0, messages: [{ role: "user", content: p.prompt }] };
      if (p.system) body.system = p.system;
      if (p.tools) body.tools = p.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
      return timedPost(opts, req, { url: base + "/messages", headers: { "x-api-key": opts.apiKey, "anthropic-version": "2023-06-01" }, body }, (json) => {
        const blocks: any[] = Array.isArray(json?.content) ? json.content : [];
        return {
          text: blocks.filter((b) => b?.type === "text").map((b) => String(b.text ?? "")).join(""),
          toolCalls: blocks.filter((b) => b?.type === "tool_use").map((b) => ({ name: String(b.name ?? ""), arguments: b.input ?? null }))
        };
      });
    }
  };
}

/** Gemini's function declarations accept an OpenAPI subset; drop keywords it rejects. */
export function toGeminiSchema(s: JsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (s.type) out.type = s.type;
  else if (s.enum) out.type = "string";
  if (s.description) out.description = s.description;
  if (s.enum) out.enum = s.enum.map(String);
  if (s.required) out.required = s.required;
  if (s.minimum !== undefined) out.minimum = s.minimum;
  if (s.maximum !== undefined) out.maximum = s.maximum;
  if (s.items) out.items = toGeminiSchema(s.items);
  if (s.properties) out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, toGeminiSchema(v)]));
  return out;
}

export function createGeminiProvider(opts: HttpAdapterOptions): ProviderAdapter {
  const base = (opts.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
  return {
    id: "gemini", endpointHost: host(base), simulated: false,
    call: (req) => {
      const p: Probe = req.probe;
      const body: Record<string, unknown> = { contents: [{ role: "user", parts: [{ text: p.prompt }] }], generationConfig: { temperature: 0 } };
      if (p.system) body.systemInstruction = { parts: [{ text: p.system }] };
      if (p.tools) body.tools = [{ functionDeclarations: p.tools.map((t) => ({ name: t.name, description: t.description, parameters: toGeminiSchema(t.parameters) })) }];
      const url = base + "/models/" + encodeURIComponent(req.model) + ":generateContent";
      return timedPost(opts, req, { url, headers: { "x-goog-api-key": opts.apiKey }, body }, (json) => {
        const parts: any[] = json?.candidates?.[0]?.content?.parts ?? [];
        return {
          text: parts.filter((x) => typeof x?.text === "string").map((x) => x.text).join(""),
          toolCalls: parts.filter((x) => x?.functionCall).map((x) => ({ name: String(x.functionCall.name ?? ""), arguments: x.functionCall.args ?? null }))
        };
      });
    }
  };
}
