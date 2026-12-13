import { canonicalize } from "./crypto/jcs.js";
import { sha256Canonical, sha256Hex, withoutSignature } from "./crypto/hash.js";
import { base64urlDecodeStrict, utf8Encode } from "./crypto/encoding.js";
import { publicKeyFromPrivate, signBytes, verifyBytes } from "./crypto/ed25519.js";
import { summarize } from "./runner.js";
import { DEFAULT_SUITE, suiteDigest } from "./suite.js";
import type { ProbeResult, RunSummary, Suite } from "./types.js";

export const BUNDLE_SCHEMA = "driftgauge.bundle.v1";
export const RUNNER_NAME = "driftgauge";
export const RUNNER_VERSION = "0.1.0";

export interface ResultBundle {
  schema: typeof BUNDLE_SCHEMA;
  bundle_id: string;
  suite: { id: string; version: string; sha256: string };
  target: { provider: string; model: string; endpoint_host: string };
  /** True when produced by the simulated provider. Simulated bundles are never real measurements. */
  simulated: boolean;
  started_at: string;
  finished_at: string;
  runner: { name: string; version: string };
  drift_baseline: Record<string, string>;
  results: ProbeResult[];
  summary: RunSummary;
  signer: { key_id: string; public_key: string };
  signature: { algorithm: "Ed25519"; encoding: "base64url"; value: string };
}

export type UnsignedBundle = Omit<ResultBundle, "signature" | "signer" | "bundle_id">;

/** Stable key identifier: "dg1_" + first 16 hex of SHA-256(raw public key). */
export function keyId(publicKey: string): string {
  return "dg1_" + sha256Hex(base64urlDecodeStrict(publicKey, 32)).slice(0, 16);
}

function signingInput(bundle: object): Uint8Array {
  return utf8Encode(BUNDLE_SCHEMA + "\n" + canonicalize(withoutSignature(bundle)));
}

/** Signs a bundle: Ed25519 over "driftgauge.bundle.v1\n" + RFC 8785 JCS(bundle without signature). */
export function signBundle(unsigned: UnsignedBundle, privateKey: string): ResultBundle {
  const publicKey = publicKeyFromPrivate(privateKey);
  const withSigner = { ...unsigned, signer: { key_id: keyId(publicKey), public_key: publicKey } };
  const bundle_id = "dgb_" + sha256Canonical(withSigner).slice(0, 24);
  const body = { bundle_id, ...withSigner };
  return { ...body, signature: { algorithm: "Ed25519", encoding: "base64url", value: signBytes(signingInput(body), privateKey) } } as ResultBundle;
}

export function buildBundle(args: { suite?: Suite; provider: string; model: string; endpointHost: string; simulated: boolean; startedAt: string; finishedAt: string; results: ProbeResult[]; summary: RunSummary; driftBaseline: Record<string, string> }, privateKey: string): ResultBundle {
  const suite = args.suite ?? DEFAULT_SUITE;
  return signBundle({
    schema: BUNDLE_SCHEMA,
    suite: { id: suite.id, version: suite.version, sha256: suiteDigest(suite) },
    target: { provider: args.provider, model: args.model, endpoint_host: args.endpointHost },
    simulated: args.simulated,
    started_at: args.startedAt,
    finished_at: args.finishedAt,
    runner: { name: RUNNER_NAME, version: RUNNER_VERSION },
    drift_baseline: args.driftBaseline,
    results: args.results,
    summary: args.summary
  }, privateKey);
}

export interface VerifyCheck {
  id: "schema" | "signature" | "signer" | "summary" | "suite" | "trust";
  ok: boolean;
  detail: string;
}

export interface BundleVerification {
  valid: boolean;
  trusted: boolean | null;
  sha256: string | null;
  key_id: string | null;
  checks: VerifyCheck[];
}

/**
 * Verifies a bundle offline: schema marker, Ed25519 signature over the canonical payload,
 * signer key id, summary recomputed from raw results, and suite digest for known suites.
 * `trustedKeyIds`, when given, also decides whether the signer is trusted.
 */
export async function verifyBundle(input: unknown, options: { trustedKeyIds?: string[]; suites?: Suite[] } = {}): Promise<BundleVerification> {
  const checks: VerifyCheck[] = [];
  const fail = (id: VerifyCheck["id"], detail: string): BundleVerification => {
    checks.push({ id, ok: false, detail });
    return { valid: false, trusted: null, sha256: null, key_id: null, checks };
  };
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("schema", "Bundle must be a JSON object.");
  const b = input as Partial<ResultBundle>;
  if (b.schema !== BUNDLE_SCHEMA) return fail("schema", `Expected schema "${BUNDLE_SCHEMA}".`);
  if (!Array.isArray(b.results) || !b.summary || !b.signer || !b.signature || !b.target || !b.suite) return fail("schema", "Bundle is missing required sections.");
  checks.push({ id: "schema", ok: true, detail: BUNDLE_SCHEMA });
  let sigOk = false;
  try {
    if (b.signature.algorithm !== "Ed25519" || b.signature.encoding !== "base64url") throw new Error("Unsupported signature algorithm.");
    sigOk = (await verifyBytes(signingInput(b), b.signature.value, b.signer.public_key)).valid;
    checks.push({ id: "signature", ok: sigOk, detail: sigOk ? "Ed25519 signature matches the RFC 8785 canonical payload." : "SIGNATURE_INVALID: payload was modified after signing or signed by another key." });
  } catch (e) {
    checks.push({ id: "signature", ok: false, detail: "SIGNATURE_INVALID: " + String((e as Error).message) });
  }
  let kidOk = false;
  try {
    kidOk = keyId(b.signer.public_key) === b.signer.key_id;
  } catch {
    kidOk = false;
  }
  checks.push({ id: "signer", ok: kidOk, detail: kidOk ? b.signer.key_id : "Signer key_id does not match the public key." });
  let sumOk = false;
  try {
    sumOk = canonicalize(summarize(b.results, b.drift_baseline ?? {})) === canonicalize(b.summary);
  } catch {
    sumOk = false;
  }
  checks.push({ id: "summary", ok: sumOk, detail: sumOk ? `Summary recomputed from ${b.results.length} raw results.` : "SUMMARY_MISMATCH: summary does not match the raw results." });
  const known = [DEFAULT_SUITE, ...(options.suites ?? [])].find((s) => s.id === b.suite!.id && s.version === b.suite!.version);
  const suiteOk = known ? suiteDigest(known) === b.suite.sha256 : true;
  checks.push({ id: "suite", ok: suiteOk, detail: known ? (suiteOk ? `Suite ${known.id}@${known.version} digest matches.` : "SUITE_MISMATCH: digest differs from the published suite.") : "Custom suite (digest recorded, not checked)." });
  let trusted: boolean | null = null;
  if (options.trustedKeyIds) {
    trusted = options.trustedKeyIds.includes(b.signer.key_id);
    checks.push({ id: "trust", ok: trusted, detail: trusted ? "Signer is in the trusted key list." : "Signer is not in the trusted key list." });
  }
  const valid = sigOk && kidOk && sumOk && suiteOk;
  return { valid, trusted, sha256: sha256Canonical(withoutSignature(b)), key_id: b.signer.key_id, checks };
}
