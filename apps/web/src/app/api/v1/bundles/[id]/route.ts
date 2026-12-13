import { getRepository } from "@/server/context";
import { handler, HttpError, rateLimit } from "@/server/security/http";
import { requireApiKey } from "@/server/services/api-keys";

export const GET = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  rateLimit(req, "api", 600);
  const repo = getRepository();
  requireApiKey(repo, req);
  const body = repo.getBundleBody((await ctx.params).id);
  if (!body) throw new HttpError(404, "NOT_FOUND", "Unknown bundle.");
  return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
});
