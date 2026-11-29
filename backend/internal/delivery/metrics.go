package delivery

import (
	"time"

	"github.com/jeevss131436/Hookrelay/backend/internal/metrics"
)

// Metrics instruments the delivery handler. A nil *Metrics records nothing.
type Metrics struct {
	tasks     *metrics.CounterVec
	http      *metrics.Histogram
	queueWait *metrics.Histogram
	task      *metrics.Histogram
}

// NewMetrics registers the delivery metrics on reg.
func NewMetrics(reg *metrics.Registry) *Metrics {
	return &Metrics{
		tasks: reg.NewCounterVec("hookrelay_delivery_tasks_total",
			"Delivery tasks processed, by outcome (succeeded, scheduled, dead, fenced_out, skipped, cancelled, error).", "outcome"),
		http: reg.NewHistogram("hookrelay_delivery_http_seconds",
			"Outbound webhook request duration (request sent to response, timeout or error), by result.",
			metrics.DurationBuckets, "result"),
		queueWait: reg.NewHistogram("hookrelay_delivery_queue_wait_seconds",
			"Time from dispatch to claim (Redis queue wait and pickup), measured on the database clock.",
			metrics.DurationBuckets),
		task: reg.NewHistogram("hookrelay_delivery_task_seconds",
			"Whole delivery task in the worker: claim, send and record.", metrics.DurationBuckets),
	}
}

func (m *Metrics) outcome(o string) {
	if m != nil {
		m.tasks.Inc(o)
	}
}

func (m *Metrics) sent(res Result) {
	if m == nil {
		return
	}
	result := "success"
	if !res.Success() {
		result = res.ErrorKind
	}
	m.http.ObserveDuration(res.Duration, result)
}

func (m *Metrics) waited(ms int64) {
	if m != nil {
		m.queueWait.Observe(float64(ms) / 1000)
	}
}

func (m *Metrics) took(d time.Duration) {
	if m != nil {
		m.task.ObserveDuration(d)
	}
}
