// Package store is the data-access layer: a pgx connection pool, transaction
// management, and the sqlc-generated queries in store/sqlcgen.
//
// Hand-written SQL lives in backend/db/queries and backend/db/migrations;
// never edit sqlcgen directly (regenerate with `make sqlc`).
package store

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jeevss131436/Hookrelay/backend/internal/store/sqlcgen"
)

// NewPool creates a pgx connection pool. It does not connect eagerly, so
// callers decide whether an unreachable database is fatal (admin, migrate)
// or a readiness condition (api).
//
// Neon: application traffic uses the pooled DATABASE_URL (PgBouncer in
// transaction mode, which supports pgx's protocol-level prepared statements).
// Anything needing session state (migrations' advisory lock, LISTEN/NOTIFY,
// SET) must use the direct DATABASE_URL_UNPOOLED. If a pooler ever rejects
// prepared statements, append default_query_exec_mode=exec to the URL.
func NewPool(ctx context.Context, databaseURL string) (*pgxpool.Pool, error) {
	return NewPoolWithOptions(ctx, databaseURL, PoolOptions{})
}

// PoolOptions size a pool. Precedence for the connection cap: MaxConns, then
// pool_max_conns in the URL, then DefaultMaxConns, then pgx's default
// (max(4, NumCPU)).
type PoolOptions struct {
	MaxConns        int    // HOOKRELAY_DB_MAX_CONNS (0 = not set)
	DefaultMaxConns int    // the role's default (0 = pgx default)
	ApplicationName string // shows in pg_stat_activity, e.g. "hookrelay-worker"
}

// NewPoolWithOptions creates a pool sized by opts (see NewPool).
func NewPoolWithOptions(ctx context.Context, databaseURL string, opts PoolOptions) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		// pgx parse errors can echo the connection string; don't wrap them.
		return nil, fmt.Errorf("parse database url: invalid connection settings")
	}
	if _, ok := cfg.ConnConfig.RuntimeParams["application_name"]; !ok {
		name := opts.ApplicationName
		if name == "" {
			name = "hookrelay"
		}
		cfg.ConnConfig.RuntimeParams["application_name"] = name
	}
	switch {
	case opts.MaxConns > 0:
		cfg.MaxConns = int32(opts.MaxConns) //nolint:gosec // validated 1..1000
	case strings.Contains(databaseURL, "pool_max_conns="):
		// keep the URL's explicit setting
	case opts.DefaultMaxConns > 0:
		cfg.MaxConns = int32(opts.DefaultMaxConns) //nolint:gosec // small constant
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("create postgres pool: %w", err)
	}
	return pool, nil
}

// Store bundles the pool with the generated queries. Query methods called
// directly on a Store run outside any transaction; use InTx for operations
// that must succeed or fail together.
type Store struct {
	*sqlcgen.Queries
	pool *pgxpool.Pool
}

// New returns a Store backed by pool.
func New(pool *pgxpool.Pool) *Store {
	return &Store{Queries: sqlcgen.New(pool), pool: pool}
}

// Pool exposes the underlying pool (for health checks and migrations).
func (s *Store) Pool() *pgxpool.Pool { return s.pool }

// InTx runs fn in a single transaction (READ COMMITTED). The transaction is
// committed if fn returns nil and rolled back if fn returns an error or
// panics (the panic is re-raised).
//
// fn must not perform network I/O other than database calls. In particular,
// never make outbound HTTP requests inside a transaction (CLAUDE.md
// invariant 5).
func (s *Store) InTx(ctx context.Context, fn func(q *sqlcgen.Queries) error) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		return fn(s.WithTx(tx))
	})
}

// InSnapshot runs fn in a READ ONLY, REPEATABLE READ transaction, so several
// read queries see one consistent snapshot (used by GET /v1/stats).
func (s *Store) InSnapshot(ctx context.Context, fn func(q *sqlcgen.Queries) error) error {
	opts := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	return pgx.BeginTxFunc(ctx, s.pool, opts, func(tx pgx.Tx) error {
		return fn(s.WithTx(tx))
	})
}
