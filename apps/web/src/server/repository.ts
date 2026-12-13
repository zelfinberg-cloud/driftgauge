import type { DatabaseSync } from "node:sqlite";
import type { DailyAggregate, Incident } from "@driftgauge/core";

export interface ModelRow {
  id: string;
  label: string;
  adapter: string;
  adapter_label: string;
  description: string;
  simulated: boolean;
  created_at: string;
}

export interface BundleRow {
  id: string;
  model_id: string;
  day: string;
  sha256: string;
  key_id: string;
  simulated: boolean;
  trusted: boolean;
  received_at: string;
}

export interface ApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

export interface SubscriptionRow {
  paddle_subscription_id: string;
  paddle_customer_id: string | null;
  plan: string;
  status: string;
  current_period_end: string | null;
  last_event_occurred_at: string;
  updated_at: string;
}

/** Storage boundary. The bundled adapter is SQLite (node:sqlite); a Postgres adapter can implement the same interface. */
export interface Repository {
  transaction<T>(fn: () => T): T;
  getMeta(key: string): string | null;
  setMeta(key: string, value: string): void;
  listModels(): ModelRow[];
  getModel(id: string): ModelRow | null;
  upsertModel(m: ModelRow): void;
  getDays(modelId: string): DailyAggregate[];
  upsertDay(modelId: string, day: DailyAggregate, source: "simulated" | "bundles"): void;
  replaceIncidents(modelId: string, incidents: Incident[]): void;
  listIncidents(filter?: { modelId?: string; openOnly?: boolean; limit?: number }): Incident[];
  insertBundle(row: BundleRow, body: string): boolean;
  getBundleBody(id: string): string | null;
  listBundles(filter?: { modelId?: string; day?: string; limit?: number }): BundleRow[];
  createApiKey(row: ApiKeyRow, hash: string): void;
  listApiKeys(): ApiKeyRow[];
  findApiKeyByHash(hash: string): ApiKeyRow | null;
  touchApiKey(id: string, at: string): void;
  revokeApiKey(id: string, at: string): boolean;
  listSubscriptions(): SubscriptionRow[];
  getSubscription(id: string): SubscriptionRow | null;
  upsertSubscription(s: SubscriptionRow): void;
  insertWebhookEvent(e: { event_id: string; event_type: string; occurred_at: string; received_at: string }): boolean;
  completeWebhookEvent(id: string, outcome: string): void;
}

type Row = Record<string, unknown>;
const bool = (v: unknown) => v === 1 || v === 1n || v === true;

export class SqliteRepository implements Repository {
  constructor(private readonly db: DatabaseSync) {}

  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  getMeta(key: string) {
    const r = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as Row | undefined;
    return r ? String(r.value) : null;
  }
  setMeta(key: string, value: string) {
    this.db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }

  private model(r: Row): ModelRow {
    return { id: String(r.id), label: String(r.label), adapter: String(r.adapter), adapter_label: String(r.adapter_label), description: String(r.description), simulated: bool(r.simulated), created_at: String(r.created_at) };
  }
  listModels() {
    return (this.db.prepare("SELECT * FROM models ORDER BY created_at, id").all() as Row[]).map((r) => this.model(r));
  }
  getModel(id: string) {
    const r = this.db.prepare("SELECT * FROM models WHERE id = ?").get(id) as Row | undefined;
    return r ? this.model(r) : null;
  }
  upsertModel(m: ModelRow) {
    this.db.prepare("INSERT INTO models (id, label, adapter, adapter_label, description, simulated, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET label = excluded.label, adapter = excluded.adapter, adapter_label = excluded.adapter_label, description = excluded.description, simulated = excluded.simulated")
      .run(m.id, m.label, m.adapter, m.adapter_label, m.description, m.simulated ? 1 : 0, m.created_at);
  }

  getDays(modelId: string) {
    return (this.db.prepare("SELECT data FROM daily_metrics WHERE model_id = ? ORDER BY day").all(modelId) as Row[]).map((r) => JSON.parse(String(r.data)) as DailyAggregate);
  }
  upsertDay(modelId: string, day: DailyAggregate, source: "simulated" | "bundles") {
    this.db.prepare("INSERT INTO daily_metrics (model_id, day, source, data) VALUES (?, ?, ?, ?) ON CONFLICT(model_id, day) DO UPDATE SET source = excluded.source, data = excluded.data").run(modelId, day.day, source, JSON.stringify(day));
  }

  replaceIncidents(modelId: string, incidents: Incident[]) {
    this.db.prepare("DELETE FROM incidents WHERE model_id = ?").run(modelId);
    const ins = this.db.prepare("INSERT INTO incidents (id, model_id, metric, severity, start_day, resolved_day, data) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const i of incidents) ins.run(i.id, modelId, i.metric, i.severity, i.start_day, i.resolved_day, JSON.stringify(i));
  }
  listIncidents(filter: { modelId?: string; openOnly?: boolean; limit?: number } = {}) {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (filter.modelId) {
      where.push("model_id = ?");
      args.push(filter.modelId);
    }
    if (filter.openOnly) where.push("resolved_day IS NULL");
    const sql = "SELECT data FROM incidents" + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY start_day DESC, id LIMIT ?";
    args.push(Math.min(filter.limit ?? 500, 1000));
    return (this.db.prepare(sql).all(...args) as Row[]).map((r) => JSON.parse(String(r.data)) as Incident);
  }

  insertBundle(row: BundleRow, body: string) {
    const res = this.db.prepare("INSERT OR IGNORE INTO bundles (id, model_id, day, sha256, key_id, simulated, trusted, received_at, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(row.id, row.model_id, row.day, row.sha256, row.key_id, row.simulated ? 1 : 0, row.trusted ? 1 : 0, row.received_at, body);
    return Number(res.changes) === 1;
  }
  getBundleBody(id: string) {
    const r = this.db.prepare("SELECT body FROM bundles WHERE id = ?").get(id) as Row | undefined;
    return r ? String(r.body) : null;
  }
  listBundles(filter: { modelId?: string; day?: string; limit?: number } = {}) {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (filter.modelId) {
      where.push("model_id = ?");
      args.push(filter.modelId);
    }
    if (filter.day) {
      where.push("day = ?");
      args.push(filter.day);
    }
    args.push(Math.min(filter.limit ?? 50, 500));
    const rows = this.db.prepare("SELECT id, model_id, day, sha256, key_id, simulated, trusted, received_at FROM bundles" + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY day DESC, received_at DESC LIMIT ?").all(...args) as Row[];
    return rows.map((r) => ({ id: String(r.id), model_id: String(r.model_id), day: String(r.day), sha256: String(r.sha256), key_id: String(r.key_id), simulated: bool(r.simulated), trusted: bool(r.trusted), received_at: String(r.received_at) }));
  }

  private apiKey(r: Row): ApiKeyRow {
    return { id: String(r.id), name: String(r.name), prefix: String(r.prefix), created_at: String(r.created_at), last_used_at: r.last_used_at ? String(r.last_used_at) : null, revoked_at: r.revoked_at ? String(r.revoked_at) : null };
  }
  createApiKey(row: ApiKeyRow, hash: string) {
    this.db.prepare("INSERT INTO api_keys (id, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?)").run(row.id, row.name, row.prefix, hash, row.created_at);
  }
  listApiKeys() {
    return (this.db.prepare("SELECT * FROM api_keys ORDER BY created_at DESC").all() as Row[]).map((r) => this.apiKey(r));
  }
  findApiKeyByHash(hash: string) {
    const r = this.db.prepare("SELECT * FROM api_keys WHERE hash = ?").get(hash) as Row | undefined;
    return r ? this.apiKey(r) : null;
  }
  touchApiKey(id: string, at: string) {
    this.db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(at, id);
  }
  revokeApiKey(id: string, at: string) {
    return Number(this.db.prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(at, id).changes) === 1;
  }

  listSubscriptions() {
    return this.db.prepare("SELECT * FROM subscriptions ORDER BY updated_at DESC").all() as unknown as SubscriptionRow[];
  }
  getSubscription(id: string) {
    return (this.db.prepare("SELECT * FROM subscriptions WHERE paddle_subscription_id = ?").get(id) as unknown as SubscriptionRow | undefined) ?? null;
  }
  upsertSubscription(s: SubscriptionRow) {
    this.db.prepare("INSERT INTO subscriptions (paddle_subscription_id, paddle_customer_id, plan, status, current_period_end, last_event_occurred_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(paddle_subscription_id) DO UPDATE SET paddle_customer_id = excluded.paddle_customer_id, plan = excluded.plan, status = excluded.status, current_period_end = excluded.current_period_end, last_event_occurred_at = excluded.last_event_occurred_at, updated_at = excluded.updated_at")
      .run(s.paddle_subscription_id, s.paddle_customer_id, s.plan, s.status, s.current_period_end, s.last_event_occurred_at, s.updated_at);
  }
  insertWebhookEvent(e: { event_id: string; event_type: string; occurred_at: string; received_at: string }) {
    return Number(this.db.prepare("INSERT OR IGNORE INTO webhook_events (event_id, event_type, occurred_at, received_at) VALUES (?, ?, ?, ?)").run(e.event_id, e.event_type, e.occurred_at, e.received_at).changes) === 1;
  }
  completeWebhookEvent(id: string, outcome: string) {
    this.db.prepare("UPDATE webhook_events SET outcome = ? WHERE event_id = ?").run(outcome, id);
  }
}
