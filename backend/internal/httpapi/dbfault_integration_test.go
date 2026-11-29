package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jeevss131436/Hookrelay/backend/internal/endpoints"
	"github.com/jeevss131436/Hookrelay/backend/internal/history"
	"github.com/jeevss131436/Hookrelay/backend/internal/ingest"
	"github.com/jeevss131436/Hookrelay/backend/internal/secrets"
	"github.com/jeevss131436/Hookrelay/backend/internal/ssrf"
	"github.com/jeevss131436/Hookrelay/backend/internal/store"
	"github.com/jeevss131436/Hookrelay/backend/internal/testutil/pgtest"
)

// Database failure during ingest (Phase 7). The API under test runs on a
// pool whose connections the test can cut; e.db.Pool stays healthy for setup
// and for checking what was actually committed.

func faultyAPI(t *testing.T, e *apiEnv) (http.Handler, *pgtest.Faults) {
	t.Helper()
	pool, faults := pgtest.NewFaultyPool(t, e.db, 4)
	st := store.New(pool)
	cipher, err := secrets.NewCipher(secrets.GenerateKey())
	if err != nil {
		t.Fatal(err)
	}
	log := slog.New(slog.DiscardHandler)
	api := NewAPI(log, st, endpoints.NewService(st, cipher, ssrf.Policy{RequireHTTPS: true, Resolver: testResolver}),
		ingest.NewService(st), history.NewService(st))
	return NewRouter(log, nil, api.Routes()), faults
}

func postEvent(h http.Handler, key, idemKey string) *httptest.ResponseRecorder {
	raw, _ := json.Marshal(map[string]any{"event_type": "order.paid", "payload": map[string]any{"n": 1}})
	req := httptest.NewRequest(http.MethodPost, "/v1/events", bytes.NewReader(raw))
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(IdempotencyKeyHeader, idemKey)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// While the database is unreachable, ingest fails with a server error and
// never answers 202; the same idempotency key succeeds as new afterwards.
func TestIngestDuringDatabaseOutageNeverReturns202(t *testing.T) {
	t.Parallel()
	e := newAPIEnv(t)
	_, key := e.project("acme")
	e.createEndpoint(key, map[string]any{"url": "https://hooks.example.com/"})
	h, faults := faultyAPI(t, e)

	if rec := postEvent(h, key, "before"); rec.Code != http.StatusAccepted {
		t.Fatalf("healthy ingest: %d %s", rec.Code, rec.Body.String())
	}

	faults.Cut()
	for i := range 3 {
		rec := postEvent(h, key, "during")
		if rec.Code < 500 {
			t.Fatalf("ingest %d during outage answered %d %s; want a 5xx (never 202)", i, rec.Code, rec.Body.String())
		}
	}
	if n := e.count(`SELECT count(*) FROM events`); n != 1 {
		t.Fatalf("%d events committed; want only the one from before the outage", n)
	}

	faults.Restore()
	rec := postEvent(h, key, "during")
	if rec.Code != http.StatusAccepted || rec.Header().Get("Idempotent-Replayed") != "" {
		t.Fatalf("after restore: %d replayed=%q; want a new 202", rec.Code, rec.Header().Get("Idempotent-Replayed"))
	}
	if n := e.count(`SELECT count(*) FROM events`); n != 2 {
		t.Fatalf("events after restore = %d, want 2", n)
	}
}

// The connection drops in the middle of the ingest transaction, after the
// event INSERT and while the fan-out INSERT waits on a lock. The client must
// get an error (not 202) and the event must not be committed, because the
// transaction never reached COMMIT.
func TestIngestConnectionDroppedMidTransaction(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	e := newAPIEnv(t)
	_, key := e.project("acme")
	e.createEndpoint(key, map[string]any{"url": "https://hooks.example.com/"})
	h, faults := faultyAPI(t, e)
	if rec := postEvent(h, key, "warm"); rec.Code != http.StatusAccepted {
		t.Fatalf("healthy ingest: %d", rec.Code)
	}

	// Hold the fan-out: INSERT INTO deliveries waits for this lock.
	lockTx, err := e.db.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = lockTx.Rollback(ctx) }()
	if _, err := lockTx.Exec(ctx, `LOCK TABLE deliveries IN EXCLUSIVE MODE`); err != nil {
		t.Fatal(err)
	}

	result := make(chan *httptest.ResponseRecorder, 1)
	go func() { result <- postEvent(h, key, "cut") }()

	// Deterministic sync: wait until the ingest transaction is blocked on the
	// lock, i.e. its event INSERT already ran.
	deadline := time.Now().Add(15 * time.Second)
	for e.count(`SELECT count(*) FROM pg_stat_activity
	             WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%deliveries%'`) == 0 {
		if time.Now().After(deadline) {
			t.Fatal("ingest never blocked on the fan-out lock")
		}
		time.Sleep(20 * time.Millisecond)
	}

	faults.Cut()
	rec := <-result
	if rec.Code < 500 {
		t.Fatalf("ingest with a dropped connection answered %d %s; want a 5xx", rec.Code, rec.Body.String())
	}
	body, _ := io.ReadAll(rec.Body)
	if bytes.Contains(body, []byte("outage")) {
		t.Fatalf("internal error leaked to the client: %s", body)
	}
	if err := lockTx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if n := e.count(`SELECT count(*) FROM events`); n != 1 {
		t.Fatalf("%d events committed; the interrupted one must not be", n)
	}

	faults.Restore()
	if rec := postEvent(h, key, "cut"); rec.Code != http.StatusAccepted || rec.Header().Get("Idempotent-Replayed") != "" {
		t.Fatalf("retry after restore: %d; want a new 202", rec.Code)
	}
}
