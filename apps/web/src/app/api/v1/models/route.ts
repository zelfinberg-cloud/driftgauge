import { getRepository } from "@/server/context";
import { fleet } from "@/server/data";
import { handler, json, rateLimit } from "@/server/security/http";
import { requireApiKey } from "@/server/services/api-keys";

export const GET = handler(async (req: Request) => {
  rateLimit(req, "api", 600);
  requireApiKey(getRepository(), req);
  const f = fleet();
  return json({
    simulated: f.simulated,
    data: f.models.map((m) => ({ id: m.model.id, label: m.model.label, adapter: m.model.adapter, simulated: m.model.simulated, days: m.days.length, score: m.scorecard.score, grade: m.scorecard.grade, open_incidents: m.openIncidents, latest: m.days[m.days.length - 1] ?? null }))
  });
});
