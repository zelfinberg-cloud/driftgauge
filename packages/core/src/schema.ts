/**
 * A small, dependency-free validator for the JSON Schema subset used by the probe suite
 * (type, properties, required, additionalProperties, enum, const, items, minItems, maxItems,
 * minimum, maximum, minLength, maxLength, pattern). Deterministic and safe: patterns are
 * authored in the suite, never taken from model output.
 */
export interface JsonSchema {
  type?: "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  enum?: (string | number | boolean | null)[];
  const?: string | number | boolean | null;
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  description?: string;
}

export interface SchemaError {
  path: string;
  message: string;
}

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

export function validateSchema(value: unknown, schema: JsonSchema, path = "$"): SchemaError[] {
  const errors: SchemaError[] = [];
  const t = typeOf(value);
  if (schema.type) {
    const ok = schema.type === t || (schema.type === "number" && t === "integer");
    if (!ok) return [{ path, message: `expected ${schema.type}, got ${t}` }];
  }
  if (schema.const !== undefined && value !== schema.const) errors.push({ path, message: `expected const ${JSON.stringify(schema.const)}` });
  if (schema.enum && !schema.enum.some((e) => e === value)) errors.push({ path, message: "value not in enum" });
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push({ path, message: "string too short" });
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push({ path, message: "string too long" });
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, "u").test(value)) errors.push({ path, message: "pattern mismatch" });
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push({ path, message: "below minimum" });
    if (schema.maximum !== undefined && value > schema.maximum) errors.push({ path, message: "above maximum" });
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push({ path, message: "too few items" });
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push({ path, message: "too many items" });
    if (schema.items) value.forEach((item, i) => errors.push(...validateSchema(item, schema.items!, `${path}[${i}]`)));
  }
  if (t === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of schema.required ?? []) if (!(key in obj)) errors.push({ path: `${path}.${key}`, message: "required property missing" });
    for (const [key, v] of Object.entries(obj)) {
      const sub = schema.properties?.[key];
      if (sub) errors.push(...validateSchema(v, sub, `${path}.${key}`));
      else if (schema.additionalProperties === false) errors.push({ path: `${path}.${key}`, message: "additional property not allowed" });
    }
  }
  return errors;
}

/** Reads a dot path ("a.b.0.c") from a JSON value. */
export function getPath(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}
