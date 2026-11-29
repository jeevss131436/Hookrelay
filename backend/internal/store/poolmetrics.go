package store

import (
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jeevss131436/Hookrelay/backend/internal/metrics"
)

// RegisterPoolMetrics exports pool statistics, read from pgxpool at scrape
// time. A rising hookrelay_db_pool_empty_acquires_total (callers had to wait
// for a connection) together with acquire wait time means the pool is the
// bottleneck; idle connections near max mean it is oversized.
func RegisterPoolMetrics(reg *metrics.Registry, pool *pgxpool.Pool) {
	gauge := func(name, help string, f func(*pgxpool.Stat) float64) {
		reg.NewGaugeFunc(name, help, func() []metrics.Sample { return []metrics.Sample{{Value: f(pool.Stat())}} })
	}
	counter := func(name, help string, f func(*pgxpool.Stat) float64) {
		reg.NewCounterFunc(name, help, func() []metrics.Sample { return []metrics.Sample{{Value: f(pool.Stat())}} })
	}
	gauge("hookrelay_db_pool_max_conns", "Configured maximum pool size.", func(s *pgxpool.Stat) float64 { return float64(s.MaxConns()) })
	gauge("hookrelay_db_pool_total_conns", "Open connections.", func(s *pgxpool.Stat) float64 { return float64(s.TotalConns()) })
	gauge("hookrelay_db_pool_acquired_conns", "Connections in use.", func(s *pgxpool.Stat) float64 { return float64(s.AcquiredConns()) })
	gauge("hookrelay_db_pool_idle_conns", "Idle connections.", func(s *pgxpool.Stat) float64 { return float64(s.IdleConns()) })
	counter("hookrelay_db_pool_acquires_total", "Successful connection acquisitions.",
		func(s *pgxpool.Stat) float64 { return float64(s.AcquireCount()) })
	counter("hookrelay_db_pool_empty_acquires_total",
		"Acquisitions that had to wait because no idle connection was available.",
		func(s *pgxpool.Stat) float64 { return float64(s.EmptyAcquireCount()) })
	counter("hookrelay_db_pool_acquire_wait_seconds_total", "Total time spent acquiring connections.",
		func(s *pgxpool.Stat) float64 { return s.AcquireDuration().Seconds() })
	counter("hookrelay_db_pool_canceled_acquires_total", "Acquisitions canceled (context done) while waiting.",
		func(s *pgxpool.Stat) float64 { return float64(s.CanceledAcquireCount()) })
}
