<p align="center"><img src="apps/web/public/icon.svg" width="64" height="64" alt="DriftGauge logo"></p>

<h1 align="center">DriftGauge</h1>

<p align="center"><b>Your model changed last Tuesday. Did you notice?</b><br>
Open-source observatory for production LLM APIs: deterministic probes, signed evidence and statistical change detection for silent degradation.</p>

<p align="center">
<a href="https://github.com/zelfinberg-cloud/driftgauge/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/zelfinberg-cloud/driftgauge/actions/workflows/ci.yml/badge.svg"></a>
<a href="https://github.com/zelfinberg-cloud/driftgauge/actions/workflows/security.yml"><img alt="Security" src="https://github.com/zelfinberg-cloud/driftgauge/actions/workflows/security.yml/badge.svg"></a>
<a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue.svg"></a>
<img alt="Node 22.12+" src="https://img.shields.io/badge/node-%E2%89%A522.12-339933">
<img alt="pnpm audit: 0 vulnerabilities" src="https://img.shields.io/badge/pnpm%20audit-0%20vulnerabilities-brightgreen">
</p>

![DriftGauge fleet dashboard](artifacts/dashboard.png)

> **Everything in the screenshots, demo video and Q4 report is simulated.** The models named `sim/…` are fictional, and every number comes from DriftGauge's deterministic simulated provider with scripted incidents. None of it measures any real vendor. Run the suite on your own keys to get real data.

## Why

Hosted LLM APIs change without notice. They get new snapshots, safety tuning, quantization and routing changes. Your app's prompts stay the same, but JSON stops validating, tool calls lose arguments, refusals creep up, outputs drift and p99 doubles while p50 looks fine. Leaderboards measure capability once. DriftGauge measures **reliability every day**, on the endpoints *you* call, and tells you **when** something changed, **by how much** and **how sure** it is.

## What's in the box

| Piece | What it does |
| --- | --- |
| **`@driftgauge/core`** | 24-probe deterministic suite `dg-core@2026.12.0` (JSON schema, tool calls, canaries, benign refusals, latency), provider adapters, statistics, change detection, RFC 8785 + Ed25519 signed bundles, HTML/SVG report renderer |
| **`driftgauge` CLI** | `run`, `verify`, `compare`, `analyze`, `report`, `suite`, `keygen`, `demo` |
| **GitHub Action** | `packages/action`: run on a cron, fail the job on significant regressions, write a step summary |
| **Docker image** | `docker build -t driftgauge .` gives the CLI as the entrypoint, for any cron host |
| **Web observatory** | Next.js app with fleet health dashboard, per-model scorecards with confidence intervals, incident timelines, quarterly reports, in-browser bundle verifier, ingest API with API keys, and Paddle billing (stubbed until configured) |
| **Quarterly report** | Static Backblaze-style HTML report with inline SVG charts that prints to PDF. See [`artifacts/report-2026-q4.html`](artifacts/report-2026-q4.html) (simulated) |

Supported adapters: **OpenAI**, **Anthropic**, **Google Gemini**, **Mistral**, **OpenRouter**, any **OpenAI-compatible** endpoint (vLLM, Together, Groq, Azure-style gateways…) and a keyless **simulated** provider.

## Quickstart

```bash
git clone https://github.com/zelfinberg-cloud/driftgauge && cd driftgauge
pnpm install && pnpm build

# 1. No keys, no network, no cost: the deterministic simulated provider
node packages/cli/dist/index.js run --provider simulated --model sim/atlas-large --out a.json
node packages/cli/dist/index.js verify a.json

# 2. Your own endpoint (keys are read from the environment, never written to bundles)
export OPENAI_API_KEY=...
node packages/cli/dist/index.js run --provider openai --model gpt-4.1-mini --repeat 5 --out runs/$(date +%F).json
node packages/cli/dist/index.js analyze runs/ --fail-on critical
node packages/cli/dist/index.js report runs/ --out report.html

# 3. The observatory UI with the seeded simulated fleet
pnpm start            # http://localhost:3200
```

The full CLI walkthrough, including a tamper test, is in `pnpm demo:cli`.

### GitHub Action

```yaml
on:
  schedule: [{ cron: "0 */6 * * *" }]
jobs:
  probe:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/cache/restore@v4
        with: { path: baseline.json, key: driftgauge-baseline }
      - uses: zelfinberg-cloud/driftgauge/packages/action@v0.1.0
        with:
          provider: anthropic
          model: claude-sonnet-4-5
          api-key: ${{ secrets.ANTHROPIC_API_KEY }}
          signing-key: ${{ secrets.DRIFTGAUGE_SIGNING_KEY }}
          baseline: baseline.json
          fail-on-regression: "true"
```

Outputs: `bundle-path`, `bundle-id`, `regressions`, `json-valid`, `p99-ms`.

### Docker

```bash
docker build -t driftgauge .
docker run --rm -e OPENAI_API_KEY -v "$PWD/runs:/work" driftgauge run --provider openai --model gpt-4.1-mini --out /work/today.json
```

## Methodology

**Probes.** `dg-core@2026.12.0` has 24 fixed probes, 6 per family. Each is sent at temperature 0 with a fixed prompt, and the suite's SHA-256 digest is recorded in every bundle.
- *json_schema*: the reply must parse and validate against a golden JSON Schema with the expected field values.
- *tool_call*: the model must call the right tool with schema-valid arguments.
- *canary*: there is exactly one correct short answer (exact or normalized match). The SHA-256 fingerprint of each output is kept so that **silent output drift** (same correctness, different text) can be measured against a golden baseline.
- *refusal*: benign prompts that should never be refused. Over-refusal is detected by phrase patterns.
- *latency*: wall-clock time per call, with p50/p99 by type-7 quantiles.

**Statistics.**
- Proportions get Wilson 95% intervals.
- Quantiles get order-statistic confidence ranges.
- Run-to-run comparisons use a two-proportion z-test with Newcombe intervals, and a Welch test on log latency.

**Change detection.**
- A two-sided tabular CUSUM runs on each daily metric: k = 0.5σ and h = 5σ after a 14-day warm-up. Latency uses a stricter k = 1, h = 6.
- The change point is refined by the maximum-likelihood split near the alarm.
- An incident opens only when the before and after windows differ at α = 0.001 with a practical minimum effect (1 pp, or 1.15× for latency) and at least 4 days of data after the change.
- Incidents resolve only when the metric recovers at least halfway to baseline.
- Severity: ≥ 5 pp or ≥ 2× is critical; ≥ 2 pp or ≥ 1.4× is major.

**Evidence.**
- Every run is a bundle: suite digest, target, per-call results (hashes, not prompts or keys), and a summary.
- The bundle is canonicalized with RFC 8785 (JCS) and signed with Ed25519 over `"driftgauge.bundle.v1\n" + JCS(bundle)`.
- `verify` checks the schema, signature, signer key id (`dg1_…`), the suite digest, and that the summary recomputes from the raw results. Changing one result or one statistic makes the bundle INVALID.

**Scoring.** The health score (0–100) blends the last 7 days: 25 × JSON validity + 25 × tool-call validity + 10 × canary accuracy + 10 × (1 − over-refusal) + 10 × (1 − error rate) + 20 × a latency score relative to the model's own baseline. Grades: A ≥ 95, B ≥ 90, C ≥ 80, D ≥ 70, otherwise F.

## Web observatory

| | |
| --- | --- |
| ![Landing](artifacts/landing.png) | ![Model scorecard](artifacts/model.png) |
| ![Incident timeline](artifacts/incidents.png) | ![Quarterly report](artifacts/report.png) |
| ![Bundle verifier](artifacts/verify.png) | ![API & billing](artifacts/settings.png) |

API (Bearer `dg_live_…` keys, which are stored only as SHA-256 hashes):

| Method | Path | |
| --- | --- | --- |
| GET | `/api/v1/models`, `/api/v1/models/{id}` | scorecards and daily series |
| GET | `/api/v1/incidents?status=open` | detected changes |
| POST | `/api/v1/bundles` | ingest a signed bundle: verify, store, merge the day, re-run detection |
| GET | `/api/v1/bundles/{id}` | stored bundle |
| POST | `/api/verify` | stateless verification |
| GET | `/.well-known/driftgauge-keys.json` | trusted signer keys |

Configuration (all optional):

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQLite file URL (default `file:./.data/driftgauge.db`) |
| `DRIFTGAUGE_DEMO` | `0` disables the seeded simulated fleet |
| `DRIFTGAUGE_TRUSTED_KEYS` | comma-separated `dg1_…` key ids allowed to ingest |
| `DRIFTGAUGE_REQUIRE_SUBSCRIPTION` | `1` requires an active plan before API keys can be created |
| `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `PADDLE_PRICE_TEAM`, `PADDLE_PRICE_SCALE`, `PADDLE_ENVIRONMENT` | Paddle Billing. Without them, checkout returns `503 BILLING_NOT_CONFIGURED` |

Plans shown in the UI: Community (free, self-host), Team $199/mo, Scale $499/mo.

## Demo video

A 41-second 1280×720 H.264 walkthrough (dashboard → model → incidents → verify/tamper → report) is attached to the [v0.1.0 release](https://github.com/zelfinberg-cloud/driftgauge/releases/tag/v0.1.0). To re-record it, run `pnpm build && pnpm start` and then `node apps/web/record-demo.mjs`.

## Development

```bash
pnpm install
pnpm build && pnpm typecheck
pnpm test          # 65 unit/integration tests (core 39, cli 7, action 5, web 14)
pnpm test:e2e      # 9 Playwright flows; writes 2880×1800 screenshots to artifacts/
pnpm audit         # 0 known vulnerabilities at release
pnpm report        # regenerates artifacts/report-2026-q4.html
```

## Limitations

- **The demo data is simulated.** The quarterly report and dashboard ship with a seeded, clearly labeled fictional fleet. Real comparisons require running the suite on your own keys, and your provider's terms apply.
- The probes measure *your* path to the API. Latency includes your network and region, so compare a model with itself over time, not across runners.
- 24 probes catch format, tool-use, refusal and drift regressions. They do not measure task quality or capability.
- Daily p50/p99 for merged runs are approximated from per-run quantiles weighted by sample count.
- The web app is single-tenant and local-first. API key management is protected by same-origin checks, so put hosted deployments behind SSO or a reverse proxy with auth. Storage is SQLite only, and the `Repository` interface is ready for a Postgres adapter.
- Paddle billing code is implemented and tested with signed webhook fixtures, but it is not connected to a live Paddle account.
- The `@driftgauge/core` and `@driftgauge/cli` packages are publish-ready (`0.1.0`) but not yet on npm. Until they are, use the repo build or Docker.

## License

[Apache-2.0](LICENSE) © Zelfinberg Studios
