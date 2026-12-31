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

echo "== invites and sign-up"
if [ -n "$ownerCode" ]; then
  req GET "/invites/$ownerCode" >/dev/null
  check 'GET /invites/:code (owner invite)' 200 ".family.id == \"$family\" and .family.memberCount == 0"
fi
signup() {
  local body="{\"username\":\"smoke$1$run\",\"fullName\":\"Smoke $1\",\"password\":\"correct horse battery\"}"
  json POST /auth/signup -d "$body" >/dev/null
  # Sign-up is 5 a minute per address, and every local call comes from the gateway's one address.
  if [ "$code" = 429 ]; then
    sleep "$(($(jq -r '.retryAfter // 60' /tmp/famic-smoke.body) + 1))"
    json POST /auth/signup -d "$body" >/dev/null
  fi
  check "POST /auth/signup ($1)" 200 '.token and .user.id'
}
signup a
ta=$(jq -r .token /tmp/famic-smoke.body)
ua=$(jq -r .user.id /tmp/famic-smoke.body)
signup b
tb=$(jq -r .token /tmp/famic-smoke.body)
ub=$(jq -r .user.id /tmp/famic-smoke.body)
if [ -n "$ownerCode" ]; then
  json POST "/invites/$ownerCode" -H "$(auth "$ta")" >/dev/null
  check 'POST /invites/:code (A redeems the owner invite: owner, no approval)' 200 ".familyId == \"$family\" and .status == \"active\""
  req GET "/families/$family/members" -H "$(auth "$ta")" >/dev/null
  check 'A is an admin (owner: the DELETE at the end needs it)' 200 ".members[] | select(.id == \"$ua\") | .role == \"admin\""
  json POST /admin/api/v1/families "${admin[@]}" -d "{\"name\":\"Smoke family\",\"setupToken\":\"$setup\"}" >/dev/null
  check 'the setup token makes no more invites once a family exists' 409
  json POST "/invites/$ownerCode" -H "$(auth "$tb")" >/dev/null
  truth 'the owner invite is single-use' test "${code:0:1}" = 4
else
  # A family left over from an earlier run: A makes a family of its own so every route is covered.
  echo "      (the center already has a family: A creates one with POST /families)"
  json POST /families -H "$(auth "$ta")" -d '{"name":"Smoke family"}' >/dev/null
  check 'POST /families (A)' 200 '.family.id'
  family=$(jq -r .family.id /tmp/famic-smoke.body)
fi
# Admin is a role on the member's own session (no operator token).
req GET /admin/api/v1/settings -H "$(auth "$ta")" >/dev/null
check 'GET admin settings with the owner session' 200 '.name'
req GET /admin/api/v1/settings -H "$(auth "$tb")" >/dev/null
check 'GET admin settings with a session that is no admin' 403
json POST /admin/api/v1/slug "${admin[@]}" -H "$(auth "$ta")" -d '{"slug":"smoke"}' >/dev/null
check 'POST admin slug is gone' 404
json POST "/families/$family/invites" -H "$(auth "$ta")" >/dev/null
check 'POST /families/:id/invites' 200 '.invite.code'
code1=$(jq -r .invite.code /tmp/famic-smoke.body)
json POST "/invites/$code1" -H "$(auth "$tb")" >/dev/null
check 'POST /invites/:code (B)' 200 '.status == "pending"'
json PATCH "/families/$family/members/$ub" -H "$(auth "$ta")" -d '{"status":"active"}' >/dev/null
check 'PATCH member active (A approves B)' 200
req GET "/families/$family/members" -H "$(auth "$tb")" >/dev/null
check 'GET /families/:id/members (B)' 200

echo "== devices and keys"
json POST /devices -H "$(auth "$ta")" -d "$(device_body)" >/dev/null
check 'POST /devices (A)' 200 '.device.id'
da=$(jq -r .device.id /tmp/famic-smoke.body)
json POST /devices -H "$(auth "$tb")" -d "$(device_body)" >/dev/null
check 'POST /devices (B)' 200 '.device.id'
db=$(jq -r .device.id /tmp/famic-smoke.body)
prekeys=$(jq -nc --arg k1 "$(openssl rand -base64 32)" --arg k2 "$(openssl rand -base64 32)" \
  '{prekeys:[{keyId:1,publicKey:$k1},{keyId:2,publicKey:$k2}]}')
json POST "/devices/$da/prekeys" -H "$(auth "$ta")" -d "$prekeys" >/dev/null
check 'POST /devices/:id/prekeys (A)' 200
json POST "/devices/$db/prekeys" -H "$(auth "$tb")" -d "$prekeys" >/dev/null
check 'POST /devices/:id/prekeys (B)' 200
req GET "/devices/$db/prekeys" -H "$(auth "$tb")" >/dev/null
check 'GET /devices/:id/prekeys (B)' 200
req GET "/users/$ub/bundles" -H "$(auth "$ta")" >/dev/null
check 'GET /users/:id/bundles (A fetches B)' 200 ".bundles[0].deviceId == \"$db\" and .bundles[0].oneTimePrekey"
req GET "/users/$ua/bundles" -H "$(auth "$tb")" >/dev/null
check 'GET /users/:id/bundles (B fetches A)' 200 ".bundles[0].deviceId == \"$da\""

echo "== envelopes"
json POST /envelopes -H "$(auth "$ta")" -d "{\"messages\":[{\"deviceId\":\"$db\",\"ciphertext\":\"c21va2U=\"}]}" >/dev/null
check 'POST /envelopes (A to B)' 200 '.envelopes | length == 1'
req GET /envelopes/count -H "$(auth "$tb")" >/dev/null
check 'GET /envelopes/count (B, 1)' 200 '.count == 1'
req GET /envelopes -H "$(auth "$tb")" >/dev/null
check 'GET /envelopes (B)' 200 '.envelopes[0].ciphertext == "c21va2U="'
env=$(jq -r '.envelopes[0].id' /tmp/famic-smoke.body)
json POST /envelopes/ack -H "$(auth "$tb")" -d "{\"ids\":[\"$env\"]}" >/dev/null
check 'POST /envelopes/ack (B)' 200
req GET /envelopes/count -H "$(auth "$tb")" >/dev/null
check 'GET /envelopes/count (B, 0)' 200 '.count == 0'

echo "== attachments"
head -c 512 /dev/urandom >/tmp/famic-smoke.att
req POST "/attachments?to=$db" -H "$(auth "$ta")" -H 'content-type: application/octet-stream' --data-binary @/tmp/famic-smoke.att >/dev/null
check 'POST /attachments (A to B)' 200 '.attachment.id'
att=$(jq -r .attachment.id /tmp/famic-smoke.body)
req GET "/attachments/$att" -H "$(auth "$tb")" -D /tmp/famic-smoke.head >/dev/null
check 'GET /attachments/:id (302)' 302
location=$(grep -i '^location:' /tmp/famic-smoke.head | cut -d' ' -f2- | tr -d '\r')
truth 'download from the 302 location' cmp -s <(curl -s "$location") /tmp/famic-smoke.att
json POST "/attachments/$att/ack" -H "$(auth "$tb")" >/dev/null
check 'POST /attachments/:id/ack (B)' 200 '.ok == true'

echo "== realtime and me"
json POST /v1/realtime/token -H "$(auth "$ta")" >/dev/null
check 'POST /v1/realtime/token' 200 '.token | length > 0'
req GET /me -H "$(auth "$ta")" >/dev/null
check 'GET /me' 200 ".user.id == \"$ua\""
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/zero | tr '\0' 'x')" >/tmp/famic-smoke.png
req PUT /me/avatar -H "$(auth "$ta")" -F 'photo=@/tmp/famic-smoke.png;type=image/png' >/dev/null
check 'PUT /me/avatar' 200 '.user.avatarHash'

echo "== leave and re-join"
req DELETE "/families/$family/members/$ub" -H "$(auth "$tb")" >/dev/null
check 'DELETE /families/:id/members/:self (B leaves)' 200
req GET "/families/$family/members" -H "$(auth "$tb")" >/dev/null
check 'B can no longer read the family (404, as for a stranger)' 404
json POST "/families/$family/invites" -H "$(auth "$ta")" >/dev/null
check 'POST /families/:id/invites (new)' 200 '.invite.code'
code2=$(jq -r .invite.code /tmp/famic-smoke.body)
json POST "/invites/$code2" -H "$(auth "$tb")" >/dev/null
check 'POST /invites/:code (B re-joins)' 200 '.status == "pending"'
json PATCH "/families/$family/members/$ub" -H "$(auth "$ta")" -d '{"status":"active"}' >/dev/null
check 'PATCH member active (B back in)' 200

echo "== internal"
req POST /internal/retention >/dev/null
check 'POST /internal/retention without the secret (404)' 404
req POST /internal/retention -H "$(auth "$(secret FAMIC_CRON_SECRET)")" >/dev/null
check 'POST /internal/retention with the secret' 200

echo "== clean up"
# Deleting the family leaves the center empty, so the next run takes the owner-code path.
req DELETE "/families/$family" -H "$(auth "$ta")" >/dev/null
check 'DELETE /families/:id (owner)' 200

echo
echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
