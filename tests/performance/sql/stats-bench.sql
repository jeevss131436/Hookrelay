-- GET /v1/stats queries as prepared statements, for `bench.sh stats`.
-- LOCAL BENCH DATABASE ONLY.
--
-- bench.sh EXECUTEs each statement once to warm the cache, then RUNS more
-- times per window, and reports psql \timing medians. Prepared statements
-- behave like the API's (pgx prepares and caches every query): after five
-- executions PostgreSQL may switch to a generic plan, so RUNS >= 7 covers
-- both. No EXPLAIN: its per-row instrumentation inflates aggregates.
-- stats_deliveries is the query the API runs; stats_deliveries_perstatus is a
-- rewrite that was measured and rejected (slower as a prepared statement).

\set ON_ERROR_STOP on

PREPARE stats_events(uuid, timestamptz, timestamptz) AS
SELECT count(*) FROM events WHERE project_id = $1 AND created_at >= $2 AND created_at < $3;

PREPARE stats_deliveries(uuid, timestamptz, timestamptz) AS
SELECT count(*), count(*) FILTER (WHERE status = 'pending'), count(*) FILTER (WHERE status = 'queued'),
       count(*) FILTER (WHERE status = 'in_flight'), count(*) FILTER (WHERE status = 'scheduled'),
       count(*) FILTER (WHERE status = 'succeeded'), count(*) FILTER (WHERE status = 'dead'),
       count(*) FILTER (WHERE status = 'cancelled')
FROM deliveries WHERE project_id = $1 AND created_at >= $2 AND created_at < $3;

PREPARE stats_deliveries_perstatus(uuid, timestamptz, timestamptz) AS
WITH per_status AS (
  SELECT s.st, (SELECT count(*) FROM deliveries d WHERE d.project_id = $1 AND d.status = s.st
                AND d.created_at >= $2 AND d.created_at < $3) AS n
  FROM unnest(enum_range(NULL::delivery_status)) AS s(st))
SELECT coalesce(sum(n), 0), coalesce(sum(n) FILTER (WHERE st = 'pending'), 0), coalesce(sum(n) FILTER (WHERE st = 'queued'), 0),
       coalesce(sum(n) FILTER (WHERE st = 'in_flight'), 0), coalesce(sum(n) FILTER (WHERE st = 'scheduled'), 0),
       coalesce(sum(n) FILTER (WHERE st = 'succeeded'), 0), coalesce(sum(n) FILTER (WHERE st = 'dead'), 0),
       coalesce(sum(n) FILTER (WHERE st = 'cancelled'), 0)
FROM per_status;

PREPARE stats_attempts(uuid, timestamptz, timestamptz) AS
SELECT count(*), count(*) FILTER (WHERE error_kind IS NULL), count(*) FILTER (WHERE error_kind IS NOT NULL),
       avg(duration_ms) FILTER (WHERE error_kind IS NULL),
       percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE error_kind IS NULL),
       percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE error_kind IS NULL),
       count(*) FILTER (WHERE error_kind <> 'worker_lost'),
       avg(duration_ms) FILTER (WHERE error_kind <> 'worker_lost'),
       percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE error_kind <> 'worker_lost'),
       percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE error_kind <> 'worker_lost')
FROM delivery_attempts WHERE project_id = $1 AND finished_at >= $2 AND finished_at < $3;
