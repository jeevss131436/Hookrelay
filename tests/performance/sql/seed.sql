-- Synthetic history for query benchmarks (tests/performance/bench.sh seed N).
-- LOCAL BENCH DATABASE ONLY: bench.sh refuses non-local URLs.
--
-- Shape (for N deliveries):
--   * the bench project gets 60%, four extra projects 40% (tenant isolation
--     means every query must stay fast for one project among many);
--   * 4 endpoints per project, every event fanned out to all 4, so events = N/4;
--   * created_at spread over the last 30 days;
--   * statuses: 90% succeeded (8% of them after 2 attempts), 4% dead after 10
--     attempts, 3% scheduled (retry due in 30 days), 3% cancelled;
--   * one delivery_attempts row per attempt.
-- Seeded endpoints are disabled and their "secret" is not decryptable, and
-- no seeded delivery is due, so the live bench worker never touches them.
--
-- psql variables: :n (deliveries), :bench_project (uuid).

\set ON_ERROR_STOP on
SET synchronous_commit = off;  -- bench seeding only

CREATE TEMP TABLE seed_projects (id uuid, share numeric);
INSERT INTO seed_projects VALUES (:'bench_project', 0.6);
WITH p AS (
  INSERT INTO projects (name) SELECT 'seed-' || g FROM generate_series(1, 4) g RETURNING id
)
INSERT INTO seed_projects SELECT id, 0.1 FROM p;

CREATE TEMP TABLE seed_endpoints AS
WITH e AS (
  INSERT INTO endpoints (project_id, url, description, event_types, secret_ciphertext, enabled, created_at, updated_at)
  SELECT p.id, format('https://seed-%s.example.com/hooks', g), 'seeded (disabled)', '{}',
         '\x00'::bytea, false, now() - interval '31 days', now() - interval '31 days'
  FROM seed_projects p CROSS JOIN generate_series(1, 4) g
  RETURNING project_id, id
)
SELECT * FROM e;

\echo 'events...'
CREATE TEMP TABLE seed_events AS
WITH ev AS (
  INSERT INTO events (project_id, event_type, payload, payload_sha256, created_at)
  SELECT p.id,
         (ARRAY['order.paid','order.refunded','user.created','user.updated','invoice.created',
                'invoice.paid','subscription.renewed','payment.failed'])[1 + (g % 8)],
         pl, sha256(pl),
         now() - random() * interval '30 days'
  FROM seed_projects p
  CROSS JOIN LATERAL generate_series(1, (:n * p.share / 4)::int) g
  CROSS JOIN LATERAL (SELECT convert_to(format('{"seed":%s,"amount":%s,"currency":"usd","customer":{"id":"cus_%s"}}',
                                              g, (random() * 100000)::int, g % 5000), 'UTF8') AS pl) x
  RETURNING project_id, id, created_at
)
SELECT * FROM ev;

\echo 'deliveries...'
INSERT INTO deliveries (project_id, event_id, endpoint_id, status, attempt_count, max_attempts, next_attempt_at,
                        last_status_code, last_error, created_at, updated_at, completed_at)
SELECT e.project_id, e.id, en.id, s.status, s.attempts, 10,
       CASE WHEN s.status = 'scheduled' THEN now() + interval '30 days' ELSE e.created_at END,
       CASE s.status WHEN 'succeeded' THEN 200 WHEN 'dead' THEN 503 WHEN 'scheduled' THEN 500 END,
       CASE s.status WHEN 'dead' THEN 'HTTP 503' WHEN 'scheduled' THEN 'HTTP 500' END,
       e.created_at,
       e.created_at + interval '1 second' * s.attempts * 300,
       CASE WHEN s.status IN ('succeeded', 'dead', 'cancelled') THEN e.created_at + interval '1 second' * (1 + s.attempts * 300) END
FROM seed_events e
JOIN seed_endpoints en ON en.project_id = e.project_id
-- r and r2 are per-row pseudo-random draws from a hash of the row's ids. (A
-- plain "(SELECT random())" here would be evaluated once for the whole query.)
CROSS JOIN LATERAL (
  SELECT CASE WHEN r < 0.90 THEN 'succeeded' WHEN r < 0.94 THEN 'dead' WHEN r < 0.97 THEN 'scheduled' ELSE 'cancelled' END::delivery_status AS status,
         CASE WHEN r < 0.90 THEN (CASE WHEN r2 < 0.08 THEN 2 ELSE 1 END)
              WHEN r < 0.94 THEN 10
              WHEN r < 0.97 THEN 1 + (r2 * 4)::int
              ELSE 0 END AS attempts
  FROM (SELECT (hashtext(e.id::text || en.id::text)::bigint + 2147483648) / 4294967296.0 AS r,
               (hashtext(en.id::text || e.id::text)::bigint + 2147483648) / 4294967296.0 AS r2) q
) s;

\echo 'attempts...'
INSERT INTO delivery_attempts (project_id, delivery_id, attempt_number, started_at, finished_at, duration_ms,
                               response_status, response_body, error_kind, error_message)
SELECT d.project_id, d.id, g,
       d.created_at + interval '1 second' * (g - 1) * 300,
       d.created_at + interval '1 second' * (g - 1) * 300 + interval '1 millisecond' * x.ms,
       x.ms,
       CASE WHEN x.ok THEN 200 WHEN x.timeout THEN NULL ELSE 503 END,
       CASE WHEN x.ok THEN 'ok' WHEN x.timeout THEN NULL ELSE 'Service Unavailable' END,
       CASE WHEN x.ok THEN NULL WHEN x.timeout THEN 'timeout' ELSE 'http_status' END,
       CASE WHEN x.ok THEN NULL WHEN x.timeout THEN 'Client.Timeout exceeded' ELSE 'HTTP 503' END
FROM deliveries d
JOIN seed_projects p ON p.id = d.project_id
CROSS JOIN LATERAL generate_series(1, d.attempt_count) g
CROSS JOIN LATERAL (
  SELECT ok, timeout, CASE WHEN timeout THEN 10000 ELSE (20 + random() * random() * 800)::int END AS ms
  FROM (SELECT (d.status = 'succeeded' AND g = d.attempt_count) AS ok,
               (NOT (d.status = 'succeeded' AND g = d.attempt_count) AND random() < 0.2) AS timeout) y
) x
WHERE d.endpoint_id IN (SELECT id FROM seed_endpoints);

\echo 'analyze...'
ANALYZE projects;
ANALYZE endpoints;
ANALYZE events;
ANALYZE deliveries;
ANALYZE delivery_attempts;
