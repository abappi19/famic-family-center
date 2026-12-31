#!/usr/bin/env bash
# Smoke test for the family-center functions over HTTP, run against `bun run dev deploy --local`.
# Usage: scripts/smoke.sh [base URL]. Needs curl, jq and bun (bun makes the signed device keys).
set -uo pipefail

here=$(cd "$(dirname "$0")/.." && pwd)
B=${1:-http://127.0.0.1:54321/functions/v1/api}
secrets=$here/.local-secrets.env
secret() { grep "^$1=" "$secrets" | cut -d= -f2-; }
run=$(date +%s)
pass=0
fail=0

# req METHOD PATH [curl args...]: prints the body, leaves the status in $code.
req() {
  local method=$1 path=$2 out
  shift 2
  out=$(curl -s -o /tmp/famic-smoke.body -w '%{http_code}' -X "$method" "$B$path" "$@")
  code=$out
  cat /tmp/famic-smoke.body
}
json() { req "$1" "$2" -H 'content-type: application/json' "${@:3}"; }
check() { # check NAME EXPECTED_CODE [jq test]
  local ok=1
  [ "$code" = "$2" ] || ok=0
  if [ $ok = 1 ] && [ -n "${3:-}" ]; then jq -e "$3" /tmp/famic-smoke.body >/dev/null 2>&1 || ok=0; fi
  if [ $ok = 1 ]; then
    pass=$((pass + 1))
    printf 'pass  %s\n' "$1"
  else
    fail=$((fail + 1))
    printf 'FAIL  %s (got %s: %s)\n' "$1" "$code" "$(head -c 300 /tmp/famic-smoke.body)"
  fi
}
auth() { echo "authorization: Bearer $1"; }
# truth NAME COMMAND...: passes when the command succeeds.
truth() {
  local name=$1
  shift
  if "$@"; then code=ok; else code=no; fi
  check "$name" ok
}

# A device registration body with real signed keys, as the server checks the signatures.
device_body() {
  (cd "$here/../../packages/center" && bun -e "
    import { generateIdentity, generateSignedPrekey } from '@famic/crypto';
    const id = generateIdentity(); const s = generateSignedPrekey(id, 1);
    console.log(JSON.stringify({ name: 'Smoke phone', identityKey: id.identity.publicKey,
      identityKeySignature: id.identitySignature, signingKey: id.signing.publicKey,
      signedPrekeyId: s.keyId, signedPrekey: s.keyPair.publicKey,
      signedPrekeySignature: s.signature }));")
}

echo "== health and descriptor"
req GET /health >/dev/null
check 'GET /health' 200 '.ok == true'
req GET /famic-center >/dev/null
check 'GET /famic-center' 200 '.famic == 1 and (.endpoints.api | length > 0) and .endpoints.realtime.kind == "supabase"'

echo "== admin"
req OPTIONS /admin/api/v1/claim -H 'Origin: http://localhost:8081' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: authorization,content-type,x-famic-admin' -D /tmp/famic-smoke.head >/dev/null
truth 'OPTIONS claim (preflight) is 2xx' test "${code:0:1}" = 2
truth 'preflight allows x-famic-admin' grep -qi '^access-control-allow-headers:.*x-famic-admin' /tmp/famic-smoke.head
admin=(-H 'Origin: http://localhost:8081' -H 'X-Famic-Admin: 1')
json POST /admin/api/v1/claim "${admin[@]}" -d '{"setupToken":"wrong","operatorPassword":"smoke-operator-password"}' >/dev/null
truth 'claim with a wrong token is refused' test "${code:0:1}" = 4
setup=$(secret FAMIC_SETUP_TOKEN)
json POST /admin/api/v1/families -H 'Origin: http://localhost:8081' -d "{\"name\":\"Smoke family\",\"setupToken\":\"$setup\"}" >/dev/null
check 'POST admin families without X-Famic-Admin is refused' 403
json POST /admin/api/v1/families "${admin[@]}" -d '{"name":"Smoke family","setupToken":"wrong"}' >/dev/null
check 'POST admin families with a wrong setup token' 401
json POST /admin/api/v1/families "${admin[@]}" -d '{"name":"Smoke family"}' >/dev/null
check 'POST admin families with no token at all' 401
# The deploy CLI's call: the owner invite it printed, reserved with the setup token.
json POST /admin/api/v1/families "${admin[@]}" -D /tmp/famic-smoke.head -d "{\"name\":\"Smoke family\",\"setupToken\":\"$setup\"}" >/dev/null
if [ "$code" = 200 ]; then
  check 'POST admin families with the setup token (owner invite)' 200 '.familyId and .invite.code and (.invite.link | test("/join\\?f=.+&i="))'
  truth 'admin response allows the panel origin' grep -qiE '^access-control-allow-origin: (http://localhost:8081|\*)' /tmp/famic-smoke.head
  family=$(jq -r .familyId /tmp/famic-smoke.body)
  ownerCode=$(jq -r .invite.code /tmp/famic-smoke.body)
else
  check 'POST admin families with the setup token (center has a family: 409)' 409
  ownerCode=
fi

echo "== invites and sign-in"
if [ -n "$ownerCode" ]; then
  req GET "/invites/$ownerCode" >/dev/null
  check 'GET /invites/:code (owner invite)' 200 ".family.id == \"$family\" and .family.memberCount == 0"
fi
# Members join with Google only, and a Google ID token is bound to the center and used once, so the
# member routes (devices, envelopes, families) are covered by the unit tests, not by this script.
for path in /auth/signup /auth/login; do
  json POST "$path" -d '{"username":"smoke","password":"correct horse battery"}' >/dev/null
  check "POST $path is refused" 403 '.code == "google-only"'
done
json POST /auth/google -d '{"idToken":"a.b.c"}' >/dev/null
truth 'POST /auth/google refuses a bad token' test "${code:0:1}" = 4

echo "== internal"
req POST /internal/retention >/dev/null
check 'POST /internal/retention without the secret (404)' 404
req POST /internal/retention -H "$(auth "$(secret FAMIC_CRON_SECRET)")" >/dev/null
check 'POST /internal/retention with the secret' 200

echo
echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
