# Benchmarks (Phase 7)

How fast HookRelay is on one laptop, what the Phase 7 changes bought, and what these numbers do not show.
They are **local development measurements, not a production capacity claim**: the load generator, API, worker,
receiver, PostgreSQL and Redis shared one machine, over loopback, with no TLS on deliveries.

## Summary (AC power, 2026-11-30)

| Question | Result |
|---|---|
| End-to-end latency at 300 events/s (p50 / p95 / p99) | **221 / 321 / 357 ms**, against 962 / 1668 / 1885 ms with the old settings |
| Ingest, ramping 100 to 600/s (new events) | p50 6.4 to 6.9 ms, p95 15.5 to 21.5 ms, p99 53 to 169 ms |
| One worker's delivery throughput when overloaded (800/s offered) | 694 to 706/s average; a backlog builds and latency reaches about 10 s |
| `GET /v1/stats` attempts query, 30 days, 1.46M attempts | **122 ms**, against 557 ms before |
| Lost or duplicated deliveries in the pipeline runs | 0 |

The MVP target in `PRODUCT_SPEC.md` (200 events/s ingest, 500 deliveries/s on one worker) is met on this machine.

## Environment

| | |
|---|---|
| Machine | Laptop, Snapdragon X Elite X1E80100 (12 cores), 31.6 GB RAM, Windows 11 Home 10.0.26200 arm64, Balanced power plan |
| Power | AC. Before and after every run: `battery_status=2`, clock 3417/3417 MHz. Other programs (browser, editor, agent) were open, so background load was not zero |
| Go / PostgreSQL / Redis / k6 | 1.27.4 windows/arm64 / 18.7 / 7.4.12 / 2.4.0 |
| Where things ran | API, worker and receiver native; PostgreSQL, Redis and k6 in Docker 29.9.3 (VM: 12 CPUs, about 16.5 GB) |
| PostgreSQL | `max_connections=100`, `shared_buffers` about 160 MB, `work_mem=4MB`, `synchronous_commit=on`, `max_wal_size=1GB`, `random_page_cost=4` |
| HookRelay defaults | worker concurrency 50, poll 100 ms, dispatch interval 200 ms, batch 500, enqueue concurrency 8; pools: API 12, worker 14 |
| Workload | 1 endpoint, receiver latency 20 ms, payload about 200 bytes, so 1 event = 1 delivery |
| Stats and mixed dataset | 250k events, 1M deliveries, 1.46M attempts over 30 days in 5 projects (600k deliveries in the measured one) |
| Pipeline dataset | A fresh empty database per run |

## Reproduce

```bash
make dev-up
tests/performance/bench.sh up && tests/performance/bench.sh seed 1000000
REPS=3 tests/performance/suite.sh stats
REPS=3 tests/performance/suite.sh mixed
REPS=3 tests/performance/suite.sh pipeline
tests/performance/bench.sh explain
```

Every configuration ran 3 times; the pipeline configurations rotated their order. Raw output stays in
`tests/performance/.state/results/` (git-ignored). See `tests/performance/README.md`. Pipeline latency comes from
PostgreSQL timestamps only, so clock skew cannot distort it.

## Newly measured, AC power

### Ingest (`ingest.js`: 100, 300, then 600/s, 3 minutes, 5% replays, 3% invalid)

| Run | Requests/s (avg) | New events p50 / p95 / p99 (ms) | 202 accepted = committed = delivered | Unexpected failures | Dropped by k6 |
|---|---|---|---|---|---|
| 1 | 320.5 | 6.4 / 15.9 / 52.6 | 53,329 | 0 | 0 |
| 2 | 320.4 | 6.4 / 15.5 / 168.8 | 53,357 | 0 | 12 |
| 3 | 320.6 | 6.9 / 21.5 / 112.9 | 53,330 | 0 | 9 |

k6's `http_req_failed` shows about 2.9%: those are the deliberate invalid requests, all answered 422. All other
checks passed. The p99 varies a lot between runs. Latency is over the whole ramp, not per stage.

### End to end (`e2e.js`, 60 s)

Latency is ingest commit to success recorded, p50 / p95 / p99 in ms.

| Offered | Run 1 | Run 2 | Run 3 | Deliveries per run |
|---|---|---|---|---|
| 100/s | 199 / 310 / 343 | 197 / 307 / 343 | 196 / 305 / 337 | about 6,000 |
| 300/s, **new defaults** | 221 / 320 / 355 | 219 / 321 / 357 | 226 / 325 / 359 | 18,001 |
| 300/s, **old settings** | 962 / 1641 / 1828 | 960 / 1668 / 1885 | 1015 / 1724 / 1921 | about 18,000 |
| 800/s, 1 worker | 5614 / 10485 / 10568 | 1177 / 10913 / 11305 | 3730 / 9933 / 10082 | 47,898 to 48,001 |
| 800/s, 2 workers | 357 / 560 / 671 | 340 / 507 / 581 | 345 / 548 / 693 | 44,072 to 46,133 |

Delivery throughput (successes per second, averaged over the run): about 98 at 100/s, 295 at 300/s,
694 to 706 at 800/s with one worker, 700 to 744 with two.

Every run: 0 ingest errors, every delivery succeeded on attempt 1, 0 duplicates at the receiver, queue drained.

- **Old settings** means poll 1 s, dispatch interval 500 ms, enqueue concurrency 1 and pool 12, set through
  configuration on the same binary. It tests the settings, not the older code. They were changed together, so
  this does not say how much each contributed.
- **Part of the remaining latency is polling.** At 100/s and 300/s the dispatch delay p50 is about 105 ms, half
  the 200 ms interval.
- **800/s overloads one worker.** It completed 694 to 706 deliveries/s including the drain, so the backlog grows and
  latency is mostly queueing: those figures depend on run length. Asynq's serial dequeue loop is a plausible
  limit, but it was not isolated.
- **Two workers kept up, but not with 800/s.** k6 dropped 4 to 8% of iterations (1,867 to 3,929) and ingest latency
  rose to p50 308 to 834 ms. So a second worker removed the backlog here, but the two 800/s rows are not at equal
  load, and this machine cannot show the two-worker ceiling.
- **The duplicate rate was 0 because nothing failed.** Duplicates remain possible by design (at-least-once); the
  fault-injection tests cover them.

### Mixed (`mixed.js`: 100/s ingest + 50/s dashboard reads, 2 min, 1M-delivery dataset)

| Operation (p50 / p95 / p99, ms) | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| ingest | 4.9 / 8.2 / 12.4 | 4.7 / 8.1 / 12.6 | 4.7 / 8.1 / 11.8 |
| events list | 2.4 / 4.0 / 6.6 | 2.4 / 4.4 / 8.0 | 2.4 / 4.0 / 6.3 |
| deliveries list | 3.7 / 5.9 / 9.9 | 3.6 / 5.8 / 9.4 | 3.6 / 5.7 / 8.8 |
| deliveries by endpoint | 4.8 / 7.5 / 10.8 | 7.1 / 11.0 / 14.4 | 9.2 / 13.0 / 17.7 |
| deliveries, status=dead | 6.0 / 8.8 / 11.2 | 9.4 / 13.7 / 18.5 | 13.5 / 20.3 / 23.2 |
| delivery detail | 2.3 / 4.2 / 6.8 | 2.2 / 3.6 / 6.2 | 2.2 / 3.9 / 6.6 |
| stats 24h | 17.0 / 24.7 / 35.0 | 25.9 / 34.4 / 42.9 | 35.1 / 48.4 / 60.3 |
| stats 30d | 223 / 264 / 333 | 239 / 266 / 323 | 252 / 286 / 300 |

150 requests/s, 0 failures. End-to-end latency was 196 to 199 / 306 to 309 / 341 to 348 ms, like the 100/s e2e runs.
These three runs share one database and each adds 12,000 recent rows, so they are **not** independent repeats:

- `stats 24h` is probably slower each time because its window holds more rows.
- `status=dead` got slower because the planner walks the project's listing index past newer non-matching rows
  (36,577 filtered out in `EXPLAIN` afterwards) instead of using `(project_id, status, created_at)`. The
  by-endpoint list shows the same growth; its plan was not examined. See limitations.

### Stats query (migration 00003 + 32 MB `work_mem` for the stats transaction)

`GetAttemptStats` timed as a prepared statement, warm, 9 executions per run; before and after alternated 3 times
on the same data (`VACUUM ANALYZE` before each). Median of the three run medians, in ms:

| Window | Before (old index, 4 MB) | Old index, 32 MB | New index, 4 MB | **After (new index, 32 MB)** | Speedup |
|---|---|---|---|---|---|
| 1h | 0.8 | 0.6 | 0.5 | 0.6 | within noise |
| 24h | 15.4 | 14.0 | 4.3 | **4.6** | 3.3x |
| 7d | 106.7 | 105.1 | 29.3 | **29.1** | 3.7x |
| 30d | 556.9 | 465.9 | 209.6 | **121.6** | 4.6x |
| 90d | 548.8 | 486.6 | 207.0 | **129.6** | 4.2x |

- The index is what matters for short windows; `work_mem` matters for the large sorts. The data covers 30 days, so 90d
  reads the same rows as 30d.
- Cost: index size 56 to 82 MB (freshly rebuilt). `work_mem` is per sort, so concurrent 30d requests can use
  several times 32 MB. Write amplification was not measured.
- The deliveries (about 40 ms for 30d) and events (about 6 ms) queries are unchanged. A per-status rewrite of the
  deliveries query was measured and rejected: slower at 30d in every run.
- Results are identical to the original definitions (`internal/history/stats_integration_test.go`).
- The comment in migration `00003` quotes 41.8 to 14.2 ms and 1115 to 709 ms. Those came from an earlier ad-hoc harness;
  **this table supersedes them**. The migration is merged, so its file is left unchanged.

## Connection pools

API 12 and worker 2 + max(4, concurrency/4) = 14 stay well below `max_connections`. No size was shown to be optimal:
an earlier API 12 vs 20 comparison was confounded, so **12 is a neutral default**. Over a whole run the worker spent
7 to 11 s acquiring connections at 300/s (18,001 deliveries, two transactions each: about 0.2 to 0.3 ms per
acquisition) and 277 to 472 s at 800/s (about 3 to 5 ms), so waiting grows under overload.

## Previously measured (battery or unrecorded power; not comparable)

| What | Earlier figure | Status |
|---|---|---|
| 300/s baseline, before tuning (2026-11-28) | 927 / 1617 / 1824 ms | Close to the AC old-settings runs |
| 300/s "old config" (2026-11-28) | 1035 / 2435 ms, p99 68.9 s | **Invalid**: backlog from earlier load. PR #8's description quotes it |
| 300/s stepwise: poll 100 ms; + enqueue 8 and pool; + dispatch 200 ms | 502/724/783; 425/613/657; 231/331/368 ms | Single runs, on battery at least at the end; the final step is close to AC |
| Stats 30d attempts (power unrecorded) | 524 to 119 ms | Close to AC (557 to 122) |
| 800/s, one and two workers (2026-11-28) | various | Superseded; the two-worker run dropped 16,853 iterations |
| Runs R0 to R5 (2026-11-28) | none reported | Discarded: measured a stale worker binary |
| First stats run on 2026-11-30 | none reported | Discarded: the seed was two days old, so its 24h window was empty |

Nothing was benchmarked against Neon or on any other machine, so there are no different-environment results.

## Limitations

- One machine, loopback, one endpoint, a fast healthy receiver, small payloads, runs of 60 s to 3 minutes. No soak
  test, slow or failing receivers, large fan-out, TLS, network latency or managed database.
- `status=dead` slows down as newer non-matching rows accumulate (and the by-endpoint list appears to).
- `EXPLAIN` with a forced **generic** plan shows unfiltered `GET /v1/deliveries` at 2.0 s at this size (2.6 ms with
  a custom plan). In the mixed runs its p99 was under 10 ms, so that plan was evidently not in use, but a plan flip is
  a latent risk. `EXPLAIN ANALYZE` times include instrumentation overhead and are only for reading plans.
- Ingest p99 and overloaded latencies vary between runs.
- `-race` is unsupported on windows/arm64; CI covers it on Linux.

## Reading the metrics

Set `HOOKRELAY_METRICS_ADDR` (a private address; it is unauthenticated) and scrape `/metrics`.

| Symptom | Look at |
|---|---|
| Deliveries start late | `hookrelay_deliveries_due` rising: dispatcher behind or down; check `hookrelay_dispatcher_errors_total` by `stage` |
| Queue growing | `hookrelay_queue_latency_seconds`, `hookrelay_queue_tasks`: add a worker process or raise concurrency |
| Database is the bottleneck | `hookrelay_db_pool_acquire_wait_seconds_total` / `hookrelay_db_pool_acquires_total`; `acquired_conns` against `max_conns` |
| Receivers are slow | `hookrelay_delivery_http_seconds` against `hookrelay_delivery_queue_wait_seconds` |
| Workers crashing | `hookrelay_reaper_recovered_total` rising |
| Redis unreachable | `hookrelay_dispatcher_released_total` rising (deliveries go back to Postgres) |
