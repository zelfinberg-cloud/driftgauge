#!/usr/bin/env bash
# End-to-end CLI demo with the deterministic simulated provider: no API keys, no network, no cost.
set -euo pipefail
CLI="node packages/cli/dist/index.js"
OUT="${TMPDIR:-/tmp}/driftgauge-demo"
rm -rf "$OUT" && mkdir -p "$OUT"
echo "== probe suite"; $CLI suite | head -n 8
echo "== baseline run"; $CLI run --provider simulated --model sim/meridian-flash --repeat 3 --out "$OUT/baseline.json" --key "$OUT/key.json"
echo "== candidate run"; $CLI run --provider simulated --model sim/meridian-flash --repeat 3 --out "$OUT/candidate.json" --key "$OUT/key.json"
echo "== verify"; $CLI verify "$OUT/baseline.json" "$OUT/candidate.json"
echo "== compare"; $CLI compare "$OUT/baseline.json" "$OUT/candidate.json" || true
echo "== tamper test"; node -e 'const fs=require("fs");const b=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));b.results[0].pass=!b.results[0].pass;fs.writeFileSync(process.argv[2],JSON.stringify(b,null,2))' "$OUT/candidate.json" "$OUT/tampered.json"
if $CLI verify "$OUT/tampered.json"; then echo "tampering NOT detected"; exit 1; else echo "tampering detected (expected)"; fi
echo "== quarterly report"; $CLI report --demo --out "$OUT/report.html" && echo "wrote $OUT/report.html"
