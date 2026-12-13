#!/usr/bin/env bash
# Runs the protocol suite for all seven tiers (#70). Extra k6 flags pass through, e.g.
#   load-testing/run-tiers.sh -e BASE_URL=https://api.example -e THINK_SCALE=0.25
set -euo pipefail
cd "$(dirname "$0")/k6"
out="${OUT_DIR:-../results/$(date -u +%Y%m%d-%H%M%S)}"
mkdir -p "$out"
for tier in 1k 5k 10k 25k 50k 75k 100k; do
  echo "== tier $tier"
  k6 run -q -e TIER="$tier" "$@" --summary-export "$out/k6-$tier.json" protocol.js || true
done
echo "Summaries in $out"
