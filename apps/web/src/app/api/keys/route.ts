import { getRepository } from "@/server/context";
import { handler, HttpError, json, rateLimit, readJsonBody, requireSameOrigin } from "@/server/security/http";
import { createApiKey } from "@/server/services/api-keys";

/** Local-first workspace: same-origin requests from the Settings page manage keys. Put hosted deployments behind SSO. */
export const POST = handler(async (req: Request) => {
  rateLimit(req, "keys", 20);
  requireSameOrigin(req);
  const body = await readJsonBody(req, 2048);
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof (body as Record<string, unknown>).name !== "string") throw new HttpError(400, "INVALID_BODY", "Expected { name }.");
  const { key, row } = createApiKey(getRepository(), (body as { name: string }).name);
  return json({ key, ...row }, 201);
});

export const GET = handler(async (req: Request) => {
  requireSameOrigin(req);
  return json({ data: getRepository().listApiKeys() });
});
