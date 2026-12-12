#!/usr/bin/env bash
# Usage: scripts/run_config.sh A|B|BEST [ids-file]
# Runs one configuration on every SWE-rebench task id in the ids file (default HELDOUT.md) as ONE Harbor job,
# with Pi pinned to the version below, inside Harbor's task containers (Pi never runs on the host).
# Output: runs/<CFG>/<CFG>/ (Harbor's job directory: one trial dir per task with result.json, agent logs,
# Pi session, and for BEST the plugin trace and receipt under agent/routed-harness/).
# Flags checked against `harbor run --help`, Harbor 0.28.0.
set -euo pipefail
cd "$(dirname "$0")/.."
CFG=${1:?usage: scripts/run_config.sh A|B|BEST [ids-file]}; IDS=${2:-HELDOUT.md}
: "${DATASET:?set DATASET to the SWE-rebench dataset name@version given by the programme}"
: "${MODEL_A:=anthropic/claude-opus-5-5}"         # strongest model in the pool, default effort
: "${MODEL_B:=google/gemini-2.5-flash-lite}"      # cheapest model in the pool (see core/pricing.ts)
: "${PI_VERSION:=1.10.0}"
: "${CONCURRENCY:=2}"

TASKS=(); while IFS= read -r t; do TASKS+=("$t"); done < <(grep -Eo '[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+-[0-9]+' "$IDS" | sort -u)
[ "${#TASKS[@]}" -gt 0 ] || { echo "no task ids found in $IDS" >&2; exit 2; }
INCLUDE=(); for t in "${TASKS[@]}"; do INCLUDE+=(-i "$t"); done

case "$CFG" in
  A)    AGENT=(-a pi -m "$MODEL_A") ;;
  B)    AGENT=(-a pi -m "$MODEL_B") ;;
  # Best starts on whatever -m says, then the plugin moves to policy.start at session_start and routes itself.
  BEST) AGENT=(-a harbor_agent.routed_pi:RoutedPi -m anthropic/claude-sonnet-5-5
               --ae ROUTED_HARNESS_TRACE_DIR=/logs/agent/routed-harness --ae "ROUTED_HARNESS_PIN_A=$MODEL_A") ;;
  *) echo "bad config: $CFG (A|B|BEST)" >&2; exit 2 ;;
esac

mkdir -p "runs/$CFG"
echo "== $CFG: ${#TASKS[@]} tasks from $IDS, Pi $PI_VERSION, dataset $DATASET"
PYTHONPATH=. harbor run -d "$DATASET" "${INCLUDE[@]}" "${AGENT[@]}" --ak "version=$PI_VERSION" \
  -n "$CONCURRENCY" -o "runs/$CFG" --job-name "$CFG" -y 2>&1 | tee "runs/$CFG/harbor-run.log"
echo "Done. Next: node --import tsx scripts/summarise.ts  (writes traces/ and results/summary.md from runs/)"
