package history_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jeevss131436/Hookrelay/backend/internal/history"
	"github.com/jeevss131436/Hookrelay/backend/internal/store"
	"github.com/jeevss131436/Hookrelay/backend/internal/testutil/pgtest"
)

// t0 is a fixed instant so window boundaries are exact.
var t0 = time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)

// seedStats creates a project with 700 events (one minute apart from t0) x 2
// endpoints, deliveries in every status and one attempt of every kind per
// delivery. salt varies the status/attempt mix between projects.
func seedStats(t *testing.T, ctx context.Context, db pgtest.DB, name string, salt int) pgtype.UUID {
	t.Helper()
	var pid pgtype.UUID
	if err := db.Pool.QueryRow(ctx, `INSERT INTO projects (name) VALUES ($1) RETURNING id`, name).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	for _, st := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO endpoints (project_id, url, secret_ciphertext)
		  SELECT $1, 'https://e' || g || '.example.com', '\x00'::bytea FROM generate_series(1, 2) g`, []any{pid}},
		{`INSERT INTO events (project_id, event_type, payload, payload_sha256, created_at)
		  SELECT $1, 't', '{}', sha256('{}'), $2::timestamptz + g * interval '1 minute'
		  FROM generate_series(0, 699) g`, []any{pid, t0}},
		{`INSERT INTO deliveries (project_id, event_id, endpoint_id, status, attempt_count, created_at, completed_at)
		  SELECT e.project_id, e.id, en.id, x.st, 1, e.created_at,
		         CASE WHEN x.st IN ('succeeded', 'dead', 'cancelled') THEN e.created_at END
		  FROM events e
		  JOIN endpoints en ON en.project_id = e.project_id
		  CROSS JOIN LATERAL (SELECT (enum_range(NULL::delivery_status))[
		    1 + (abs(hashtext(e.id::text || en.id::text)) + $2::int) % 7] AS st) x
		  WHERE e.project_id = $1`, []any{pid, salt}},
		{`INSERT INTO delivery_attempts (project_id, delivery_id, attempt_number, started_at, finished_at, duration_ms, error_kind)
		  SELECT d.project_id, d.id, 1, d.created_at, d.created_at + interval '1 second',
		         (abs(hashtext(d.id::text)) + $2::int) % 900,
		         (ARRAY[NULL, NULL, 'timeout', 'http_status', 'worker_lost'])[1 + abs(hashtext(d.id::text || 'k')) % 5]
		  FROM deliveries d WHERE d.project_id = $1`, []any{pid, salt}},
	} {
		if _, err := db.Pool.Exec(ctx, st.sql, st.args...); err != nil {
			t.Fatalf("seed: %v\n%s", err, st.sql)
		}
	}
	return pid
}

// referenceStats is the definition the optimized queries must match: the
// pre-Phase 7 single-scan FILTER aggregate for deliveries, plus straight
// aggregates for events and attempts.
type referenceStats struct {
	events                                                                  int64
	total, pending, queued, inFlight, scheduled, succeeded, dead, cancelled int64
	attempts, attemptsOK, attemptsFailed, failedMeasured                    int64
	okAvg, okP50, okP95, failAvg, failP50, failP95                          float64
}

func reference(t *testing.T, ctx context.Context, db pgtest.DB, pid pgtype.UUID, from, to time.Time) referenceStats {
	t.Helper()
	var r referenceStats
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM events WHERE project_id = $1 AND created_at >= $2 AND created_at < $3`,
		pid, from, to).Scan(&r.events); err != nil {
		t.Fatal(err)
	}
	if err := db.Pool.QueryRow(ctx, `
		SELECT count(*), count(*) FILTER (WHERE status = 'pending'), count(*) FILTER (WHERE status = 'queued'),
		       count(*) FILTER (WHERE status = 'in_flight'), count(*) FILTER (WHERE status = 'scheduled'),
		       count(*) FILTER (WHERE status = 'succeeded'), count(*) FILTER (WHERE status = 'dead'),
		       count(*) FILTER (WHERE status = 'cancelled')
		FROM deliveries WHERE project_id = $1 AND created_at >= $2 AND created_at < $3`, pid, from, to).
		Scan(&r.total, &r.pending, &r.queued, &r.inFlight, &r.scheduled, &r.succeeded, &r.dead, &r.cancelled); err != nil {
		t.Fatal(err)
	}
	if err := db.Pool.QueryRow(ctx, `
		SELECT count(*), count(*) FILTER (WHERE error_kind IS NULL), count(*) FILTER (WHERE error_kind IS NOT NULL),
		       count(*) FILTER (WHERE error_kind <> 'worker_lost'),
		       coalesce(avg(duration_ms) FILTER (WHERE error_kind IS NULL), 0)::float8,
		       coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE error_kind IS NULL), 0)::float8,
		       coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE error_kind IS NULL), 0)::float8,
		       coalesce(avg(duration_ms) FILTER (WHERE error_kind <> 'worker_lost'), 0)::float8,
		       coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE error_kind <> 'worker_lost'), 0)::float8,
		       coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) FILTER (WHERE error_kind <> 'worker_lost'), 0)::float8
		FROM delivery_attempts WHERE project_id = $1 AND finished_at >= $2 AND finished_at < $3`, pid, from, to).
		Scan(&r.attempts, &r.attemptsOK, &r.attemptsFailed, &r.failedMeasured,
			&r.okAvg, &r.okP50, &r.okP95, &r.failAvg, &r.failP50, &r.failP95); err != nil {
		t.Fatal(err)
	}
	return r
}

func f(p *float64) float64 {
	if p == nil {
		return 0
	}
	return *p
}

func checkAgainstReference(t *testing.T, label string, got history.Stats, want referenceStats) {
	t.Helper()
	d := got.Deliveries
	gotD := []int64{got.Events, d.Total, d.Pending, d.Queued, d.InFlight, d.Scheduled, d.Succeeded, d.Dead, d.Cancelled}
	wantD := []int64{want.events, want.total, want.pending, want.queued, want.inFlight, want.scheduled, want.succeeded, want.dead, want.cancelled}
	for i := range gotD {
		if gotD[i] != wantD[i] {
			t.Errorf("%s: counts (events, total, pending, queued, in_flight, scheduled, succeeded, dead, cancelled) = %v, want %v", label, gotD, wantD)
			break
		}
	}
	if got.Attempts != want.attempts || got.AttemptsSucceeded != want.attemptsOK || got.AttemptsFailed != want.attemptsFailed ||
		got.SuccessLatency.Count != want.attemptsOK || got.FailureLatency.Count != want.failedMeasured {
		t.Errorf("%s: attempt counts %d/%d/%d (latency n %d/%d), want %d/%d/%d (%d/%d)", label,
			got.Attempts, got.AttemptsSucceeded, got.AttemptsFailed, got.SuccessLatency.Count, got.FailureLatency.Count,
			want.attempts, want.attemptsOK, want.attemptsFailed, want.attemptsOK, want.failedMeasured)
	}
	gotL := []float64{f(got.SuccessLatency.Avg), f(got.SuccessLatency.P50), f(got.SuccessLatency.P95),
		f(got.FailureLatency.Avg), f(got.FailureLatency.P50), f(got.FailureLatency.P95)}
	wantL := []float64{want.okAvg, want.okP50, want.okP95, want.failAvg, want.failP50, want.failP95}
	for i := range gotL {
		if gotL[i] != wantL[i] {
			t.Errorf("%s: latencies %v, want %v", label, gotL, wantL)
			break
		}
	}
}

// TestStatsMatchReferenceDefinitions checks that the optimized stats queries
// (per-status delivery counts, covering index, raised work_mem) return
// exactly what the straightforward definitions return.
func TestStatsMatchReferenceDefinitions(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	db := pgtest.NewMigrated(t)
	svc := history.NewService(store.New(db.Pool))
	p1 := seedStats(t, ctx, db, "p1", 0)
	p2 := seedStats(t, ctx, db, "p2", 3) // same timestamps, different statuses

	end := t0.Add(700 * time.Minute)
	windows := []struct {
		name     string
		from, to time.Time
		empty    bool
	}{
		{"empty (before any data)", t0.Add(-48 * time.Hour), t0.Add(-24 * time.Hour), true},
		{"empty (zero-width gap between rows)", t0.Add(30 * time.Second), t0.Add(59 * time.Second), true},
		{"one hour", t0, t0.Add(time.Hour), false},
		{"normal (24h covering everything)", t0.Add(-time.Hour), t0.Add(23 * time.Hour), false},
		{"maximum window (90 days)", end.Add(-history.MaxStatsWindow), end.Add(time.Minute), false},
		// Half-open: rows at exactly from are included, rows at exactly to are not.
		{"boundary [t0+10m, t0+20m)", t0.Add(10 * time.Minute), t0.Add(20 * time.Minute), false},
		{"boundary single instant", t0.Add(5 * time.Minute), t0.Add(5*time.Minute + time.Microsecond), false},
	}
	for _, w := range windows {
		for _, p := range []struct {
			name string
			id   pgtype.UUID
		}{{"p1", p1}, {"p2", p2}} {
			got, err := svc.Stats(ctx, p.id, w.from, w.to)
			if err != nil {
				t.Fatalf("%s/%s: %v", w.name, p.name, err)
			}
			want := reference(t, ctx, db, p.id, w.from, w.to)
			checkAgainstReference(t, w.name+"/"+p.name, got, want)
			if w.empty && (got.Events != 0 || got.Deliveries.Total != 0 || got.Attempts != 0 || got.SuccessRate != nil || got.SuccessLatency.P50 != nil) {
				t.Errorf("%s/%s: expected an empty result, got %+v", w.name, p.name, got)
			}
		}
	}

	// Boundary arithmetic, independent of the reference: [t0+10m, t0+20m)
	// holds events 10..19 exactly; [t0+5m, t0+5m+1us) holds event 5 only.
	if got, _ := svc.Stats(ctx, p1, t0.Add(10*time.Minute), t0.Add(20*time.Minute)); got.Events != 10 || got.Deliveries.Total != 20 {
		t.Errorf("half-open window: events %d deliveries %d, want 10 and 20", got.Events, got.Deliveries.Total)
	}
	if got, _ := svc.Stats(ctx, p1, t0.Add(5*time.Minute), t0.Add(5*time.Minute+time.Microsecond)); got.Events != 1 {
		t.Errorf("single-instant window: events %d, want 1", got.Events)
	}
	// Project isolation: the full window counts only the project's own rows.
	if got, _ := svc.Stats(ctx, p1, t0.Add(-time.Hour), end.Add(time.Hour)); got.Events != 700 || got.Deliveries.Total != 1400 || got.Attempts != 1400 {
		t.Errorf("isolation: p1 sees events %d deliveries %d attempts %d, want 700/1400/1400", got.Events, got.Deliveries.Total, got.Attempts)
	}
}

// TestStatsSnapshotUnderConcurrentWrites runs stats while deliveries are
// being inserted and moved between statuses: every result must be internally
// consistent (one snapshot), and nothing may error.
func TestStatsSnapshotUnderConcurrentWrites(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	db := pgtest.NewMigrated(t)
	svc := history.NewService(store.New(db.Pool))
	pid := seedStats(t, ctx, db, "busy", 0)

	from, to := t0.Add(-time.Hour), t0.Add(48*time.Hour)
	var wg sync.WaitGroup
	writerErr := make(chan error, 1)
	wg.Go(func() {
		for i := 0; ctx.Err() == nil; i++ {
			// Insert a new event + delivery inside the window, then flip some
			// pending rows to queued: totals and per-status counts change.
			_, err := db.Pool.Exec(ctx, `
				WITH e AS (
				  INSERT INTO events (project_id, event_type, payload, payload_sha256, created_at)
				  VALUES ($1, 't', '{}', sha256('{}'), $2) RETURNING id
				)
				INSERT INTO deliveries (project_id, event_id, endpoint_id, created_at)
				SELECT $1, e.id, (SELECT id FROM endpoints WHERE project_id = $1 LIMIT 1), $2 FROM e`,
				pid, t0.Add(time.Duration(i)*time.Second))
			if err == nil {
				_, err = db.Pool.Exec(ctx, `UPDATE deliveries SET status = 'queued', queued_at = now()
					WHERE id IN (SELECT id FROM deliveries WHERE project_id = $1 AND status = 'pending' LIMIT 3)`, pid)
			}
			if err != nil && ctx.Err() == nil {
				writerErr <- err
				return
			}
		}
	})

	prevTotal := int64(0)
	for range 40 {
		got, err := svc.Stats(ctx, pid, from, to)
		if err != nil {
			t.Fatalf("stats during writes: %v", err)
		}
		d := got.Deliveries
		if sum := d.Pending + d.Queued + d.InFlight + d.Scheduled + d.Succeeded + d.Dead + d.Cancelled; sum != d.Total {
			t.Fatalf("inconsistent snapshot: statuses sum to %d, total %d", sum, d.Total)
		}
		// Seeded events have 2 deliveries, the writer's have 1: within one
		// snapshot, deliveries = events + 700 exactly. Separate statements
		// without a shared snapshot could see a writer commit in between.
		if d.Total != got.Events+700 || d.Total < prevTotal {
			t.Fatalf("inconsistent snapshot: events %d deliveries %d (previous total %d)", got.Events, d.Total, prevTotal)
		}
		prevTotal = d.Total
	}
	cancel()
	wg.Wait()
	select {
	case err := <-writerErr:
		t.Fatalf("writer: %v", err)
	default:
	}
	if prevTotal <= 1400 {
		t.Fatalf("writer made no progress during the test (total %d)", prevTotal)
	}
}
