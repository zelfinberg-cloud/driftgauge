import { DgError } from "../crypto/errors.js";
import type { ProviderAdapter } from "../types.js";
import { createAnthropicProvider, createGeminiProvider, createOpenAICompatibleProvider, type FetchLike } from "./http.js";
import { createSimulatedProvider } from "./simulated.js";

export const PROVIDERS = {
  simulated: { env: null, label: "Simulated (offline, deterministic)" },
  openai: { env: "OPENAI_API_KEY", label: "OpenAI" },
  anthropic: { env: "ANTHROPIC_API_KEY", label: "Anthropic" },
  gemini: { env: "GEMINI_API_KEY", label: "Google Gemini" },
  mistral: { env: "MISTRAL_API_KEY", label: "Mistral" },
  openrouter: { env: "OPENROUTER_API_KEY", label: "OpenRouter" },
  "openai-compatible": { env: "DRIFTGAUGE_API_KEY", label: "Any OpenAI-compatible endpoint (--base-url)" }
} as const;

export type ProviderId = keyof typeof PROVIDERS;

export function isProviderId(id: string): id is ProviderId {
  return Object.hasOwn(PROVIDERS, id);
}

/** Builds an adapter from a provider id. Keys come from the environment map passed in; nothing is logged. */
export function createProvider(id: string, options: { env?: Record<string, string | undefined>; baseUrl?: string; fetch?: FetchLike; seed?: string } = {}): ProviderAdapter {
  if (!isProviderId(id)) throw new DgError("UNKNOWN_PROVIDER", `Unknown provider "${id}". Use one of: ${Object.keys(PROVIDERS).join(", ")}`);
  if (id === "simulated") return createSimulatedProvider({ seed: options.seed });
  const envName = PROVIDERS[id].env!;
  const apiKey = options.env?.[envName];
  if (!apiKey) throw new DgError("MISSING_API_KEY", `Set ${envName} to run against ${PROVIDERS[id].label}.`);
  const http = { apiKey, baseUrl: options.baseUrl, fetch: options.fetch };
  switch (id) {
    case "anthropic":
      return createAnthropicProvider(http);
    case "gemini":
      return createGeminiProvider(http);
    case "mistral":
      return createOpenAICompatibleProvider("mistral", { ...http, baseUrl: options.baseUrl ?? "https://api.mistral.ai/v1" });
    case "openrouter":
      return createOpenAICompatibleProvider("openrouter", { ...http, baseUrl: options.baseUrl ?? "https://openrouter.ai/api/v1" });
    case "openai-compatible":
      if (!options.baseUrl) throw new DgError("MISSING_BASE_URL", "openai-compatible needs --base-url.");
      return createOpenAICompatibleProvider("openai-compatible", http);
    default:
      return createOpenAICompatibleProvider("openai", http);
  }
}
