import { verifyBundle } from "@driftgauge/core";
import { config } from "@/server/config";
import { handler, json, rateLimit, readJsonBody } from "@/server/security/http";

/** Public, stateless verification of a result bundle (nothing is stored). */
export const POST = handler(async (req: Request) => {
  rateLimit(req, "verify", 60);
  const body = await readJsonBody(req, 4 * 1024 * 1024);
  return json(await verifyBundle(body, { trustedKeyIds: config.trustedKeyIds }));
});
