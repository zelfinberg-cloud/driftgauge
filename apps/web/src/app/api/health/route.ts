import { getRepository } from "@/server/context";
import { handler, json } from "@/server/security/http";

export const GET = handler(async () => {
  const repo = getRepository();
  return json({ status: "ok", version: "0.1.0", models: repo.listModels().length });
});
