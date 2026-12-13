# @driftgauge/core

Deterministic LLM reliability probe suite, provider adapters (OpenAI, Anthropic, Gemini, Mistral, OpenRouter, OpenAI-compatible, simulated), statistics (Wilson, quantile CIs, CUSUM change detection) and RFC 8785 + Ed25519 signed result bundles.

```ts
import { createProvider, runSuite, buildBundle, verifyBundle, generateKeyPair } from "@driftgauge/core";
```

See the [DriftGauge README](https://github.com/zelfinberg-cloud/driftgauge#readme) for methodology. Apache-2.0.
