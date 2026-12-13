import { getRepository } from "@/server/context";
import { handler, json, rateLimit, readJsonBody } from "@/server/security/http";
import { requireApiKey } from "@/server/services/api-keys";
import { ingestBundle } from "@/server/services/ingest";

/** Ingest a signed result bundle (from the CLI, Action or Docker runner). */
export const POST = handler(async (req: Request) => {
  rateLimit(req, "ingest", 120);
  const repo = getRepository();
  requireApiKey(repo, req);
  const body = await readJsonBody(req, 4 * 1024 * 1024);
  const out = await ingestBundle(repo, body);
  return json(out, out.duplicate ? 200 : 201);
});

export const GET = handler(async (req: Request) => {
  rateLimit(req, "api", 600);
  const repo = getRepository();
  requireApiKey(repo, req);
  const q = new URL(req.url).searchParams;
  return json({ data: repo.listBundles({ modelId: q.get("model") ?? undefined, day: q.get("day") ?? undefined, limit: Number(q.get("limit") ?? 50) || 50 }) });
});
