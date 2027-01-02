#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for file in .env .env.local .env.production .env.production.local; do
  if [[ -f "$file" ]]; then echo "Use a clean checkout without $file for isolated checks" >&2; exit 1; fi
done
if [[ ${1:-} != --isolated ]]; then
  exec env -i PATH="$PATH" HOME="$HOME" BROWSER_TOOLS_ROOT="${BROWSER_TOOLS_ROOT:-}" CHROMIUM_EXECUTABLE="${CHROMIUM_EXECUTABLE:-}" bash scripts/test-nexora-section.sh --isolated "$@"
fi
: "${BROWSER_TOOLS_ROOT:?Set the directory containing playwright-core}"
: "${CHROMIUM_EXECUTABLE:?Set the local Chromium binary path}"
export NODE_OPTIONS="--require=$PWD/scripts/offline-browser.cjs"
export VITE_SUPABASE_URL=https://studioflow-preview.invalid SUPABASE_URL=https://studioflow-preview.invalid
export VITE_SUPABASE_ANON_KEY=studioflow-offline-preview-fixture-key VITE_SUPABASE_PUBLISHABLE_KEY=studioflow-offline-preview-fixture-key
shift
if (( $# > 1 )); then echo "Expected at most one PRD path" >&2; exit 1; fi
if (( $# == 1 )); then
  node --import tsx scripts/verify-nexora-prd.mjs "$1"
fi
passed=()
npm run build
for check in nexora-voice-visibility public-homepage auth-role-selection auth-route-alias openwa-registration-ui nexora-demo-lead customer-pwa customer-booking-step2 booking-lifecycle-contract razorpay-checkout-readiness payment-reliability owner-navigation nexora-templates nexora-pricing nexora-pricing-compact nexora-ecosystem-routes nexora-product-visibility nexora-link-integrity nexora-salon-landing nexora-comparison-table nexora-phase03 technical-seo nexora-public-seo public-contrast nexora-design-browser nexora-phase03-browser; do
  echo "Running $check"
  node "scripts/verify-$check.mjs"
  passed+=("$check")
  echo "Passed $check"
done
node --import tsx scripts/verify-nexora-privacy-consent.mjs
echo "Passed nexora-privacy-consent"

if (( $# == 1 )); then
  node --import tsx scripts/verify-nexora-prd.mjs "$1" nexora-prd nexora-privacy-consent "${passed[@]}"
fi
