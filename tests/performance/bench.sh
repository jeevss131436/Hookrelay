#!/usr/bin/env bash
# HookRelay benchmark harness (docs/BENCHMARKS.md, tests/performance/README.md).
#
# Runs an ISOLATED stack against the LOCAL Docker Postgres and Redis from
# docker-compose.yml: its own database (hookrelay_bench), its own Redis DB
# index, its own ports. It refuses to talk to anything but localhost, so it
# can never touch Neon (production or test branches).
#
#   tests/performance/bench.sh up            # fresh DB, migrate, project, endpoints, start api+worker+mockreceiver
#   tests/performance/bench.sh start         # (re)start the processes on the existing bench DB (keeps seeds)
#   tests/performance/bench.sh seed 1000000  # synthetic history (~N deliveries) for query benchmarks
#   tests/performance/bench.sh k6 ingest.js  # run a k6 scenario (k6 runs in Docker)
#   tests/performance/bench.sh report RUN_ID # pipeline timings from Postgres for one k6 run
#   tests/performance/bench.sh explain       # EXPLAIN ANALYZE of the hot queries
#   tests/performance/bench.sh pool          # Postgres connections by application/state
#   tests/performance/bench.sh stats         # GET /v1/stats query timings (RUNS=7)
#   tests/performance/bench.sh migrate       # apply new migrations to the bench DB
#   tests/performance/bench.sh metrics worker|api [regex]  # Prometheus metrics of a process
#   tests/performance/bench.sh restart worker|api   # pick up new HOOKRELAY_* env
#   tests/performance/bench.sh down [--drop] # stop processes (and drop the bench DB)
#
# Tunables (environment): ENDPOINTS (receiver URL suffixes, comma-separated),
# any HOOKRELAY_* variable (passed to api and worker), DATABASE_MAX_CONNS (appended
# to the DB URL as pool_max_conns), API_PORT, MOCK_PORT, REDIS_DB, BENCH_DB.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
STATE="$HERE/.state"
mkdir -p "$STATE/bin" "$STATE/results" "$STATE/logs"

BENCH_DB=${BENCH_DB:-hookrelay_bench}
API_PORT=${API_PORT:-18080}
MOCK_PORT=${MOCK_PORT:-19000}
WORKER_METRICS=${WORKER_METRICS:-127.0.0.1:19100}
API_METRICS=${API_METRICS:-127.0.0.1:19101}
REDIS_DB=${REDIS_DB:-1}
PG_CONTAINER=${PG_CONTAINER:-hookrelay-postgres-1}
ENDPOINTS=${ENDPOINTS:-"ok?latency_ms=20"}
KEY_FILE="$STATE/api_key-$BENCH_DB" # one project key per bench database

die() { echo "bench: $*" >&2; exit 1; }
# Git Bash on Windows: don't rewrite container paths, and give Docker host
# paths in Windows form. No-ops elsewhere.
hostpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else echo "$1"; fi; }

# Local credentials from the repo .env (only the docker-compose ones).
envval() { grep -E "^$1=" "$ROOT/.env" | head -1 | cut -d= -f2- | sed 's/^"\(.*\)"$/\1/'; }
[ -f "$ROOT/.env" ] || die "no .env (run: make env)"
PG_USER=$(envval POSTGRES_USER); PG_PASS=$(envval POSTGRES_PASSWORD); PG_PORT=$(envval POSTGRES_PORT); PG_PORT=${PG_PORT:-5432}
REDIS_PASS=$(envval REDIS_PASSWORD); REDIS_PORT=$(envval REDIS_PORT); REDIS_PORT=${REDIS_PORT:-6379}
ENC_KEY=$(envval HOOKRELAY_ENCRYPTION_KEY)

DB_URL="postgres://$PG_USER:$PG_PASS@127.0.0.1:$PG_PORT/$BENCH_DB?sslmode=disable"
[ -n "${DATABASE_MAX_CONNS:-}" ] && DB_URL="$DB_URL&pool_max_conns=$DATABASE_MAX_CONNS"
REDIS_URL="redis://:$REDIS_PASS@127.0.0.1:$REDIS_PORT/$REDIS_DB"
case "$DB_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) die "refusing non-local database URL" ;; esac

psql_bench() { docker exec -i "$PG_CONTAINER" psql -q -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$BENCH_DB" "$@"; }
psql_admin() { docker exec -i "$PG_CONTAINER" psql -q -v ON_ERROR_STOP=1 -U "$PG_USER" -d postgres "$@"; }

# Environment for the hookrelay processes: only bench values, nothing from the
# developer's .env (which may point at Neon).
run_env() {
  env -i PATH="$PATH" SYSTEMROOT="${SYSTEMROOT:-}" TEMP="${TEMP:-/tmp}" TMP="${TMP:-/tmp}" HOME="${HOME:-}" \
    DATABASE_URL="$DB_URL" DATABASE_URL_UNPOOLED="$DB_URL" REDIS_URL="$REDIS_URL" \
    HOOKRELAY_ENV=development HOOKRELAY_ENCRYPTION_KEY="$ENC_KEY" HOOKRELAY_ALLOW_PRIVATE_TARGETS=true \
    HOOKRELAY_LOG_LEVEL="${HOOKRELAY_LOG_LEVEL:-warn}" HOOKRELAY_HTTP_ADDR="127.0.0.1:$API_PORT" \
    $(env | grep -E '^HOOKRELAY_(WORKER_|DISPATCH_|REAPER_|DB_|DELIVERY_|TASK_TIMEOUT|SHUTDOWN_TIMEOUT)' || true) \
    "$@"
}

start() { # name, command...
  local name=$1; shift
  run_env "$@" >>"$STATE/logs/$name.log" 2>&1 &
  echo $! >"$STATE/$name.pid"
}

port_of() { # process name -> the port it listens on
  case "$1" in
    worker) echo "${WORKER_METRICS##*:}" ;;
    worker[0-9]*) echo $((19100 + 10 + ${1#worker})) ;; # extra workers: 19111, 19112, ...
    api) echo "$API_PORT" ;;
    mockreceiver) echo "$MOCK_PORT" ;;
  esac
}

stop() {
  local name=$1 port winpid
  port=$(port_of "$name")
  if command -v taskkill >/dev/null 2>&1; then
    # Git Bash: $! is an MSYS wrapper whose native child is not reliably in
    # its Windows process tree. Kill whatever listens on the process's port.
    winpid=$(netstat -ano | awk -v p=":$port" '$2 ~ p"$" && $4 == "LISTENING" {print $5; exit}')
    [ -n "$winpid" ] && taskkill //F //T //PID "$winpid" >/dev/null 2>&1
  elif [ -f "$STATE/$name.pid" ]; then
    kill "$(cat "$STATE/$name.pid")" 2>/dev/null || true
  fi
  rm -f "$STATE/$name.pid"
  for _ in $(seq 1 50); do
    curl -s -o /dev/null -m 1 "http://127.0.0.1:$port/" 2>/dev/null || return 0
    sleep 0.2
  done
  die "could not stop $name (port $port still answering)"
}

# Fails if anything still listens on a bench port (e.g. a process from an
# earlier run that was not stopped), so a run never measures a stale binary.
assert_port_free() { # host:port
  if curl -s -o /dev/null -m 1 "http://$1/" 2>/dev/null; then die "something is still listening on $1"; fi
}

wait_http() { # url
  for _ in $(seq 1 100); do curl -fsS -o /dev/null "$1" 2>/dev/null && return 0; sleep 0.2; done
  die "timed out waiting for $1"
}

key() { cat "$KEY_FILE"; }

cmd_build() {
  (cd "$ROOT/backend" && go build -o "$STATE/bin/hookrelay" ./cmd/hookrelay && go build -o "$STATE/bin/mockreceiver" ./cmd/mockreceiver)
}

cmd_up() {
  cmd_down >/dev/null 2>&1 || true
  cmd_build
  psql_admin -c "DROP DATABASE IF EXISTS $BENCH_DB WITH (FORCE)" -c "CREATE DATABASE $BENCH_DB"
  run_env "$STATE/bin/hookrelay" migrate up >/dev/null
  run_env "$STATE/bin/hookrelay" admin create-project --name "bench" 2>/dev/null | grep -oE 'hr_[A-Za-z0-9_-]{43}' | head -1 >"$KEY_FILE"
  [ -s "$KEY_FILE" ] || die "could not create the bench project"
  # Each Redis DB index gets its own Asynq queues: flush the bench one only.
  docker exec hookrelay-redis-1 redis-cli -a "$REDIS_PASS" --no-auth-warning -n "$REDIS_DB" FLUSHDB >/dev/null

  cmd_start

  IFS=',' read -ra eps <<<"$ENDPOINTS"
  for suffix in "${eps[@]}"; do
    curl -fsS -X POST "http://127.0.0.1:$API_PORT/v1/endpoints" -H "Authorization: Bearer $(key)" \
      -H "Content-Type: application/json" -d "{\"url\":\"http://127.0.0.1:$MOCK_PORT/$suffix\"}" >/dev/null
  done
  echo "bench stack up: api 127.0.0.1:$API_PORT, mockreceiver 127.0.0.1:$MOCK_PORT, db $BENCH_DB, redis db $REDIS_DB, endpoints: $ENDPOINTS"
}

# EXTRA_WORKERS=N starts N more worker processes (horizontal scaling; their
# metrics are on 127.0.0.1:19111, 19112, ...).
start_worker() {
  assert_port_free "$WORKER_METRICS"
  start worker env HOOKRELAY_METRICS_ADDR="$WORKER_METRICS" "$STATE/bin/hookrelay" worker
  wait_http "http://$WORKER_METRICS/metrics"
  local i addr
  for i in $(seq 1 "${EXTRA_WORKERS:-0}"); do
    addr="127.0.0.1:$(port_of "worker$i")"
    assert_port_free "$addr"
    start "worker$i" env HOOKRELAY_METRICS_ADDR="$addr" "$STATE/bin/hookrelay" worker
    wait_http "http://$addr/metrics"
  done
}

stop_workers() {
  stop worker
  local i
  for i in $(seq 1 8); do stop "worker$i"; done
}

start_api() {
  assert_port_free "127.0.0.1:$API_PORT"
  start api env HOOKRELAY_METRICS_ADDR="$API_METRICS" "$STATE/bin/hookrelay" api
  wait_http "http://127.0.0.1:$API_PORT/healthz"
}

# (Re)start the processes against the existing bench database (keeps seeds).
cmd_start() {
  stop_workers; stop api; stop mockreceiver
  assert_port_free "127.0.0.1:$MOCK_PORT"
  start mockreceiver "$STATE/bin/mockreceiver" -addr "127.0.0.1:$MOCK_PORT" -load
  start_api
  start_worker
}

cmd_restart() {
  case "${1:-}" in
    worker) stop_workers; start_worker ;;
    api) stop api; start_api ;;
    *) die "usage: restart worker|api" ;;
  esac
  echo "restarted $1 ($(env | grep -E '^HOOKRELAY_' | tr '
' ' '))"
}

cmd_down() {
  stop_workers; stop api; stop mockreceiver
  if [ "${1:-}" = "--drop" ]; then psql_admin -c "DROP DATABASE IF EXISTS $BENCH_DB WITH (FORCE)"; fi
  echo "bench stack down"
}

cmd_seed() {
  local n=${1:-1000000}
  local project
  project=$(psql_bench -tA -c "SELECT project_id FROM api_keys ORDER BY created_at LIMIT 1")
  [ -n "$project" ] || die "run 'up' first"
  echo "seeding ~$n deliveries (60% in the bench project, 40% in 4 other projects)..."
  local t0=$SECONDS
  psql_bench -v n="$n" -v bench_project="$project" <"$HERE/sql/seed.sql"
  echo "seeded in $((SECONDS - t0))s"
  psql_bench -c "SELECT (SELECT count(*) FROM events) AS events, (SELECT count(*) FROM deliveries) AS deliveries, (SELECT count(*) FROM delivery_attempts) AS attempts, pg_size_pretty(pg_database_size(current_database())) AS db_size"
}

cmd_k6() {
  local script=${1:?usage: k6 SCRIPT [k6 args...]}; shift
  local run_id=${RUN_ID:-$(date +%Y%m%d%H%M%S)}
  local name; name=$(basename "$script" .js)
  local out="$STATE/results/$name-$run_id.json"
  echo "k6 $script RUN_ID=$run_id -> $out"
  MSYS_NO_PATHCONV=1 docker run --rm -i \
    -v "$(hostpath "$HERE/k6"):/scripts:ro" -v "$(hostpath "$STATE/results"):/results" \
    -e BASE_URL="http://host.docker.internal:$API_PORT" \
    -e MOCK_URL="http://host.docker.internal:$MOCK_PORT" \
    -e API_KEY="$(key)" -e RUN_ID="$run_id" \
    $(env | grep -E '^(RATE|VUS|DURATION|STAGES|MODE|READ_RATE|INGEST_RATE|DRAIN_TIMEOUT|PAYLOAD_BYTES|REPLAY_RATIO|INVALID_RATIO)=' | sed 's/^/-e /' || true) \
    grafana/k6:latest run --summary-trend-stats "avg,min,med,p(90),p(95),p(99),max" \
    --summary-export "/results/$name-$run_id.json" "$@" "/scripts/$script"
}

cmd_report() {
  local run_id=${1:?usage: report RUN_ID}
  psql_bench -v run_id="$run_id" <"$HERE/sql/pipeline-report.sql"
}

cmd_explain() {
  local project out
  project=$(psql_bench -tA -c "SELECT project_id FROM api_keys ORDER BY created_at LIMIT 1")
  out="$STATE/results/explain-$(date +%Y%m%d%H%M%S).txt"
  psql_bench -v bench_project="$project" <"$HERE/sql/explain.sql" >"$out"
  # One line per query: execution time, and any sequential scan in its plan.
  awk '/^### /{if(n)print line; n=$0; sub(/^### /,"",n); line=sprintf("%-48s",n); seq=""}
       /Seq Scan on/{t=$0; sub(/.*Seq Scan on /,"",t); sub(/ .*/,"",t); line=line " seq-scan:" t}
       /Execution Time:/{line=line sprintf("  %10s ms", $3)}
       END{if(n)print line}' "$out"
  echo "full plans: $out"
}

cmd_stats() { # GET /v1/stats query timings: warm medians per window (RUNS=7)
  local project out runs=${RUNS:-7} script
  project=$(psql_bench -tA -c "SELECT project_id FROM api_keys ORDER BY created_at LIMIT 1")
  out="$STATE/results/stats-$(date +%Y%m%d%H%M%S).txt"
  script=$(
    cat "$HERE/sql/stats-bench.sql"
    echo '\o /dev/null'
    for q in stats_events stats_deliveries stats_deliveries_perstatus stats_attempts:4MB stats_attempts:32MB; do
      name=${q%%:*}; wm=${q#*:}; [ "$wm" = "$q" ] && wm=4MB
      echo "SET work_mem = '$wm';"
      for w in '1 hour' '24 hours' '7 days' '30 days' '90 days'; do
        args="('$project', now() - interval '$w', now())"
        echo "EXECUTE $name$args;"            # warm-up (not timed)
        echo "\echo '### $name|$w|$wm'"
        echo '\timing on'
        for _ in $(seq 1 "$runs"); do echo "EXECUTE $name$args;"; done
        echo '\timing off'
      done
      echo "DEALLOCATE $name;"
      grep -A40 "^PREPARE $name(" "$HERE/sql/stats-bench.sql" | sed '/^$/q'  # re-prepare: fresh plan cache per work_mem
    done
    echo '\o'
    echo "SELECT indexname, pg_size_pretty(pg_relation_size(indexname::regclass)) AS size FROM pg_indexes"
    echo "WHERE tablename = 'delivery_attempts' AND indexname LIKE 'delivery_attempts_project_finished%';"
  )
  {
    psql_bench -q <<<"$script" | awk -v runs="$runs" '
      /^### /{ key=substr($0,5); n=0; next }
      /^Time: /{ if (key != "") { v[key, ++n]=$2; cnt[key]=n; if (!(key in seen)) { order[++k]=key; seen[key]=1 } } next }
      { print }
      END {
        printf "\n%-24s %-9s %-6s %10s %10s %14s\n", "query", "window", "wm", "median_ms", "min_ms", "median_6+_ms"
        for (i=1; i<=k; i++) { key=order[i]; m=cnt[key]
          delete a; delete b; nb=0
          for (j=1; j<=m; j++) { a[j]=v[key,j]+0; if (j>5) b[++nb]=v[key,j]+0 }
          asort(a); if (nb) asort(b)
          split(key, f, "|")
          printf "%-24s %-9s %-6s %10.1f %10.1f %14s\n", f[1], f[2], f[3], a[int((m+1)/2)], a[1], nb ? sprintf("%.1f", b[int((nb+1)/2)]) : "-"
        }
      }'
  } | tee "$out"
}

cmd_migrate() { # [up|down]: e.g. after `git pull`, or down for a before/after comparison
  run_env "$STATE/bin/hookrelay" migrate "${1:-up}" >/dev/null
  run_env "$STATE/bin/hookrelay" migrate version
}

cmd_metrics() { # worker|api [regex]
  local addr=$WORKER_METRICS
  [ "${1:-worker}" = api ] && addr=$API_METRICS
  curl -fsS "http://$addr/metrics" | grep -v '^#' | grep -E "${2:-.}" || true
}

cmd_pool() {
  psql_bench -c "SELECT application_name, state, count(*) FROM pg_stat_activity WHERE datname = current_database() GROUP BY 1, 2 ORDER BY 1, 2"
}

case "${1:-}" in
  up | start | build | down | seed | k6 | report | explain | stats | migrate | pool | restart | metrics) c=$1; shift; "cmd_$c" "$@" ;;
  *) sed -n '2,22p' "$0"; exit 2 ;;
esac
