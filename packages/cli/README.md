# @driftgauge/cli

`driftgauge` runs a deterministic LLM reliability probe suite against your own API keys, signs tamper-evident result bundles, detects silent model drift and renders quarterly reports.

```bash
driftgauge run --provider openai --model gpt-4.1-mini --out today.json
driftgauge verify today.json
driftgauge analyze runs/ --fail-on critical
driftgauge report runs/ --out report.html
```

The `simulated` provider needs no key and makes no network calls. Full docs: https://github.com/zelfinberg-cloud/driftgauge#readme. Apache-2.0.
