#!/usr/bin/env bash
# Kirim ke Muse bell watcher (BRINGAS METADATA).
#
# Polls the Cloudflare bell's public /latest endpoint. Wakes an agent only
# when a NEW jobId appears; dedupes on jobId via hook state. No secrets:
# /latest is public and the bell key never enters this script.
#
# SETUP: ganti BELL_URL di bawah dengan URL Worker KAMU SENDIRI
# (contoh: https://nama-worker-kamu.<subdomain>.workers.dev).
# Kalau URL ini masih URL bel orang lain, hook kamu malah ngecek bel dia
# dan Muse kamu kebangun buat job dia.
set -euo pipefail
source "$HATCH_HOOK_RUNTIME"

BELL_URL="https://NAMA-WORKER-KAMU.<subdomain>.workers.dev"

body="$(curl --fail --silent --show-error --max-time 10 "$BELL_URL/latest" 2>/dev/null)" || {
  log "bell fetch failed" '{"endpoint":"/latest"}'
  silent "bell unreachable"
}

job_id="$(printf '%s' "$body" | jq -r '.jobId // empty' 2>/dev/null || true)"

if [[ -z "$job_id" ]]; then
  silent "bell empty"
fi

last="$(hook_state_get | jq -r '.lastJobId // empty')"

if [[ "$job_id" == "$last" ]]; then
  silent "no new job"
fi

hook_state_set "$(jq -cn --arg jobId "$job_id" '{lastJobId: $jobId}')"
wake "new kirim-ke-muse job" "$(jq -cn --arg jobId "$job_id" --arg bellUrl "$BELL_URL" '{jobId: $jobId, bellUrl: $bellUrl}')"
