-- Pipeline timings for one k6 run (tests/performance/bench.sh report RUN_ID).
--
-- Only database-clock timestamps are compared with each other (created_at,
-- queued_at, completed_at are all now() in Postgres), so clock skew between
-- the database host and the worker host cannot distort the numbers. The
-- attempt duration is the worker's monotonic HTTP time.
--
-- For deliveries that succeeded on their first attempt:
--   dispatch delay  = queued_at - created_at      (ingest commit -> handed to Redis)
--   queue->done     = completed_at - queued_at    (Redis wait + claim + HTTP + record)
--   http            = attempt duration_ms         (request sent -> response)
--   end to end      = completed_at - created_at   (ingest commit -> success recorded)
-- (queued_at is overwritten by every dispatch, so retried deliveries are
-- reported separately.)

\set ON_ERROR_STOP on
\pset footer off

CREATE TEMP VIEW run AS
SELECT d.*
FROM deliveries d
JOIN events e ON e.project_id = d.project_id AND e.id = d.event_id
WHERE e.event_type LIKE '%.' || :'run_id';

\echo '== deliveries of this run by status'
SELECT status, count(*), round(100.0 * count(*) / sum(count(*)) OVER (), 1) AS pct FROM run GROUP BY 1 ORDER BY 2 DESC;

\echo '== events and fan-out'
SELECT count(DISTINCT event_id) AS events, count(*) AS deliveries,
       min(created_at) AS first_ingest, max(created_at) AS last_ingest,
       round(count(DISTINCT event_id) / greatest(extract(epoch FROM max(created_at) - min(created_at)), 1)::numeric, 1) AS ingest_events_per_s
FROM run;

\echo '== first-attempt successes: pipeline latency (ms, database clock)'
WITH f AS (
  SELECT extract(epoch FROM r.queued_at - r.created_at) * 1000 AS dispatch_ms,
         extract(epoch FROM r.completed_at - r.queued_at) * 1000 AS queue_to_done_ms,
         extract(epoch FROM r.completed_at - r.created_at) * 1000 AS e2e_ms,
         a.duration_ms AS http_ms
  FROM run r
  JOIN delivery_attempts a ON a.project_id = r.project_id AND a.delivery_id = r.id AND a.attempt_number = 1
  WHERE r.status = 'succeeded' AND r.attempt_count = 1
)
SELECT metric, count(*) AS n,
       round(avg(v)::numeric, 1) AS avg,
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY v)::numeric, 1) AS p50,
       round(percentile_cont(0.95) WITHIN GROUP (ORDER BY v)::numeric, 1) AS p95,
       round(percentile_cont(0.99) WITHIN GROUP (ORDER BY v)::numeric, 1) AS p99,
       round(max(v)::numeric, 1) AS max
FROM f, LATERAL (VALUES ('1 dispatch delay', dispatch_ms), ('2 queue->done', queue_to_done_ms),
                        ('3 http (receiver)', http_ms::float8), ('4 end to end', e2e_ms)) m(metric, v)
GROUP BY metric ORDER BY metric;

\echo '== delivery throughput (successes recorded per second, by second of completion)'
WITH s AS (
  SELECT date_trunc('second', completed_at) AS sec, count(*) AS n FROM run WHERE status = 'succeeded' GROUP BY 1
)
SELECT count(*) AS seconds, round(avg(n), 1) AS avg_per_s, max(n) AS peak_per_s,
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY n)::numeric, 1) AS p50_per_s
FROM s;

\echo '== attempts and retries'
SELECT count(*) AS attempts,
       count(*) FILTER (WHERE a.error_kind IS NULL) AS succeeded,
       count(*) FILTER (WHERE a.error_kind IS NOT NULL) AS failed,
       count(DISTINCT a.delivery_id) FILTER (WHERE a.attempt_number > 1) AS deliveries_retried,
       max(a.attempt_number) AS max_attempt_number
FROM run r JOIN delivery_attempts a ON a.project_id = r.project_id AND a.delivery_id = r.id;

\echo '== failed attempts by kind'
SELECT a.error_kind, count(*) FROM run r JOIN delivery_attempts a ON a.project_id = r.project_id AND a.delivery_id = r.id
WHERE a.error_kind IS NOT NULL GROUP BY 1 ORDER BY 2 DESC;

\echo '== scheduled retries: backoff after the failed attempt (s)'
SELECT count(*) AS scheduled,
       round(min(extract(epoch FROM r.next_attempt_at - a.finished_at))::numeric, 1) AS min_s,
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM r.next_attempt_at - a.finished_at))::numeric, 1) AS p50_s,
       round(max(extract(epoch FROM r.next_attempt_at - a.finished_at))::numeric, 1) AS max_s
FROM run r
JOIN delivery_attempts a ON a.project_id = r.project_id AND a.delivery_id = r.id AND a.attempt_number = r.attempt_count
WHERE r.status = 'scheduled';
