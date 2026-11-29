package dispatch

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/jeevss131436/Hookrelay/backend/internal/backoff"
	"github.com/jeevss131436/Hookrelay/backend/internal/delivery"
	"github.com/jeevss131436/Hookrelay/backend/internal/store"
	"github.com/jeevss131436/Hookrelay/backend/internal/store/sqlcgen"
	"github.com/jeevss131436/Hookrelay/backend/internal/testutil/pgtest"
)

// Database failure scenarios (Phase 7). The faulty pool's connections are cut
// at the network level while the test's own pool (e.st) keeps observing the
// real state in Postgres.

// The dispatcher cannot claim while the database is unreachable: nothing is
// enqueued, nothing changes, and it resumes on the same pool afterwards.
func TestDispatcherCannotClaimWhileDatabaseIsDown(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	e.endpoint("http://127.0.0.1:1/a")
	ids := e.ingestN(3)
	pool, faults := pgtest.NewFaultyPool(t, e.db, 2)
	q := newFakeQueue()
	d := NewDispatcher(store.New(pool), q, DispatcherOptions{}, discardLogger())

	// Open real connections first, so the outage also drops idle ones.
	if err := pool.Ping(e.ctx); err != nil {
		t.Fatal(err)
	}
	dialsBefore := faults.Dials()

	faults.Cut()
	n, err := d.RunOnce(e.ctx)
	if err == nil || n != 0 {
		t.Fatalf("RunOnce during outage = %d, %v; want an error", n, err)
	}
	if got := q.len(); got != 0 {
		t.Fatalf("%d tasks enqueued during the outage", got)
	}
	for _, id := range ids {
		if s := e.get(id).Status; s != sqlcgen.DeliveryStatusPending {
			t.Fatalf("delivery changed during the outage: %s", s)
		}
	}

	faults.Restore()
	n, err = d.RunOnce(e.ctx)
	if err != nil || n != 3 || q.len() != 3 {
		t.Fatalf("RunOnce after restore = %d, %v (%d tasks); want all 3 dispatched", n, err, q.len())
	}
	if faults.Dials() <= dialsBefore {
		t.Fatal("pool did not reconnect after the outage")
	}
	for _, id := range ids {
		if s := e.get(id).Status; s != sqlcgen.DeliveryStatusQueued {
			t.Fatalf("delivery after restore: %s", s)
		}
	}
}

// A worker sends the webhook, then cannot record the result because its
// database connection dropped mid-delivery. The delivery stays in_flight
// under its lease (never in a wrong terminal state), the reaper recovers it
// after the lease, and it is delivered again: at-least-once, never lost.
func TestWorkerCannotRecordWhenDatabaseDropsDuringSend(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	arrived := make(chan struct{})
	release := make(chan struct{})
	rc := newReceiver(t, e, func(n int, w http.ResponseWriter) bool {
		if n == 1 {
			close(arrived)
			<-release
		}
		w.WriteHeader(200)
		return true
	})
	ids := e.ingestN(1)
	q := newFakeQueue()
	if n, err := e.dispatcher(q, DispatcherOptions{}).RunOnce(e.ctx); err != nil || n != 1 {
		t.Fatalf("dispatch: %d, %v", n, err)
	}
	payload := q.only(t)

	pool, faults := pgtest.NewFaultyPool(t, e.db, 4)
	lease := 500 * time.Millisecond
	h := delivery.NewHandler(store.New(pool), e.cipher,
		delivery.NewSender(delivery.SenderOptions{AllowPrivate: true, AllowHTTP: true, Timeout: 5 * time.Second}),
		delivery.HandlerOptions{Lease: lease, Backoff: backoff.New(50*time.Millisecond, 100*time.Millisecond)}, discardLogger())

	done := make(chan error, 1)
	go func() {
		_, err := h.Deliver(e.ctx, payload)
		done <- err
	}()
	<-arrived      // claimed and sent: the request is at the receiver
	faults.Cut()   // the worker loses the database before it can record
	close(release) // the receiver answers 200
	if err := <-done; err == nil {
		t.Fatal("Deliver succeeded without a database")
	}

	d := e.get(ids[0])
	if d.Status != sqlcgen.DeliveryStatusInFlight || d.AttemptCount != 1 || len(e.attempts(ids[0])) != 0 {
		t.Fatalf("after failed record: %+v (want in_flight, attempt 1, no attempt row)", d)
	}

	faults.Restore()
	r := e.reaper(ReaperOptions{})
	waitFor(t, 10*time.Second, "lease expiry and reaper recovery", func() bool {
		if _, err := r.RunOnce(e.ctx); err != nil {
			t.Fatalf("reaper: %v", err)
		}
		return e.get(ids[0]).Status == sqlcgen.DeliveryStatusScheduled
	})
	a := e.attempts(ids[0])
	if len(a) != 1 || a[0].ErrorKind == nil || *a[0].ErrorKind != "worker_lost" {
		t.Fatalf("attempts after recovery = %+v", a)
	}

	// Redeliver through the recovered pool.
	e.exec(`UPDATE deliveries SET next_attempt_at = now() WHERE id = $1`, ids[0])
	q2 := newFakeQueue()
	if n, err := e.dispatcher(q2, DispatcherOptions{}).RunOnce(e.ctx); err != nil || n != 1 {
		t.Fatalf("redispatch: %d, %v", n, err)
	}
	if out, err := h.Deliver(e.ctx, q2.only(t)); err != nil || out != delivery.OutcomeSucceeded {
		t.Fatalf("redelivery = %s, %v", out, err)
	}
	if d := e.get(ids[0]); d.Status != sqlcgen.DeliveryStatusSucceeded || d.AttemptCount != 2 {
		t.Fatalf("final delivery = %+v", d)
	}
	if rc.count(ids[0]) != 2 {
		t.Fatalf("receiver saw %d requests; want 2 (at-least-once: the unrecorded send and the retry)", rc.count(ids[0]))
	}
}

// A worker crashes right after its claim transaction committed, before any
// HTTP request. The reaper recovers the delivery after the lease and it is
// delivered exactly once (the crashed worker never sent anything).
func TestWorkerCrashAfterClaimBeforeSendIsRecovered(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	rc := newReceiver(t, e, nil)
	ids := e.ingestN(1)
	q := newFakeQueue()
	if n, err := e.dispatcher(q, DispatcherOptions{}).RunOnce(e.ctx); err != nil || n != 1 {
		t.Fatalf("dispatch: %d, %v", n, err)
	}
	_ = q.only(t)
	e.claim(ids[0], 300) // the claim tx commits; the "worker" dies here

	r := e.reaper(ReaperOptions{})
	waitFor(t, 10*time.Second, "reaper recovery", func() bool {
		if _, err := r.RunOnce(e.ctx); err != nil {
			t.Fatalf("reaper: %v", err)
		}
		return e.get(ids[0]).Status == sqlcgen.DeliveryStatusScheduled
	})
	e.exec(`UPDATE deliveries SET next_attempt_at = now() WHERE id = $1`, ids[0])
	q2 := newFakeQueue()
	if n, err := e.dispatcher(q2, DispatcherOptions{}).RunOnce(e.ctx); err != nil || n != 1 {
		t.Fatalf("redispatch: %d, %v", n, err)
	}
	if out, err := e.handler(time.Minute).Deliver(context.Background(), q2.only(t)); err != nil || out != delivery.OutcomeSucceeded {
		t.Fatalf("redelivery = %s, %v", out, err)
	}
	if rc.count(ids[0]) != 1 {
		t.Fatalf("receiver saw %d requests; want 1 (the crashed worker never sent)", rc.count(ids[0]))
	}
	a := e.attempts(ids[0])
	if len(a) != 2 || *a[0].ErrorKind != "worker_lost" || a[1].ErrorKind != nil {
		t.Fatalf("attempts = %+v", a)
	}
}

// only returns the single task in the queue.
func (f *fakeQueue) only(t *testing.T) delivery.Payload {
	t.Helper()
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.tasks) != 1 {
		t.Fatalf("queue has %d tasks, want 1", len(f.tasks))
	}
	for _, p := range f.tasks {
		return p
	}
	panic("unreachable")
}
