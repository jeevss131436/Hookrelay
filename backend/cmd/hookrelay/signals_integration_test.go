//go:build !windows

// Graceful-shutdown tests with real OS signals (Phase 7). They build the
// hookrelay binary and run it as a child process. POSIX only: Windows cannot
// deliver SIGTERM/SIGINT to another process, so the in-process
// TestServeGracefulShutdown covers the drain logic there.
//
// Synchronization is deterministic: an in-flight ingest is held by a table
// lock (observed in pg_stat_activity), an in-flight delivery by a receiver
// that blocks, and shutdown progress is read from the child's JSON logs.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/redis/go-redis/v9"

	"github.com/jeevss131436/Hookrelay/backend/internal/backoff"
	"github.com/jeevss131436/Hookrelay/backend/internal/dispatch"
	"github.com/jeevss131436/Hookrelay/backend/internal/endpoints"
	"github.com/jeevss131436/Hookrelay/backend/internal/ingest"
	"github.com/jeevss131436/Hookrelay/backend/internal/secrets"
	"github.com/jeevss131436/Hookrelay/backend/internal/ssrf"
	"github.com/jeevss131436/Hookrelay/backend/internal/store"
	"github.com/jeevss131436/Hookrelay/backend/internal/store/sqlcgen"
	"github.com/jeevss131436/Hookrelay/backend/internal/testutil/pgtest"
)

var (
	buildOnce sync.Once
	binPath   string
	buildErr  error
)

// hookrelayBinary builds this package once per test run.
func hookrelayBinary(t *testing.T) string {
	t.Helper()
	buildOnce.Do(func() {
		dir, err := os.MkdirTemp("", "hookrelay-signals-")
		if err != nil {
			buildErr = err
			return
		}
		binPath = filepath.Join(dir, "hookrelay")
		out, err := exec.Command("go", "build", "-o", binPath, ".").CombinedOutput()
		if err != nil {
			buildErr = &buildError{out: string(out), err: err}
		}
	})
	if buildErr != nil {
		t.Fatalf("build hookrelay: %v", buildErr)
	}
	return binPath
}

type buildError struct {
	out string
	err error
}

func (e *buildError) Error() string { return e.err.Error() + "\n" + e.out }

// child is a running hookrelay process with its log lines.
type child struct {
	t      *testing.T
	cmd    *exec.Cmd
	done   chan struct{}
	mu     sync.Mutex
	lines  []string
	notify chan struct{}
}

// signalEnv is a clean environment: nothing is inherited from the
// developer's shell except PATH/HOME, so .env values (which may point at
// Neon production) can never leak in.
func signalEnv(dbURL, redisURL, key string, extra ...string) []string {
	env := []string{
		"PATH=" + os.Getenv("PATH"), "HOME=" + os.Getenv("HOME"),
		"DATABASE_URL=" + dbURL, "DATABASE_URL_UNPOOLED=" + dbURL, "REDIS_URL=" + redisURL,
		"HOOKRELAY_ENV=test", "HOOKRELAY_ALLOW_PRIVATE_TARGETS=true", "HOOKRELAY_LOG_LEVEL=info",
		"HOOKRELAY_ENCRYPTION_KEY=" + key, "HOOKRELAY_SHUTDOWN_TIMEOUT=20s",
	}
	return append(env, extra...)
}

func startChild(t *testing.T, env []string, args ...string) *child {
	t.Helper()
	cmd := exec.Command(hookrelayBinary(t), args...)
	cmd.Env = env
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	cmd.Stderr = cmd.Stdout
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	c := &child{t: t, cmd: cmd, done: make(chan struct{}), notify: make(chan struct{}, 1)}
	go func() {
		sc := bufio.NewScanner(stdout)
		for sc.Scan() {
			c.mu.Lock()
			c.lines = append(c.lines, sc.Text())
			c.mu.Unlock()
			select {
			case c.notify <- struct{}{}:
			default:
			}
		}
		_ = cmd.Wait()
		close(c.done)
	}()
	t.Cleanup(func() {
		if !c.exited() {
			_ = cmd.Process.Kill()
			<-c.done
		}
		if t.Failed() {
			t.Logf("child logs:\n%s", c.logs())
		}
	})
	return c
}

func (c *child) exited() bool {
	select {
	case <-c.done:
		return true
	default:
		return false
	}
}

func (c *child) logs() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return strings.Join(c.lines, "\n")
}

// waitLog waits for a JSON log line whose msg contains want.
func (c *child) waitLog(want string, timeout time.Duration) {
	c.t.Helper()
	deadline := time.After(timeout)
	for {
		c.mu.Lock()
		for _, l := range c.lines {
			var rec struct{ Msg string }
			if json.Unmarshal([]byte(l), &rec) == nil && strings.Contains(rec.Msg, want) {
				c.mu.Unlock()
				return
			}
		}
		c.mu.Unlock()
		select {
		case <-c.notify:
		case <-c.done:
			c.t.Fatalf("process exited before logging %q", want)
		case <-deadline:
			c.t.Fatalf("timed out waiting for log %q", want)
		}
	}
}

func (c *child) signal(sig syscall.Signal) {
	c.t.Helper()
	if err := c.cmd.Process.Signal(sig); err != nil {
		c.t.Fatalf("signal %v: %v", sig, err)
	}
}

// waitExit waits for the process to exit and returns its state.
func (c *child) waitExit(timeout time.Duration) *os.ProcessState {
	c.t.Helper()
	select {
	case <-c.done:
		return c.cmd.ProcessState
	case <-time.After(timeout):
		c.t.Fatalf("process did not exit within %s", timeout)
		return nil
	}
}

func freeAddr(t *testing.T) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	return ln.Addr().String()
}

// isolatedRedis returns TEST_REDIS_URL pointed at its own DB index, flushed,
// so the child's worker cannot take tasks enqueued by other test packages.
func isolatedRedis(t *testing.T, dbIndex int) string {
	t.Helper()
	raw := os.Getenv("TEST_REDIS_URL")
	if raw == "" {
		t.Skip("TEST_REDIS_URL not set; skipping signal integration test")
	}
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatalf("TEST_REDIS_URL: %v", err)
	}
	u.Path = "/" + strconv.Itoa(dbIndex)
	opts, err := redis.ParseURL(u.String())
	if err != nil {
		t.Fatal(err)
	}
	rdb := redis.NewClient(opts)
	defer rdb.Close()
	if err := rdb.FlushDB(context.Background()).Err(); err != nil {
		t.Fatalf("flush redis db %d: %v", dbIndex, err)
	}
	return u.String()
}

// waitUntil polls cond (a state check, not a sleep-and-hope) until it holds.
func waitUntil(t *testing.T, timeout time.Duration, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for !cond() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(25 * time.Millisecond)
	}
}

func count(t *testing.T, db pgtest.DB, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := db.Pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return n
}

// apiFixture starts `hookrelay api` on a fresh database with one project key
// and one endpoint, and holds a lock that blocks the ingest fan-out.
type apiFixture struct {
	db     pgtest.DB
	child  *child
	addr   string
	key    string
	unlock func()
}

func startAPIWithBlockedIngest(t *testing.T) *apiFixture {
	t.Helper()
	db := pgtest.NewMigrated(t)
	redisURL := isolatedRedis(t, 11)
	ctx := context.Background()
	st := store.New(db.Pool)
	p, err := st.CreateProject(ctx, "signals")
	if err != nil {
		t.Fatal(err)
	}
	k := secrets.GenerateAPIKey()
	if _, keyErr := st.CreateAPIKey(ctx, sqlcgen.CreateAPIKeyParams{ProjectID: p.ID, Name: "t", Prefix: k.Prefix, KeyHash: k.Hash}); keyErr != nil {
		t.Fatal(keyErr)
	}
	addr := freeAddr(t)
	c := startChild(t, signalEnv(db.URL, redisURL, secrets.GenerateKey().Base64(), "HOOKRELAY_HTTP_ADDR="+addr), "api")
	waitUntil(t, 30*time.Second, "api /healthz", func() bool {
		resp, getErr := http.Get("http://" + addr + "/healthz")
		if getErr != nil {
			return false
		}
		_ = resp.Body.Close()
		return resp.StatusCode == 200
	})

	lockTx, err := db.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := lockTx.Exec(ctx, `LOCK TABLE events IN EXCLUSIVE MODE`); err != nil {
		t.Fatal(err)
	}
	var once sync.Once
	unlock := func() { once.Do(func() { _ = lockTx.Rollback(ctx) }) }
	t.Cleanup(unlock)
	return &apiFixture{db: db, child: c, addr: addr, key: k.Plaintext, unlock: unlock}
}

type ingestResult struct {
	status int
	err    error
}

// ingestInFlight starts an ingest request and returns once it is blocked
// inside its transaction (waiting on the events lock).
func (f *apiFixture) ingestInFlight(t *testing.T) <-chan ingestResult {
	t.Helper()
	res := make(chan ingestResult, 1)
	go func() {
		req, _ := http.NewRequest(http.MethodPost, "http://"+f.addr+"/v1/events",
			strings.NewReader(`{"event_type":"order.paid","payload":{"n":1}}`))
		req.Header.Set("Authorization", "Bearer "+f.key)
		req.Header.Set("Content-Type", "application/json")
		resp, err := (&http.Client{Timeout: 60 * time.Second}).Do(req)
		if err != nil {
			res <- ingestResult{err: err}
			return
		}
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
		res <- ingestResult{status: resp.StatusCode}
	}()
	waitUntil(t, 15*time.Second, "ingest blocked on the events lock", func() bool {
		return count(t, f.db, `SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
			AND application_name = 'hookrelay-api' AND wait_event_type = 'Lock'`) > 0
	})
	return res
}

// refusesConnections reports whether nothing accepts on addr any more.
func refusesConnections(addr string) bool {
	c, err := net.DialTimeout("tcp", addr, 200*time.Millisecond)
	if err != nil {
		return true
	}
	_ = c.Close()
	return false
}

// SIGTERM: the API stops accepting connections at once, lets the in-flight
// ingest finish (202, committed) and exits 0.
func TestAPISIGTERMDrainsInFlightRequest(t *testing.T) {
	f := startAPIWithBlockedIngest(t)
	res := f.ingestInFlight(t)

	f.child.signal(syscall.SIGTERM)
	f.child.waitLog("shutting down", 10*time.Second)
	waitUntil(t, 10*time.Second, "listener closed", func() bool { return refusesConnections(f.addr) })
	if f.child.exited() {
		t.Fatal("api exited while a request was still in flight")
	}

	f.unlock() // let the in-flight transaction proceed
	r := <-res
	if r.err != nil || r.status != http.StatusAccepted {
		t.Fatalf("in-flight ingest = %d, %v; want 202", r.status, r.err)
	}
	st := f.child.waitExit(25 * time.Second)
	if !st.Success() {
		t.Fatalf("api exit: %v\n%s", st, f.child.logs())
	}
	f.child.waitLog("exited cleanly", time.Second)
	if n := count(t, f.db, `SELECT count(*) FROM events`); n != 1 {
		t.Fatalf("events = %d, want the drained request's event", n)
	}
}

// A second signal during the drain kills the process at once. The in-flight
// request gets no 202, and its uncommitted transaction leaves nothing behind.
func TestAPISecondSignalForcesExit(t *testing.T) {
	f := startAPIWithBlockedIngest(t)
	res := f.ingestInFlight(t)

	f.child.signal(syscall.SIGTERM)
	f.child.waitLog("shutting down", 10*time.Second)
	f.child.signal(syscall.SIGINT)
	st := f.child.waitExit(5 * time.Second) // well inside the 20s shutdown window
	if st.ExitCode() != 128+int(syscall.SIGINT) {
		t.Fatalf("second signal: exit %v; want the forced-exit status 130", st)
	}
	f.child.waitLog("forcing exit", time.Second)
	r := <-res
	if r.err == nil && r.status == http.StatusAccepted {
		t.Fatal("killed API answered 202")
	}
	f.unlock()
	waitUntil(t, 15*time.Second, "server-side cleanup of the killed connection", func() bool {
		return count(t, f.db, `SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
			AND application_name = 'hookrelay-api'`) == 0
	})
	if n := count(t, f.db, `SELECT count(*) FROM events`); n != 0 {
		t.Fatalf("events = %d; the interrupted ingest must not be committed", n)
	}
}

// workerFixture starts `hookrelay worker` with one delivery whose receiver
// blocks until released.
type workerFixture struct {
	pg       pgtest.DB
	child    *child
	delivery pgtype.UUID
	project  pgtype.UUID
	arrived  chan struct{}
	release  func()
	hits     *int32Counter
}

type int32Counter struct {
	mu sync.Mutex
	n  int
}

func (c *int32Counter) inc() {
	c.mu.Lock()
	c.n++
	c.mu.Unlock()
}

func (c *int32Counter) get() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.n
}

func startWorkerWithBlockedDelivery(t *testing.T, redisDB int) *workerFixture {
	t.Helper()
	pg := pgtest.NewMigrated(t)
	redisURL := isolatedRedis(t, redisDB)
	ctx := context.Background()
	key := secrets.GenerateKey()
	cipher, err := secrets.NewCipher(key)
	if err != nil {
		t.Fatal(err)
	}

	arrived := make(chan struct{})
	gate := make(chan struct{})
	var releaseOnce, arriveOnce sync.Once
	hits := &int32Counter{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		hits.inc()
		arriveOnce.Do(func() { close(arrived) })
		select {
		case <-gate:
		case <-r.Context().Done():
			return
		}
		w.WriteHeader(200)
	}))
	release := func() { releaseOnce.Do(func() { close(gate) }) }
	t.Cleanup(srv.Close)
	t.Cleanup(release)

	st := store.New(pg.Pool)
	p, err := st.CreateProject(ctx, "signals")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, epErr := endpoints.NewService(st, cipher, ssrf.Policy{AllowPrivate: true}).
		Create(ctx, p.ID, endpoints.CreateParams{URL: srv.URL + "/hook"}); epErr != nil {
		t.Fatal(epErr)
	}
	r, err := ingest.NewService(st).Ingest(ctx, p.ID, ingest.Request{EventType: "order.paid", Payload: []byte(`{"n":1}`)})
	if err != nil || r.DeliveriesCreated != 1 {
		t.Fatalf("ingest: %+v %v", r, err)
	}
	var id pgtype.UUID
	if err := pg.Pool.QueryRow(ctx, `SELECT id FROM deliveries WHERE event_id = $1`, r.EventID).Scan(&id); err != nil {
		t.Fatal(err)
	}

	c := startChild(t, signalEnv(pg.URL, redisURL, key.Base64(),
		"HOOKRELAY_DELIVERY_HTTP_TIMEOUT=5s", "HOOKRELAY_TASK_TIMEOUT=6s", "HOOKRELAY_DELIVERY_LEASE=8s"), "worker")
	select {
	case <-arrived:
	case <-c.done:
		t.Fatalf("worker exited before delivering:\n%s", c.logs())
	case <-time.After(30 * time.Second):
		t.Fatalf("delivery never reached the receiver:\n%s", c.logs())
	}
	return &workerFixture{pg: pg, child: c, delivery: id, project: p.ID, arrived: arrived, release: release, hits: hits}
}

func (f *workerFixture) status(t *testing.T) (string, int) {
	t.Helper()
	var s string
	var n int
	if err := f.pg.Pool.QueryRow(context.Background(), `SELECT status::text, attempt_count FROM deliveries WHERE id = $1`,
		f.delivery).Scan(&s, &n); err != nil {
		t.Fatal(err)
	}
	return s, n
}

// SIGTERM: the worker stops dispatching, lets the in-flight delivery finish
// and record its result, and exits 0.
func TestWorkerSIGTERMFinishesInFlightDelivery(t *testing.T) {
	f := startWorkerWithBlockedDelivery(t, 12)
	if s, _ := f.status(t); s != "in_flight" {
		t.Fatalf("status while sending = %s", s)
	}

	f.child.signal(syscall.SIGTERM)
	f.child.waitLog("shutting down", 10*time.Second)
	if f.child.exited() {
		t.Fatal("worker exited with a delivery in flight")
	}
	f.release()
	st := f.child.waitExit(25 * time.Second)
	if !st.Success() {
		t.Fatalf("worker exit: %v", st)
	}
	if s, n := f.status(t); s != "succeeded" || n != 1 {
		t.Fatalf("after graceful shutdown: %s attempt %d; want succeeded after 1 attempt", s, n)
	}
	if f.hits.get() != 1 {
		t.Fatalf("receiver hits = %d", f.hits.get())
	}
}

// A second signal kills the worker mid-delivery. The delivery is left
// in_flight under its lease, and the reaper recovers it: nothing is lost.
func TestWorkerSecondSignalLeavesRecoverableDelivery(t *testing.T) {
	f := startWorkerWithBlockedDelivery(t, 13)

	f.child.signal(syscall.SIGTERM)
	f.child.waitLog("shutting down", 10*time.Second)
	f.child.signal(syscall.SIGTERM)
	st := f.child.waitExit(5 * time.Second)
	if st.ExitCode() != 128+int(syscall.SIGTERM) {
		t.Fatalf("second signal: exit %v; want the forced-exit status 143", st)
	}
	f.child.waitLog("forcing exit", time.Second)
	if s, n := f.status(t); s != "in_flight" || n != 1 {
		t.Fatalf("after forced exit: %s attempt %d; want in_flight (claimed, unrecorded)", s, n)
	}

	reaper := dispatch.NewReaper(store.New(f.pg.Pool), dispatch.ReaperOptions{Backoff: backoff.New(time.Second, time.Second)},
		slog.New(slog.DiscardHandler))
	waitUntil(t, 20*time.Second, "lease expiry and reaper recovery", func() bool {
		if _, err := reaper.RunOnce(context.Background()); err != nil {
			t.Fatalf("reaper: %v", err)
		}
		s, _ := f.status(t)
		return s == "scheduled"
	})
	var kind string
	if err := f.pg.Pool.QueryRow(context.Background(),
		`SELECT error_kind FROM delivery_attempts WHERE delivery_id = $1`, f.delivery).Scan(&kind); err != nil || kind != "worker_lost" {
		t.Fatalf("recovered attempt: %q, %v; want worker_lost", kind, err)
	}
	if strings.Contains(f.child.logs(), "exited cleanly") {
		t.Fatal("a forced exit must not log a clean exit")
	}
}
