#!/usr/bin/env bash
# Run from repository root in a fresh shell with only the four staging variables.
set -euo pipefail
node --input-type=module -e "import {stagingTarget} from './scripts/staging-target.mjs';stagingTarget()"
if [[ -n ${SUPABASE_DB_URL:-} || -n ${NODE_OPTIONS:-} || -n ${STUDIOFLOW_SKIP_HOSTED_BROWSER_AUDITS:-} ]]; then
  echo 'Use a clean shell without database, Node or browser skip overrides' >&2
  exit 2
fi
export PLAYWRIGHT_PACKAGE_ROOT="${PLAYWRIGHT_PACKAGE_ROOT:?Set the absolute Playwright installation directory}"
export BROWSER_TOOLS_ROOT="$PLAYWRIGHT_PACKAGE_ROOT"
export PREVIEW_URL=http://127.0.0.1:4179 LIVE_SEO_URL=http://127.0.0.1:4179
export STUDIOFLOW_LOCAL_AUDIT=1 STUDIOFLOW_REQUIRE_BROWSER_AUDITS=1
export E2E_OFFLINE_ORIGIN_ONLY=1 STUDIOFLOW_BOOKING_BROWSER_LOCAL=1 NEXORA_BROWSER_E2E=1
export QA_BROWSERS=chromium,firefox QA_REQUIRE_ALL_BROWSERS=1
export NEXORA_BROWSER_EVIDENCE_PATH=test-results/qa/owner.json QA_REPORT_PATH=test-results/qa/staging.json
mkdir -p test-results/qa
pg="studioflow-stage-$$"
docker run -d --name "$pg" -e POSTGRES_PASSWORD=disposable-test-only -p 127.0.0.1:55432:5432 postgres:17 >/dev/null
cleanup() {
  if [[ -n ${pid:-} ]]; then kill "$pid" 2>/dev/null || true; fi
  docker rm -f "$pg" >/dev/null
}
trap cleanup EXIT
for i in {1..60}; do docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres -q && break; sleep 1; done
docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres -q
export STUDIOFLOW_TEST_POSTGRES_URL=postgresql://postgres:disposable-test-only@127.0.0.1:55432/postgres
export STUDIOFLOW_DISPOSABLE_POSTGRES=yes
export GITHUB_SHA="$(git rev-parse HEAD)"
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=production PORT=4179 RENDER_GIT_COMMIT="$GITHUB_SHA" \
  node --require ./scripts/offline-browser.cjs dist/server.cjs >test-results/qa/preview.log 2>&1 &
pid=$!
for i in {1..60}; do kill -0 "$pid"; curl -fsS "$PREVIEW_URL/api/health" >/dev/null && break; sleep 1; done
kill -0 "$pid"
node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
const health=await (await fetch(process.env.PREVIEW_URL+'/api/health',{redirect:'error'})).json();
assert.equal(health.status,'ok');
assert.equal(health.commit,process.env.GITHUB_SHA);
NODE
STUDIOFLOW_STAGING_GATE=1 node scripts/run-all-verifications.mjs
node -e 'const c=require("./test-results/qa/staging.json").counts;if(!c.PASS||c.FAIL||c.BLOCKED||c.SKIPPED)process.exit(1)'
