import { DEMO_MODELS, demoBundle } from "@driftgauge/core";
import { handler, HttpError, json } from "@/server/security/http";

/** The signed, SIMULATED sample bundle used by the verifier page. */
export const GET = handler(async (req: Request) => {
  const model = new URL(req.url).searchParams.get("model") ?? "sim/atlas-large";
  if (!DEMO_MODELS.some((m) => m.id === model)) throw new HttpError(404, "NOT_FOUND", "Unknown demo model.");
  return json(demoBundle(model), 200, { "Cache-Control": "public, max-age=3600" });
});
