import { getRepository } from "@/server/context";
import { handler, json, rateLimit } from "@/server/security/http";
import { requireApiKey } from "@/server/services/api-keys";

export const GET = handler(async (req: Request) => {
  rateLimit(req, "api", 600);
  const repo = getRepository();
  requireApiKey(repo, req);
  const q = new URL(req.url).searchParams;
  return json({ data: repo.listIncidents({ modelId: q.get("model") ?? undefined, openOnly: q.get("open") === "true", limit: Number(q.get("limit") ?? 200) || 200 }) });
});
