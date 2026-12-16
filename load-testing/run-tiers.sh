#!/usr/bin/env bash
# Runs the k6 load suite across all seven tiers (#70, #131).
# Set MODE=protocol (default), MODE=hybrid (protocol + Chromium LCP/FCP/INP), or MODE=browser.
# Extra k6 flags pass through, e.g.:
#   MODE=hybrid load-testing/run-tiers.sh -e BASE_URL=https://api.internradar.kz \
#     -e FRONTEND_URL=https://internradar.kz -e THINK_SCALE=0.25
set -euo pipefail
cd "$(dirname "$0")/k6"
mode="${MODE:-protocol}"
case "$mode" in
  protocol) script="protocol.js" ;;
  hybrid) script="hybrid.js"; export K6_BROWSER_HEADLESS="${K6_BROWSER_HEADLESS:-true}" ;;
  browser) script="browser.js"; export K6_BROWSER_HEADLESS="${K6_BROWSER_HEADLESS:-true}" ;;
  *) echo "Unknown MODE=$mode (expected protocol, hybrid, or browser)" >&2; exit 2 ;;
esac
tiers="${TIERS:-1k 5k 10k 25k 50k 75k 100k}"
out="${OUT_DIR:-../results/$(date -u +%Y%m%d-%H%M%S)-${mode}}"
mkdir -p "$out"
for tier in $tiers; do
  echo "== tier $tier ($mode)"
  k6 run -q -e TIER="$tier" "$@" --summary-export "$out/k6-${mode}-${tier}.json" "$script" || true
done
echo "Summaries in $out"
