#!/usr/bin/env bash
# Usage: scripts/run_config.sh A|B|BEST <ids-file>
# Runs one configuration on every task id in HELDOUT.md through Harbor. Fill the TODO variables from YOUR install.
# Flags checked against `harbor run --help` on Harbor 0.28.0: -d dataset, -i task name, -a agent, -m model, -n concurrency, -o jobs dir, --ak agent kwarg.
# How the built-in pi agent loads an extension is not in --help: run `harbor agent schema pi`, then set HARBOR_EXT_ARGS (e.g. "--ak extensions=...").
set -euo pipefail
CFG=${1:?A|B|BEST}; IDS=${2:-HELDOUT.md}
: "${MODEL_A:?strongest model, e.g. anthropic/claude-opus-5-5}"   # configuration A, default effort
: "${MODEL_B:?cheapest model, e.g. anthropic/claude-haiku-5-5}"   # configuration B
: "${DATASET:?SWE-rebench dataset name as given by the programme}"
: "${CONCURRENCY:=1}"
: "${HARBOR_EXT_ARGS:=}"      # TODO from your adapter, e.g. an --agent-import-path plus the extension path
OUT=runs/$CFG; mkdir -p "$OUT" traces/$CFG
case "$CFG" in
  A)    MODEL=$MODEL_A; EXTRA="" ;;
  B)    MODEL=$MODEL_B; EXTRA="" ;;
  BEST) MODEL=$MODEL_B; EXTRA="$HARBOR_EXT_ARGS"   # plugin starts at policy.start and routes itself; ROUTED_HARNESS_PIN_A feeds the receipt
        export ROUTED_HARNESS_PIN_A=$MODEL_A ;;
  *) echo "bad config"; exit 2 ;;
esac
grep -Eo '[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+-[0-9]+' "$IDS" | sort -u | while read -r id; do
  echo "== $CFG $id =="
  # shellcheck disable=SC2086
  harbor run -d "$DATASET" -i "$id" -a pi -m "$MODEL" -n "$CONCURRENCY" -o "$OUT/jobs" $EXTRA 2>&1 | tee "$OUT/$id.log"
done
echo "Now copy each Harbor job dir (trajectory, verifier result) under $OUT and the plugin trace under traces/$CFG. Do not edit any of it."