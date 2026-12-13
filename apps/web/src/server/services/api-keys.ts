import { config } from "../config";
import type { ApiKeyRow, Repository } from "../repository";
import { HttpError } from "../security/http";
import { newId, nowIso, randomToken, sha256 } from "../security/crypto";
import { hasActiveSubscription } from "./billing";

/** Creates an API key. The plaintext is returned once and only its SHA-256 is stored. */
export function createApiKey(repo: Repository, name: string): { key: string; row: ApiKeyRow } {
  const clean = name.trim().slice(0, 60);
  if (!clean) throw new HttpError(422, "INVALID_NAME", "Give the key a name.");
  if (config.requireSubscription && !hasActiveSubscription(repo)) throw new HttpError(402, "SUBSCRIPTION_REQUIRED", "An active Team or Scale subscription is required to create API keys on this deployment.");
  if (repo.listApiKeys().filter((k) => !k.revoked_at).length >= 25) throw new HttpError(409, "KEY_LIMIT", "Revoke an existing key first (limit 25 active keys).");
  const key = "dg_live_" + randomToken(24);
  const row: ApiKeyRow = { id: newId(), name: clean, prefix: key.slice(0, 14), created_at: nowIso(), last_used_at: null, revoked_at: null };
  repo.createApiKey(row, sha256(key));
  return { key, row };
}

/** Authenticates "Authorization: Bearer dg_live_…". */
export function requireApiKey(repo: Repository, req: Request): ApiKeyRow {
  const header = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(dg_live_[A-Za-z0-9_-]{20,64})$/.exec(header.trim());
  if (!m) throw new HttpError(401, "UNAUTHENTICATED", "Send Authorization: Bearer <API key>. Create keys under Settings → API keys.");
  const row = repo.findApiKeyByHash(sha256(m[1]!));
  if (!row || row.revoked_at) throw new HttpError(401, "UNAUTHENTICATED", "API key is invalid or revoked.");
  repo.touchApiKey(row.id, nowIso());
  return row;
}
