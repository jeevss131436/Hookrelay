#!/usr/bin/env bash
# Runs the benchmark matrix behind docs/BENCHMARKS.md and keeps every raw
# output. Local Docker only (bench.sh refuses anything else).
#
#   tests/performance/suite.sh pipeline   # ingest + e2e on a FRESH database per run
#   tests/performance/suite.sh mixed      # mixed workload on the seeded database
#   tests/performance/suite.sh stats      # stats queries before/after migration 00003
#
# REPS=3 repeats each configuration; the order rotates between repetitions so
# drift (heat, other load) does not always hit the same configuration.
# Results: tests/performance/.state/results/suite-<timestamp>-<part>/
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
BENCH="$HERE/bench.sh"
PART=${1:?usage: suite.sh pipeline|mixed|stats}
REPS=${REPS:-3}
OUT="$HERE/.state/results/suite-$(date +%Y%m%d%H%M%S)-$PART"
mkdir -p "$OUT"
MIXED_DB=${MIXED_DB:-hookrelay_bench}
export BENCH_DB="$MIXED_DB"
[ "$PART" = pipeline ] && export BENCH_DB=hookrelay_bench_run

power() { # laptop power state: BatteryStatus 2 = AC, 1 = battery
  if command -v powershell.exe >/dev/null 2>&1; then
    powershell.exe -NoProfile -Command '$b=Get-CimInstance Win32_Battery; $c=Get-CimInstance Win32_Processor; "battery_status=$($b.BatteryStatus) charge=$($b.EstimatedChargeRemaining) clock=$($c.CurrentClockSpeed)/$($c.MaxClockSpeed) load=$($c.LoadPercentage)"' | tr -d '\r'
  else echo "power state not recorded on this OS"; fi
}

# run LABEL K6_SCRIPT   (parameters and HOOKRELAY_* come from the environment)
run() {
  local label=$1 script=$2 log="$OUT/$1.txt"
  {
    echo "## $label  $(date -Is)  commit $(git -C "$HERE" rev-parse --short HEAD)"
    echo "## before: $(power)"
    env | grep -E '^(HOOKRELAY_|RATE=|DURATION=|STAGES=|INGEST_RATE=|READ_RATE=|EXTRA_WORKERS=)' | sort
    if [ "$PART" = pipeline ]; then "$BENCH" up; else "$BENCH" start; fi
    sleep 3
    RUN_ID="${label//[^a-zA-Z0-9_]/_}" "$BENCH" k6 "$script"
    echo "## k6 exit: $?"
    "$BENCH" report "${label//[^a-zA-Z0-9_]/_}"
    "$BENCH" metrics worker 'hookrelay_db_pool|dispatch' || true
    "$BENCH" down
    echo "## after: $(power)"
  } >"$log" 2>&1
  echo "done $label ($(grep -c '' "$log") lines)"
}

OLD="HOOKRELAY_WORKER_POLL_INTERVAL=1s HOOKRELAY_DISPATCH_ENQUEUE_CONCURRENCY=1 HOOKRELAY_DISPATCH_INTERVAL=500ms HOOKRELAY_DB_MAX_CONNS=12"

one() { # configuration name, repetition
  local r=$2
  case "$1" in
    e2e100)     RATE=100 DURATION=60s run "e2e100_$r" e2e.js ;;
    e2e300)     RATE=300 DURATION=60s run "e2e300_$r" e2e.js ;;
    e2e300_old) env_run "$OLD" RATE=300 DURATION=60s "e2e300_old_$r" ;;
    e2e800)     RATE=800 DURATION=60s VUS=300 run "e2e800_$r" e2e.js ;;
    e2e800_w2)  RATE=800 DURATION=60s VUS=300 EXTRA_WORKERS=1 run "e2e800_w2_$r" e2e.js ;;
    ingest)     run "ingest_$r" ingest.js ;;
    mixed)      INGEST_RATE=100 READ_RATE=50 DURATION=2m run "mixed_$r" mixed.js ;;
  esac
}
env_run() { ( export $1 "$2" "$3"; run "$4" e2e.js ); }

rotate() { # repetition, configs...
  local r=$1 i n; shift; n=$#
  for ((i = 0; i < n; i++)); do local k=$(((i + r - 1) % n + 1)); one "${!k}" "$r"; done
}

case "$PART" in
  pipeline) for r in $(seq 1 "$REPS"); do rotate "$r" ingest e2e100 e2e300 e2e300_old e2e800 e2e800_w2; done ;;
  mixed) for r in $(seq 1 "$REPS"); do one mixed "$r"; done ;;
  stats)
    "$BENCH" down; "$BENCH" build
    for r in $(seq 1 "$REPS"); do
      for v in down up; do
        "$BENCH" migrate "$v"
        docker exec -i hookrelay-postgres-1 sh -c "psql -q -U \"\$POSTGRES_USER\" -d $BENCH_DB -c 'VACUUM ANALYZE delivery_attempts' -c 'VACUUM ANALYZE deliveries' -c 'VACUUM ANALYZE events' -c CHECKPOINT"
        { echo "## $v rep $r $(power)"; RUNS=9 "$BENCH" stats; echo "## after $(power)"; } >"$OUT/stats_${v}_$r.txt" 2>&1
        echo "done stats $v $r"
      done
    done ;;
esac
echo "results: $OUT"
