package pgtest

import (
	"context"
	"errors"
	"net"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// ErrOutage is returned by the fault dialer while the database is "down".
var ErrOutage = errors.New("pgtest: simulated database outage")

// Faults simulates a database outage at the network level for one pool: Cut
// closes every open connection (in-flight queries fail with a broken
// connection, like a crashed server or a dropped network path) and makes new
// dials fail until Restore. The database itself is untouched; only this
// pool's TCP connections are affected, so TLS, auth and server behavior stay
// real (it works the same against local Postgres and a Neon test branch).
type Faults struct {
	mu    sync.Mutex
	down  bool
	conns map[net.Conn]struct{}
	dials int
}

// NewFaultyPool returns a pool for db whose connections go through a Faults.
func NewFaultyPool(t testing.TB, db DB, maxConns int32) (*pgxpool.Pool, *Faults) {
	t.Helper()
	cfg, err := pgxpool.ParseConfig(db.URL)
	if err != nil {
		t.Fatal(err)
	}
	if maxConns > 0 {
		cfg.MaxConns = maxConns
	}
	f := &Faults{conns: map[net.Conn]struct{}{}}
	dialer := &net.Dialer{}
	cfg.ConnConfig.DialFunc = func(ctx context.Context, network, addr string) (net.Conn, error) {
		f.mu.Lock()
		down := f.down
		f.mu.Unlock()
		if down {
			return nil, ErrOutage
		}
		c, dialErr := dialer.DialContext(ctx, network, addr)
		if dialErr != nil {
			return nil, dialErr
		}
		f.mu.Lock()
		defer f.mu.Unlock()
		if f.down { // cut while dialing
			_ = c.Close()
			return nil, ErrOutage
		}
		f.dials++
		tc := &trackedConn{Conn: c, f: f}
		f.conns[tc] = struct{}{}
		return tc, nil
	}
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool, f
}

// Cut drops every connection and refuses new ones.
func (f *Faults) Cut() {
	f.mu.Lock()
	f.down = true
	conns := make([]net.Conn, 0, len(f.conns))
	for c := range f.conns {
		conns = append(conns, c)
	}
	f.mu.Unlock()
	for _, c := range conns {
		_ = c.Close()
	}
}

// Restore lets new connections through again.
func (f *Faults) Restore() {
	f.mu.Lock()
	f.down = false
	f.mu.Unlock()
}

// Dials reports how many connections were opened (to check reconnection).
func (f *Faults) Dials() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.dials
}

type trackedConn struct {
	net.Conn
	f    *Faults
	once sync.Once
}

func (c *trackedConn) Close() error {
	c.once.Do(func() {
		c.f.mu.Lock()
		delete(c.f.conns, c)
		c.f.mu.Unlock()
	})
	return c.Conn.Close()
}
