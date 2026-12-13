import { getRepository } from "@/server/context";
import { handler, HttpError, json, requireSameOrigin } from "@/server/security/http";
import { nowIso } from "@/server/security/crypto";

export const DELETE = handler(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  requireSameOrigin(req);
  if (!getRepository().revokeApiKey((await ctx.params).id, nowIso())) throw new HttpError(404, "NOT_FOUND", "Unknown or already revoked key.");
  return json({ revoked: true });
});
