import { openDatabase } from "./db";
import { config } from "./config";
import { SqliteRepository, type Repository } from "./repository";
import { seedDemo } from "./services/seed";

const g = globalThis as unknown as { __dgRepo?: { path: string; repo: Repository } };

/** Process-wide repository (one SQLite connection per database path), seeded with the simulated demo on first use. */
export function getRepository(): Repository {
  const path = config.databasePath;
  if (g.__dgRepo && g.__dgRepo.path === path) return g.__dgRepo.repo;
  const repo = new SqliteRepository(openDatabase(path));
  if (config.autoSeed) seedDemo(repo);
  g.__dgRepo = { path, repo };
  return repo;
}

/** Test helper: forget the cached connection so the next call reopens (e.g. after changing DATABASE_URL). */
export function resetRepository(): void {
  g.__dgRepo = undefined;
}
