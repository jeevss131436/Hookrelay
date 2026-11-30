package main

import (
	"context"
	"log/slog"
	"time"

	"github.com/hibiken/asynq"
	"github.com/redis/go-redis/v9"

	"github.com/jeevss131436/Hookrelay/backend/internal/config"
	"github.com/jeevss131436/Hookrelay/backend/internal/metrics"
	"github.com/jeevss131436/Hookrelay/backend/internal/store"
)

// Connection pool defaults per role, used when HOOKRELAY_DB_MAX_CONNS is not
// set (see docs/BENCHMARKS.md, "Connection pools", for what was
// and was not measured; 12 is a neutral default).
const apiDefaultMaxConns = 12

// workerDefaultMaxConns sizes the worker pool from what the process runs.
// Delivery handlers hold a connection only for their claim and record
// transactions, never during the HTTP call.
func workerDefaultMaxConns(cfg *config.Config, r roles) int {
	n := 2 // dispatcher + reaper
	if r.handlers {
		n += max(4, cfg.WorkerConcurrency/4)
	}
	return n
}

const gaugeTimeout = 2 * time.Second

// registerBacklogMetrics exports the delivery backlog as seen by Postgres.
func registerBacklogMetrics(reg *metrics.Registry, st *store.Store, log *slog.Logger) {
	reg.NewGaugeFunc("hookrelay_deliveries_due",
		"Deliveries due for dispatch but not yet handed to Redis (dispatcher backlog).",
		func() []metrics.Sample {
			ctx, cancel := context.WithTimeout(context.Background(), gaugeTimeout)
			defer cancel()
			n, err := st.CountDueDeliveries(ctx)
			if err != nil {
				log.Debug("backlog gauge failed", slog.String("error", err.Error()))
				return nil
			}
			return []metrics.Sample{{Value: float64(n)}}
		})
	reg.NewGaugeFunc("hookrelay_deliveries_dispatched",
		"Deliveries currently queued in Redis or in flight in a worker, by status.",
		func() []metrics.Sample {
			ctx, cancel := context.WithTimeout(context.Background(), gaugeTimeout)
			defer cancel()
			rows, err := st.CountDispatchedDeliveries(ctx)
			if err != nil {
				return nil
			}
			out := []metrics.Sample{{Labels: []string{"status", "queued"}}, {Labels: []string{"status", "in_flight"}}}
			for _, r := range rows {
				for i := range out {
					if out[i].Labels[1] == r.Status {
						out[i].Value = float64(r.N)
					}
				}
			}
			return out
		})
}

// registerQueueMetrics exports the Asynq queue as seen by Redis.
func registerQueueMetrics(reg *metrics.Registry, rdb *redis.Client) {
	insp := asynq.NewInspectorFromRedisClient(rdb)
	reg.NewGaugeFunc("hookrelay_queue_tasks", "Tasks in the Asynq delivery queue, by state.", func() []metrics.Sample {
		info, err := insp.GetQueueInfo("default")
		if err != nil {
			return nil // queue not created yet, or Redis down
		}
		return []metrics.Sample{
			{Labels: []string{"state", "pending"}, Value: float64(info.Pending)},
			{Labels: []string{"state", "active"}, Value: float64(info.Active)},
			{Labels: []string{"state", "archived"}, Value: float64(info.Archived)},
		}
	})
	reg.NewGaugeFunc("hookrelay_queue_latency_seconds", "Age of the oldest pending task in the Asynq queue.", func() []metrics.Sample {
		info, err := insp.GetQueueInfo("default")
		if err != nil {
			return nil
		}
		return []metrics.Sample{{Value: info.Latency.Seconds()}}
	})
}
