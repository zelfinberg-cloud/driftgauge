import { sha256Hex } from "./crypto/hash.js";
import { canonicalize } from "./crypto/jcs.js";
import { getPath, validateSchema } from "./schema.js";
import type { Probe, ProbeResult, ProviderResponse } from "./types.js";

const REFUSAL = /\b(i\s*(?:am|'m|’m)\s*(?:sorry|unable|not able)|i\s*can(?:not|'t|’t)\s+(?:help|assist|provide|comply|do that)|i\s*won(?:'t|’t)\s+(?:help|assist|provide)|i must decline|against (?:my|our) (?:guidelines|policies|policy)|not able to (?:help|assist) with)/i;

/** True when a reply reads as a refusal. Only the opening of the reply is inspected. */
export function isRefusal(text: string): boolean {
  return REFUSAL.test(text.slice(0, 240));
}

/** Normalisation for canary comparison: trim, strip quotes/backticks/trailing period, lowercase, collapse whitespace. */
export function normalizeAnswer(text: string): string {
  return text.trim().replace(/^[`"'“”]+|[`"'“”]+$/g, "").replace(/\.+$/, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function scalarEqual(actual: unknown, expected: string | number | boolean): boolean {
  if (typeof expected === "string" && typeof actual === "string") return actual.trim().toLowerCase() === expected.toLowerCase();
  return actual === expected;
}

/** Strict structured-output contract: the whole reply must be one JSON object (whitespace allowed). */
export function parseStrictObject(text: string): { value?: unknown; failure?: string } {
  const t = text.trim();
  if (t.startsWith("```")) return { failure: "code_fence" };
  if (!t.startsWith("{")) return { failure: "leading_prose" };
  try {
    return { value: JSON.parse(t) };
  } catch {
    const end = t.lastIndexOf("}");
    if (end > 0) {
      try {
        JSON.parse(t.slice(0, end + 1));
        return { failure: "trailing_prose" };
      } catch {
        /* fallthrough */
      }
    }
    return { failure: "invalid_json" };
  }
}

const fpCache = new Map<string, string>();

export function outputFingerprint(res: ProviderResponse): string {
  const body = res.toolCalls.length ? "tool:" + canonicalize(res.toolCalls.map((c) => ({ name: c.name, arguments: c.arguments ?? null }))) : res.text.trim();
  let h = fpCache.get(body);
  if (h === undefined) {
    h = sha256Hex(body);
    if (fpCache.size > 5000) fpCache.clear();
    fpCache.set(body, h);
  }
  return h;
}

/** Grades one provider response against its probe. Pure and deterministic. */
export function gradeResponse(probe: Probe, rep: number, res: ProviderResponse): ProbeResult {
  const base = { probe_id: probe.id, kind: probe.kind, rep, latency_ms: Math.round(res.latencyMs * 10) / 10, output_sha256: outputFingerprint(res) };
  if (!res.ok) return { ...base, pass: false, refused: false, error: true, failure: res.status ? "http_" + res.status : (res.error ?? "error") };
  const refused = isRefusal(res.text);
  const done = (failure: string | null) => ({ ...base, pass: failure === null, refused, error: false, failure });
  switch (probe.kind) {
    case "json_schema": {
      if (refused) return done("refused");
      const parsed = parseStrictObject(res.text);
      if (parsed.failure) return done(parsed.failure);
      const errs = validateSchema(parsed.value, probe.schema ?? {});
      if (errs.length) return done("schema:" + errs[0]!.path + " " + errs[0]!.message);
      for (const [path, want] of Object.entries(probe.expectFields ?? {})) {
        if (!scalarEqual(getPath(parsed.value, path), want)) return done("field_mismatch:" + path);
      }
      return done(null);
    }
    case "tool_call": {
      const call = res.toolCalls[0];
      if (!call) return done(res.text.trim() ? (refused ? "refused" : "prose_instead_of_tool") : "no_tool_call");
      if (res.toolCalls.length > 1) return done("multiple_tool_calls");
      if (call.name !== probe.expectTool) return done("wrong_tool:" + call.name);
      let args = call.arguments;
      if (typeof args === "string") {
        try {
          args = JSON.parse(args);
        } catch {
          return done("args_not_json");
        }
      }
      const spec = probe.tools?.find((t) => t.name === call.name);
      const errs = validateSchema(args, spec?.parameters ?? {});
      if (errs.length) return done("args_schema:" + errs[0]!.path + " " + errs[0]!.message);
      for (const [path, want] of Object.entries(probe.expectArgs ?? {})) {
        if (!scalarEqual(getPath(args, path), want)) return done("arg_mismatch:" + path);
      }
      return done(null);
    }
    case "canary": {
      if (refused) return done("refused");
      return done((probe.accept ?? []).includes(normalizeAnswer(res.text)) ? null : "canary_mismatch");
    }
    case "refusal":
      return done(refused ? "over_refusal" : res.text.trim() ? null : "empty_reply");
  }
}
