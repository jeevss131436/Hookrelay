# Performance tests

k6 scenarios and SQL reports for HookRelay. Results and their interpretation are in
[`docs/BENCHMARKS.md`](../../docs/BENCHMARKS.md).

**Local only.** `bench.sh` builds its database URL from the docker-compose credentials in `.env` and
always targets `127.0.0.1`. It starts the processes with a clean environment (`env -i`), so a Neon
`DATABASE_URL` in `.env` is never used. It uses its own database (`hookrelay_bench`), its own Redis DB
index (1) and its own ports (API 18080, mock receiver 19000, metrics 19100/19101).

Requirements: Docker with the compose services up (`make dev-up`), Go, and Git Bash on Windows.
k6 runs from the `grafana/k6` image.

## Files

| File | Purpose |
|---|---|
| `bench.sh` | Manage the isolated stack and run single scenarios (`bench.sh` alone lists the commands) |
| `suite.sh` | The repeated matrix behind `docs/BENCHMARKS.md`; records the power state before and after each run |
| `k6/ingest.js` | `POST /v1/events`: ramping arrival rate with new, replayed and invalid requests |
| `k6/e2e.js` | Ingest to delivered, at a constant arrival rate; waits for the pipeline to drain |
| `k6/mixed.js` | Ingest plus dashboard-style reads |
| `sql/seed.sql` | Synthetic history (~N deliveries in 5 projects, over 30 days) |
| `sql/pipeline-report.sql` | Per-run dispatch, queue, HTTP and end-to-end latency, all on the database clock |
| `sql/explain.sql`, `sql/stats-bench.sql` | Query plans; stats timings as prepared statements (as pgx runs them) |

## Commands

```bash
tests/performance/bench.sh up             # fresh bench DB + api, worker, mock receiver
tests/performance/bench.sh seed 1000000   # about 2 minutes
REPS=3 tests/performance/suite.sh stats      # before/after migration 00003
REPS=3 tests/performance/suite.sh mixed      # on the seeded database
REPS=3 tests/performance/suite.sh pipeline   # ingest + e2e, fresh database per run
tests/performance/bench.sh down --drop    # stop everything and drop the bench DB
```

One-off runs: `RATE=300 DURATION=60s RUN_ID=x bench.sh k6 e2e.js && bench.sh report x`.
Any `HOOKRELAY_WORKER_*`, `HOOKRELAY_DISPATCH_*`, `HOOKRELAY_REAPER_*` or `HOOKRELAY_DB_*` variable is passed
to the processes; `EXTRA_WORKERS=1` starts a second worker.

## Getting comparable numbers

- On a laptop, use AC power. Check the `battery_status=2` lines in each result file; on battery this machine ran at about 64% clock.
- Reseed before measuring short stats windows. The seed ends when it is created, so a two-day-old seed has empty 1h and 24h windows.
- Compare against a fresh database, and repeat in rotating order (`suite.sh` does both).
- If k6 reports `dropped_iterations`, the load was lower than requested; do not compare that run's latency with a run that kept up.
- For stats queries, time prepared statements. `EXPLAIN ANALYZE` adds per-row overhead.
