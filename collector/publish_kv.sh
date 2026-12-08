#!/bin/bash
# Push the latest stats.json to the Worker's KV namespace (key "stats").
# Needs: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, LT_KV_ID (namespace id). Prints only the status.
set -euo pipefail
F="${LT_OUT:-$(dirname "$0")/../public/data/stats.json}"
python3 -c "import json,sys; d=json.load(open(sys.argv[1])); assert d['launchpads'] is not None" "$F"
put() {
  curl -s -o /dev/null -w "%{http_code}" -X PUT \
    "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/storage/kv/namespaces/${LT_KV_ID}/values/$1" \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" -H "content-type: application/json" --data-binary "@$2"
}
code=$(put stats "$F")
echo "kv put stats http=${code}"
C="$(dirname "$F")/cohort.json"
if [ -f "$C" ]; then c2=$(put cohort "$C"); echo "kv put cohort http=${c2}"; fi
putimg() {
  curl -s -o /dev/null -w "%{http_code}" -X PUT \
    "https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/storage/kv/namespaces/${LT_KV_ID}/values/$1" \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" -H "content-type: application/octet-stream" --data-binary "@$2"
}
P="$(dirname "$F")/.."
[ -f "$P/og.png" ] && echo "kv put og:home http=$(putimg og:home "$P/og.png")"
for f in "$P"/og/*.png; do [ -f "$f" ] && echo "kv put og:$(basename "$f" .png) http=$(putimg "og:$(basename "$f" .png)" "$f")"; done
[ "$code" = "200" ]
