import { getRepository } from "@/server/context";
import { modelView } from "@/server/data";
import { handler, HttpError, json, rateLimit } from "@/server/security/http";
import { requireApiKey } from "@/server/services/api-keys";

/** Full daily series, scorecard and incidents for one model. Optional ?from=YYYY-MM-DD&to=YYYY-MM-DD. */
export const GET = handler(async (req: Request, ctx: { params: Promise<{ id: string[] }> }) => {
  rateLimit(req, "api", 600);
  requireApiKey(getRepository(), req);
  const id = (await ctx.params).id.map(decodeURIComponent).join("/");
  const v = modelView(id);
  if (!v) throw new HttpError(404, "NOT_FOUND", "Unknown model.");
  const q = new URL(req.url).searchParams;
  const from = q.get("from") ?? "0000-00-00";
  const to = q.get("to") ?? "9999-99-99";
  return json({ model: v.model, scorecard: v.scorecard, incidents: v.incidents, days: v.days.filter((d) => d.day >= from && d.day <= to) });
});
