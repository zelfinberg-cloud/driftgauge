import { join, resolve } from "node:path";

/** Centralised server configuration. Secrets come from the environment only. */
export const config = {
  get databasePath(): string {
    const url = process.env.DATABASE_URL ?? "file:./.data/driftgauge.db";
    if (!url.startsWith("file:")) throw new Error("Only file: SQLite URLs are supported by the bundled repository adapter.");
    return resolve(url.slice("file:".length));
  },
  get migrationsDir(): string {
    return process.env.DRIFTGAUGE_MIGRATIONS_DIR ?? join(process.cwd(), "migrations", "sqlite");
  },
  /** Seed the clearly-labelled simulated demo fleet on first boot (default on). */
  get autoSeed(): boolean {
    return process.env.DRIFTGAUGE_DEMO !== "false";
  },
  /** When true, API key creation requires an active paid subscription (hosted mode). Self-hosting defaults to false. */
  get requireSubscription(): boolean {
    return process.env.DRIFTGAUGE_REQUIRE_SUBSCRIPTION === "true";
  },
  get trustedKeyIds(): string[] {
    return (process.env.DRIFTGAUGE_TRUSTED_KEYS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  },
  get appUrl(): string {
    return (process.env.APP_URL ?? "http://localhost:3200").replace(/\/$/, "");
  },
  paddle: {
    get apiKey() { return process.env.PADDLE_API_KEY ?? ""; },
    get webhookSecret() { return process.env.PADDLE_WEBHOOK_SECRET ?? ""; },
    get apiBase() { return process.env.PADDLE_ENVIRONMENT === "production" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com"; },
    get prices(): Record<"team" | "scale", string> {
      return { team: process.env.PADDLE_PRICE_TEAM ?? "", scale: process.env.PADDLE_PRICE_SCALE ?? "" };
    },
    get webhookToleranceSeconds() { return Number(process.env.PADDLE_WEBHOOK_TOLERANCE_SECONDS ?? 300); }
  }
};
