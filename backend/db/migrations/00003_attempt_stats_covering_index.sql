-- GET /v1/stats: make the attempt aggregate an index-only scan.
--
-- GetAttemptStats reads error_kind and duration_ms for every attempt of the
-- project in the window. With the old (project_id, finished_at) index each row
-- also needed a heap visit (or the planner chose a sequential scan). This
-- replaces that index with one on the same key that INCLUDEs both columns, so
-- the table keeps the same number of indexes (no extra write amplification
-- beyond ~12% more index bytes; attempts are insert-only, so HOT updates are
-- unaffected).
--
-- Measured at 1M deliveries / 1.46M attempts (docs/BENCHMARKS.md, "Stats
-- query"): 24h window 41.8 -> 14.2 ms, 30d 1115 -> 709 ms (warm medians).
--
-- Plain CREATE INDEX in goose's transaction, like 00002: the table is small
-- when this ships. On a large live table, use a NO TRANSACTION migration with
-- CREATE INDEX CONCURRENTLY instead (this one blocks attempt inserts while
-- the index builds).

-- +goose Up
CREATE INDEX delivery_attempts_project_finished_cov_idx
  ON delivery_attempts (project_id, finished_at) INCLUDE (error_kind, duration_ms);
DROP INDEX delivery_attempts_project_finished_idx;

-- +goose Down
CREATE INDEX delivery_attempts_project_finished_idx ON delivery_attempts (project_id, finished_at);
DROP INDEX delivery_attempts_project_finished_cov_idx;
