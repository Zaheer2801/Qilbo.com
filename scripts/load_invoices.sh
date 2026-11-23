#!/bin/bash
# Sends invoice files (JSON) to Qilbo. Each one arrives in Telegram with
# "✅ Save to inventory / ❌ Discard" so you approve it before costs change.
# Usage:  bash scripts/load_invoices.sh migrate/invoices/backfill
cd "$(dirname "$0")/.." || exit 1
DIR="${1:-migrate/invoices/backfill}"
URL="${QILBO_URL:-https://discount-liquor.zshaik2801.workers.dev}/ingest/invoice?source=backfill"
read -r -s -p "Paste your INGEST_KEY (it won't show): " KEY; echo
[ -z "$KEY" ] && { echo "No key, stopping."; exit 1; }
for f in $(ls "$DIR"/*.json | sort); do
  printf '%-22s ' "$(basename "$f")"
  curl -s -X POST "$URL" -H "x-ingest-key: $KEY" -H "content-type: application/json" --data @"$f" \
    | python3 -c 'import sys,json; r=json.load(sys.stdin); print("already in Qilbo" if r.get("duplicate") else ("sent to Telegram, %d lines" % len(r.get("lines",[])) if r.get("lines") is not None else r))'
done
echo "Now open Telegram and tap ✅ Save to inventory on each one (oldest first is best)."
