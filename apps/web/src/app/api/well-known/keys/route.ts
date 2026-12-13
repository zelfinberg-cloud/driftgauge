import { demoKeyPair, keyId } from "@driftgauge/core";
import { config } from "@/server/config";
import { handler, json } from "@/server/security/http";

export const GET = handler(async () => {
  const demo = demoKeyPair().publicKey;
  return json({
    schema: "driftgauge.keys.v1",
    trusted_key_ids: config.trustedKeyIds,
    keys: [{ key_id: keyId(demo), public_key: demo, label: "Public demo key — signs SIMULATED demo bundles only. Never trust it for real data.", trusted: false }]
  }, 200, { "Cache-Control": "public, max-age=300" });
});
