import { describe, expect, it } from "vitest";
import { getPath, validateSchema } from "../src/schema.js";

describe("validateSchema", () => {
  const schema = { type: "object" as const, additionalProperties: false, required: ["a", "b"], properties: { a: { type: "integer" as const, minimum: 1 }, b: { type: "array" as const, items: { type: "string" as const, pattern: "^x" }, minItems: 1 } } };
  it("accepts a valid value", () => expect(validateSchema({ a: 2, b: ["xy"] }, schema)).toEqual([]));
  it("reports missing, extra, type, pattern and bounds errors", () => {
    expect(validateSchema({ b: ["xy"] }, schema)[0]!.message).toBe("required property missing");
    expect(validateSchema({ a: 1, b: ["x"], c: 1 }, schema)[0]!.message).toBe("additional property not allowed");
    expect(validateSchema({ a: 1.5, b: ["x"] }, schema)[0]!.message).toMatch(/expected integer/);
    expect(validateSchema({ a: 1, b: ["y"] }, schema)[0]!.message).toBe("pattern mismatch");
    expect(validateSchema({ a: 0, b: [] }, schema).map((e) => e.message)).toEqual(["below minimum", "too few items"]);
  });
  it("supports enum and const", () => {
    expect(validateSchema("b", { enum: ["a"] })).toHaveLength(1);
    expect(validateSchema(3, { const: 3 })).toHaveLength(0);
  });
  it("reads dot paths", () => expect(getPath({ a: [{ b: 4 }] }, "a.0.b")).toBe(4));
});
