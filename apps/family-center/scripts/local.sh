#!/usr/bin/env bash
# Local family center: Supabase (self-hosted, on Podman) plus the center's Edge Functions.
# Usage: scripts/local.sh up|down|status
set -euo pipefail
cd "$(dirname "$0")/.."

podman machine start >/dev/null 2>&1 || true
export DOCKER_HOST="unix://$(podman machine inspect --format '{{.ConnectionInfo.PodmanSocket.Path}}')"
export BUILDX_BUILDER=default

PID=.local-functions.pid
LOG=.local-functions.log
API=http://127.0.0.1:54321

urls() {
  echo "API:      $API"
  echo "Studio:   http://127.0.0.1:54323"
  echo "DB:       postgresql://postgres:postgres@127.0.0.1:54322/postgres"
  echo "Center:   $API/functions/v1/api  (health, famic-center, auth, ...)"
}

case "${1:-}" in
  up)
    # The stack reads auth.signing_keys_path at start, so the file must exist first.
    node ../../packages/ffc-cli/src/dev.ts local-keys
    supabase status >/dev/null 2>&1 || supabase start
    if ! { [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; }; then
      bun build.ts
      nohup supabase functions serve --no-verify-jwt --env-file .local-secrets.env >"$LOG" 2>&1 &
      echo $! >"$PID"
    fi
    for _ in $(seq 30); do curl -sf "$API/functions/v1/api/health" >/dev/null && break; sleep 1; done
    urls
    ;;
  down)
    [ -f "$PID" ] && kill "$(cat "$PID")" 2>/dev/null || true
    rm -f "$PID"
    supabase stop
    ;;
  status)
    supabase status || true
    { [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null && echo "functions serve: running"; } || echo "functions serve: stopped"
    urls
    ;;
  *) echo "usage: $0 up|down|status" >&2; exit 1 ;;
esac
