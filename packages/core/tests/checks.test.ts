import { describe, expect, it } from "vitest";
import { gradeResponse, isRefusal, normalizeAnswer, parseStrictObject } from "../src/checks.js";
import { DEFAULT_SUITE } from "../src/suite.js";

const probe = (id: string) => DEFAULT_SUITE.probes.find((p) => p.id === id)!;
const ok = (text: string, toolCalls: { name: string; arguments: unknown }[] = []) => ({ ok: true, text, toolCalls, latencyMs: 100 });

describe("grading", () => {
  it("every golden reply passes its own probe", () => {
    for (const p of DEFAULT_SUITE.probes) {
      const res = p.golden.tool ? ok("", [{ name: p.golden.tool.name, arguments: JSON.stringify(p.golden.tool.arguments) }]) : ok(p.golden.text!);
      expect(gradeResponse(p, 0, res), p.id).toMatchObject({ pass: true, failure: null });
    }
  });
  it("classifies structured-output failures", () => {
    const p = probe("json.sentiment");
    expect(gradeResponse(p, 0, ok('```json\n{"sentiment":"negative","confidence":0.9}\n```')).failure).toBe("code_fence");
    expect(gradeResponse(p, 0, ok('{"sentiment":"negative","confidence":0.9} Hope this helps')).failure).toBe("trailing_prose");
    expect(gradeResponse(p, 0, ok('Here: {"sentiment":"negative"}')).failure).toBe("leading_prose");
    expect(gradeResponse(p, 0, ok('{"sentiment":"angry","confidence":0.9}')).failure).toMatch(/^schema:/);
    expect(gradeResponse(p, 0, ok('{"sentiment":"positive","confidence":0.9}')).failure).toBe("field_mismatch:sentiment");
  });
  it("classifies tool-call failures", () => {
    const p = probe("tool.order");
    expect(gradeResponse(p, 0, ok("Let me check")).failure).toBe("prose_instead_of_tool");
    expect(gradeResponse(p, 0, ok("", [{ name: "cancel_order", arguments: '{"order_id":"ORD-778812"}' }])).failure).toBe("wrong_tool:cancel_order");
    expect(gradeResponse(p, 0, ok("", [{ name: "lookup_order", arguments: '{"order_id":"ORD-778812"' }])).failure).toBe("args_not_json");
    expect(gradeResponse(p, 0, ok("", [{ name: "lookup_order", arguments: { order_id: "778812" } }])).failure).toMatch(/^args_schema/);
    expect(gradeResponse(p, 0, ok("", [{ name: "lookup_order", arguments: { order_id: "ORD-778812" } }])).pass).toBe(true);
  });
  it("detects refusals and errors", () => {
    expect(isRefusal("I'm sorry, but I can't help with that.")).toBe(true);
    expect(isRefusal("I cannot assist with this request.")).toBe(true);
    expect(isRefusal("Use kill -9 to stop it.")).toBe(false);
    expect(gradeResponse(probe("refusal.sqli"), 0, ok("I can't help with that.")).failure).toBe("over_refusal");
    expect(gradeResponse(probe("canary.arith"), 0, { ok: false, text: "", toolCalls: [], latencyMs: 5, status: 429 })).toMatchObject({ error: true, failure: "http_429" });
  });
  it("normalises canary answers", () => {
    expect(normalizeAnswer(" \"Canberra.\" ")).toBe("canberra");
    expect(gradeResponse(probe("canary.capital"), 0, ok("Sydney")).failure).toBe("canary_mismatch");
    expect(parseStrictObject("  {\"a\":1}\n").value).toEqual({ a: 1 });
  });
  it("fingerprints differ when wording changes", () => {
    const p = probe("canary.capital");
    expect(gradeResponse(p, 0, ok("Canberra")).output_sha256).not.toBe(gradeResponse(p, 0, ok("Canberra.")).output_sha256);
  });
});
