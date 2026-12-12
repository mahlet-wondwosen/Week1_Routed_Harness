#!/usr/bin/env bash
# Records whether a model change requested by an extension takes effect at the NEXT LLM call.
# Run this yourself against your pinned Pi version, save the output to runs/probe/, and quote it in DESIGN.md.
# Two variants: A uses pi.setModel() only. B rewrites payload.model in before_provider_request (same provider).
set -euo pipefail
: "${PI_BIN:=pi}"; : "${MODEL_FROM:?set MODEL_FROM, e.g. anthropic/claude-haiku-5-5}"; : "${MODEL_TO:?set MODEL_TO, same provider, e.g. anthropic/claude-sonnet-5-5}"
OUT=${OUT:-runs/probe}; mkdir -p "$OUT"
for VARIANT in setmodel payload; do
  PROBE_VARIANT=$VARIANT PROBE_TO="$MODEL_TO" PROBE_LOG="$OUT/$VARIANT.jsonl" \
  "$PI_BIN" --no-session --no-extensions -e "$(dirname "$0")/probe_extension.ts" --model "$MODEL_FROM" -p \
    "Run these three shell commands one at a time, as separate tool calls: 'echo one', 'echo two', 'echo three'. Then say done."
  echo "== $VARIANT =="; cat "$OUT/$VARIANT.jsonl"
done
echo "Read each line: 'requested' vs 'sent' vs 'reportedByProvider' per call. A change took effect at the next call only if call N+1 shows the new model."
