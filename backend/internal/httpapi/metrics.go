package httpapi

import (
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/jeevss131436/Hookrelay/backend/internal/metrics"
)

// HTTPMetrics instruments the API router.
type HTTPMetrics struct {
	requests *metrics.CounterVec
	duration *metrics.Histogram
}

// NewHTTPMetrics registers the HTTP metrics on reg.
func NewHTTPMetrics(reg *metrics.Registry) *HTTPMetrics {
	return &HTTPMetrics{
		requests: reg.NewCounterVec("hookrelay_http_requests_total",
			"API requests by route pattern, method and status code.", "route", "method", "code"),
		duration: reg.NewHistogram("hookrelay_http_request_seconds",
			"API request duration by route pattern and method.", metrics.DurationBuckets, "route", "method"),
	}
}

// Middleware records every request. Labels use the chi route pattern
// ("/v1/deliveries/{id}"), never the raw path, so IDs never become labels.
func (m *HTTPMetrics) Middleware(next http.Handler) http.Handler {
	if m == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		route := "unmatched"
		if rc := chi.RouteContext(r.Context()); rc != nil && rc.RoutePattern() != "" {
			route = rc.RoutePattern()
		}
		status := ww.Status()
		if status == 0 {
			status = http.StatusOK
		}
		m.requests.Inc(route, r.Method, strconv.Itoa(status))
		m.duration.ObserveDuration(time.Since(start), route, r.Method)
	})
}

// IngestMetrics counts ingestion results.
type IngestMetrics struct {
	events     *metrics.CounterVec
	deliveries *metrics.CounterVec
}

// NewIngestMetrics registers the ingestion metrics on reg.
func NewIngestMetrics(reg *metrics.Registry) *IngestMetrics {
	return &IngestMetrics{
		events: reg.NewCounterVec("hookrelay_events_ingested_total",
			"POST /v1/events results: accepted (202, committed), replayed (200), rejected (4xx), error (5xx).", "result"),
		deliveries: reg.NewCounterVec("hookrelay_deliveries_created_total", "Deliveries created by fan-out at ingest."),
	}
}

func (m *IngestMetrics) result(r string, deliveries int64) {
	if m == nil {
		return
	}
	m.events.Inc(r)
	if deliveries > 0 {
		m.deliveries.Add(uint64(deliveries))
	}
}
