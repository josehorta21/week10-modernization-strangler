#!/bin/sh
# Operate on this local project's services only. End with all services running.
set -eu
cd "$(dirname "$0")/.."
docker compose config --quiet
docker compose up --build -d --wait --wait-timeout 90
base=http://127.0.0.1:8080
export BASE_URL="$base"
node tests/probe.mjs up
node tests/probe.mjs cutover
trap 'docker compose start legacy >/dev/null' EXIT
docker compose stop legacy
docker compose ps -a
node tests/probe.mjs down
docker compose start legacy
trap - EXIT
attempt=0
until curl -fsS --max-time 3 "$base/api/users" >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 20 ]; then echo "Recovery failed" >&2; exit 1; fi
  sleep 1
done
node tests/probe.mjs up
echo "PASS • recovered without restarting the gateway"
