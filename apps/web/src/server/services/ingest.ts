import { aggregateFromSummary, detectIncidents, mergeAggregates, verifyBundle, type BundleVerification, type ResultBundle } from "@driftgauge/core";
import { config } from "../config";
import type { Repository } from "../repository";
import { HttpError } from "../security/http";
import { nowIso } from "../security/crypto";

const ADAPTER_LABELS: Record<string, string> = { openai: "OpenAI adapter", anthropic: "Anthropic adapter", gemini: "Gemini adapter", mistral: "Mistral adapter", openrouter: "OpenRouter adapter", "openai-compatible": "OpenAI-compatible adapter", simulated: "Simulated provider" };

export interface IngestResult {
  bundle_id: string;
  duplicate: boolean;
  model: string;
  day: string;
  verification: BundleVerification;
  open_incidents: number;
}

/** Verifies a signed bundle, stores it, rebuilds that model-day from all its bundles and re-runs change detection. */
export async function ingestBundle(repo: Repository, input: unknown): Promise<IngestResult> {
  const verification = await verifyBundle(input, { trustedKeyIds: config.trustedKeyIds });
  if (!verification.valid) throw new HttpError(422, "BUNDLE_INVALID", "Bundle failed verification.", verification.checks);
  const b = input as ResultBundle;
  const model = b.target.model.slice(0, 200);
  const day = b.finished_at.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new HttpError(422, "BUNDLE_INVALID", "finished_at must be an ISO timestamp.");
  const existing = repo.getModel(model);
  if (existing && existing.simulated !== b.simulated) throw new HttpError(409, "SIMULATION_MISMATCH", "Simulated and real bundles cannot be mixed under one model id.");
  return repo.transaction(() => {
    if (!existing) repo.upsertModel({ id: model, label: model, adapter: b.target.provider, adapter_label: ADAPTER_LABELS[b.target.provider] ?? b.target.provider, description: b.simulated ? "Simulated bundles uploaded via the API." : "Measured with the DriftGauge probe runner.", simulated: b.simulated, created_at: nowIso() });
    const inserted = repo.insertBundle({ id: b.bundle_id, model_id: model, day, sha256: verification.sha256!, key_id: b.signer.key_id, simulated: b.simulated, trusted: verification.trusted === true, received_at: nowIso() }, JSON.stringify(b));
    if (inserted) {
      const parts = repo.listBundles({ modelId: model, day, limit: 500 }).map((row) => aggregateFromSummary(day, (JSON.parse(repo.getBundleBody(row.id)!) as ResultBundle).summary));
      repo.upsertDay(model, mergeAggregates(day, parts), "bundles");
      repo.replaceIncidents(model, detectIncidents(model, repo.getDays(model)));
    }
    return { bundle_id: b.bundle_id, duplicate: !inserted, model, day, verification, open_incidents: repo.listIncidents({ modelId: model, openOnly: true }).length };
  });
}
