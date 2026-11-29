-- EXPLAIN ANALYZE of the hot queries on the bench database
-- (tests/performance/bench.sh explain; seed first for realistic volumes).
--
-- The queries are PREPAREd with the same parameter shape sqlc/pgx use, then
-- explained twice: with a custom plan (parameter values known at planning)
-- and with a generic plan (what PostgreSQL may switch to after five
-- executions of a prepared statement). Optional filters written as
-- "($1 IS NULL OR col = $1)" behave very differently in the two.
-- Writes run inside BEGIN ... ROLLBACK.
--
-- psql variable: :bench_project

\set ON_ERROR_STOP on
\pset pager off

SELECT id AS ep FROM endpoints WHERE project_id = :'bench_project' ORDER BY created_at LIMIT 1 \gset
SELECT id AS dl, event_id AS ev FROM deliveries WHERE project_id = :'bench_project' AND status = 'dead' LIMIT 1 \gset
SELECT created_at AS cur_at, id AS cur_id FROM deliveries WHERE project_id = :'bench_project'
  ORDER BY created_at DESC, id DESC OFFSET 5000 LIMIT 1 \gset
SELECT created_at AS ecur_at, id AS ecur_id FROM events WHERE project_id = :'bench_project'
  ORDER BY created_at DESC, id DESC OFFSET 5000 LIMIT 1 \gset

-- ---- reads (internal/history, db/queries/reads.sql) ----

PREPARE list_events(uuid, text, timestamptz, timestamptz, timestamptz, uuid, int) AS
SELECT id, event_type, idempotency_key, octet_length(payload)::integer AS payload_size, created_at
FROM events
WHERE project_id = $1
  AND ($2::text IS NULL OR event_type = $2::text)
  AND ($3::timestamptz IS NULL OR created_at >= $3::timestamptz)
  AND ($4::timestamptz IS NULL OR created_at < $4::timestamptz)
  AND ($5::timestamptz IS NULL OR (created_at, id) < ($5::timestamptz, $6::uuid))
ORDER BY created_at DESC, id DESC
LIMIT $7;

PREPARE list_deliveries(uuid, text[], uuid, uuid, text, timestamptz, timestamptz, timestamptz, uuid, int) AS
SELECT d.id, d.event_id, ev.event_type, d.endpoint_id, d.status, d.attempt_count,
       d.max_attempts, d.next_attempt_at, d.last_status_code, d.last_error,
       d.created_at, d.updated_at, d.completed_at
FROM deliveries d
JOIN events ev ON ev.project_id = d.project_id AND ev.id = d.event_id
WHERE d.project_id = $1
  AND ($2::text[] IS NULL OR d.status = ANY ($2::text[]::delivery_status[]))
  AND ($3::uuid IS NULL OR d.endpoint_id = $3::uuid)
  AND ($4::uuid IS NULL OR d.event_id = $4::uuid)
  AND ($5::text IS NULL OR ev.event_type = $5::text)
  AND ($6::timestamptz IS NULL OR d.created_at >= $6::timestamptz)
  AND ($7::timestamptz IS NULL OR d.created_at < $7::timestamptz)
  AND ($8::timestamptz IS NULL OR (d.created_at, d.id) < ($8::timestamptz, $9::uuid))
ORDER BY d.created_at DESC, d.id DESC
LIMIT $10;

PREPARE delivery_detail(uuid, uuid) AS
SELECT d.id, d.event_id, ev.event_type, d.endpoint_id, en.url, en.enabled, (en.deleted_at IS NOT NULL),
       d.status, d.attempt_count, d.max_attempts, d.next_attempt_at, d.last_status_code,
       d.last_error, d.created_at, d.updated_at, d.completed_at
FROM deliveries d
JOIN events ev ON ev.project_id = d.project_id AND ev.id = d.event_id
JOIN endpoints en ON en.project_id = d.project_id AND en.id = d.endpoint_id
WHERE d.project_id = $1 AND d.id = $2;

PREPARE attempts_page(uuid, uuid, int, int) AS
SELECT attempt_number, started_at, finished_at, duration_ms, response_status, response_body, error_kind, error_message
FROM delivery_attempts
WHERE project_id = $1 AND delivery_id = $2 AND attempt_number > $3
ORDER BY attempt_number LIMIT $4;

PREPARE event_deliveries(uuid, uuid, int) AS
SELECT d.id, d.endpoint_id, en.url, d.status, d.attempt_count, d.last_status_code, d.created_at, d.updated_at, d.completed_at
FROM deliveries d
JOIN endpoints en ON en.project_id = d.project_id AND en.id = d.endpoint_id
WHERE d.project_id = $1 AND d.event_id = $2
ORDER BY d.created_at, d.id LIMIT $3;

-- ---- stats (db/queries/stats.sql) ----

PREPARE stats_events(uuid, timestamptz, timestamptz) AS
SELECT count(*) FROM events WHERE project_id = $1 AND created_at >= $2 AND created_at < $3;

PREPARE stats_deliveries(uuid, timestamptz, timestamptz) AS
SELECT count(*), count(*) FILTER (WHERE status = 'pending'), count(*) FILTER (WHERE status = 'queued'),
       count(*) FILTER (WHERE status = 'in_flight'), count(*) FILTER (WHERE status = 'scheduled'),
       count(*) FILTER (WHERE status = 'succeeded'), count(*) FILTER (WHERE status = 'dead'),
       count(*) FILTER (WHERE status = 'cancelled')
FROM deliveries WHERE project_id = $1 AND created_at >= $2 AND created_at < $3;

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

-- ---- dispatcher / reaper / worker (db/queries/deliveries.sql) ----

PREPARE dispatch_claim(int) AS
WITH due AS (
  SELECT id FROM deliveries
  WHERE status IN ('pending', 'scheduled') AND next_attempt_at <= now()
  ORDER BY next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED
)
UPDATE deliveries d SET status = 'queued', queued_at = now()
FROM due WHERE d.id = due.id AND d.status IN ('pending', 'scheduled')
RETURNING d.project_id, d.id, d.attempt_count, d.queued_at;

PREPARE reaper_stale_queued(bigint, int) AS
WITH stale AS (
  SELECT id FROM deliveries
  WHERE status = 'queued' AND updated_at < now() - interval '1 millisecond' * $1
  ORDER BY updated_at LIMIT $2 FOR UPDATE SKIP LOCKED
)
UPDATE deliveries d SET status = 'scheduled', next_attempt_at = now()
FROM stale WHERE d.id = stale.id AND d.status = 'queued';

PREPARE reaper_expired(int) AS
SELECT project_id, id, attempt_count FROM deliveries
WHERE status = 'in_flight' AND locked_until < now()
ORDER BY locked_until LIMIT $1;

PREPARE worker_claim(uuid, uuid, int, timestamptz, bigint) AS
UPDATE deliveries SET status = 'in_flight', attempt_count = attempt_count + 1,
       locked_until = now() + interval '1 millisecond' * $5
WHERE project_id = $1 AND id = $2 AND status = 'queued' AND attempt_count = $3 AND queued_at = $4
RETURNING attempt_count, max_attempts, event_id, endpoint_id;

PREPARE worker_target(uuid, uuid) AS
SELECT ev.event_type, ev.payload, en.url, en.secret_ciphertext
FROM deliveries d
JOIN events ev ON ev.project_id = d.project_id AND ev.id = d.event_id
JOIN endpoints en ON en.project_id = d.project_id AND en.id = d.endpoint_id
WHERE d.project_id = $1 AND d.id = $2;

\echo
\echo '=================================================================='
\echo ' Each query: [custom] = parameter-specific plan, [generic] = the'
\echo ' plan a prepared statement can switch to after 5 executions.'
\echo '=================================================================='

\set c 'SET plan_cache_mode = force_custom_plan'
\set g 'SET plan_cache_mode = force_generic_plan'
\set ex 'EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, SUMMARY ON)'

\echo '### list_events no filter [custom]'
:c; :ex EXECUTE list_events(:'bench_project', NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_events no filter [generic]'
:g; :ex EXECUTE list_events(:'bench_project', NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_events event_type [custom]'
:c; :ex EXECUTE list_events(:'bench_project', 'payment.failed', NULL, NULL, NULL, NULL, 26);
\echo '### list_events event_type [generic]'
:g; :ex EXECUTE list_events(:'bench_project', 'payment.failed', NULL, NULL, NULL, NULL, 26);
\echo '### list_events page 200 (cursor) [generic]'
:g; :ex EXECUTE list_events(:'bench_project', NULL, NULL, NULL, :'ecur_at', :'ecur_id', 26);
\echo '### list_events last 24h [generic]'
:g; :ex EXECUTE list_events(:'bench_project', NULL, now() - interval '1 day', NULL, NULL, NULL, 26);

\echo '### list_deliveries no filter [custom]'
:c; :ex EXECUTE list_deliveries(:'bench_project', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries no filter [generic]'
:g; :ex EXECUTE list_deliveries(:'bench_project', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries status=dead [custom]'
:c; :ex EXECUTE list_deliveries(:'bench_project', '{dead}', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries status=dead [generic]'
:g; :ex EXECUTE list_deliveries(:'bench_project', '{dead}', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries in progress (4 statuses) [generic]'
:g; :ex EXECUTE list_deliveries(:'bench_project', '{pending,queued,in_flight,scheduled}', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries endpoint_id [custom]'
:c; :ex EXECUTE list_deliveries(:'bench_project', NULL, :'ep', NULL, NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries endpoint_id [generic]'
:g; :ex EXECUTE list_deliveries(:'bench_project', NULL, :'ep', NULL, NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries event_id [generic]'
:g; :ex EXECUTE list_deliveries(:'bench_project', NULL, NULL, :'ev', NULL, NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries event_type [custom]'
:c; :ex EXECUTE list_deliveries(:'bench_project', NULL, NULL, NULL, 'payment.failed', NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries event_type [generic]'
:g; :ex EXECUTE list_deliveries(:'bench_project', NULL, NULL, NULL, 'payment.failed', NULL, NULL, NULL, NULL, 26);
\echo '### list_deliveries page 200 (cursor) [generic]'
:g; :ex EXECUTE list_deliveries(:'bench_project', NULL, NULL, NULL, NULL, NULL, NULL, :'cur_at', :'cur_id', 26);

\echo '### delivery_detail [generic]'
:g; :ex EXECUTE delivery_detail(:'bench_project', :'dl');
\echo '### attempts_page [generic]'
:g; :ex EXECUTE attempts_page(:'bench_project', :'dl', 0, 101);
\echo '### event_deliveries [generic]'
:g; :ex EXECUTE event_deliveries(:'bench_project', :'ev', 101);

\echo '### stats_events 24h [generic]'
:g; :ex EXECUTE stats_events(:'bench_project', now() - interval '1 day', now());
\echo '### stats_deliveries 24h [generic]'
:g; :ex EXECUTE stats_deliveries(:'bench_project', now() - interval '1 day', now());
\echo '### stats_attempts 24h [generic]'
:g; :ex EXECUTE stats_attempts(:'bench_project', now() - interval '1 day', now());
\echo '### stats_events 30d [generic]'
:g; :ex EXECUTE stats_events(:'bench_project', now() - interval '30 days', now());
\echo '### stats_deliveries 30d [generic]'
:g; :ex EXECUTE stats_deliveries(:'bench_project', now() - interval '30 days', now());
\echo '### stats_attempts 30d [generic]'
:g; :ex EXECUTE stats_attempts(:'bench_project', now() - interval '30 days', now());

\echo '### dispatch_claim batch 500 (rolled back) [generic]'
BEGIN; :g; :ex EXECUTE dispatch_claim(500); ROLLBACK;
\echo '### reaper_stale_queued (rolled back) [generic]'
BEGIN; :g; :ex EXECUTE reaper_stale_queued(300000, 500); ROLLBACK;
\echo '### reaper_expired [generic]'
:g; :ex EXECUTE reaper_expired(500);
\echo '### worker_claim (rolled back) [generic]'
BEGIN; :g; :ex EXECUTE worker_claim(:'bench_project', :'dl', 10, now(), 60000); ROLLBACK;
\echo '### worker_target [generic]'
:g; :ex EXECUTE worker_target(:'bench_project', :'dl');
