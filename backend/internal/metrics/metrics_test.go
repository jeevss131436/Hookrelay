package metrics

import (
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestExpositionFormat(t *testing.T) {
	r := New()
	c := r.NewCounterVec("hr_things_total", "Things.", "kind")
	c.Inc("a")
	c.Add(2, "b")
	c.Inc("a")
	r.NewGaugeFunc("hr_level", "Level.", func() []Sample { return []Sample{{Labels: []string{"pool", "x"}, Value: 3}} })
	h := r.NewHistogram("hr_wait_seconds", "Wait.", []float64{0.1, 1}, "op")
	h.ObserveDuration(50*time.Millisecond, "q")
	h.Observe(0.5, "q")
	h.Observe(5, "q")

	rec := httptest.NewRecorder()
	r.Handler().ServeHTTP(rec, httptest.NewRequest("GET", "/metrics", nil))
	got := rec.Body.String()
	for _, want := range []string{
		"# TYPE hr_things_total counter",
		`hr_things_total{kind="a"} 2`,
		`hr_things_total{kind="b"} 2`,
		"# TYPE hr_level gauge",
		`hr_level{pool="x"} 3`,
		"# TYPE hr_wait_seconds histogram",
		`hr_wait_seconds_bucket{op="q",le="0.1"} 1`,
		`hr_wait_seconds_bucket{op="q",le="1"} 2`,
		`hr_wait_seconds_bucket{op="q",le="+Inf"} 3`,
		`hr_wait_seconds_sum{op="q"} 5.55`,
		`hr_wait_seconds_count{op="q"} 3`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in:\n%s", want, got)
		}
	}
	if !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/plain; version=0.0.4") {
		t.Errorf("content type %q", rec.Header().Get("Content-Type"))
	}
	// Sorted by metric name.
	if strings.Index(got, "hr_level") > strings.Index(got, "hr_things_total") {
		t.Error("metrics not sorted by name")
	}
}

func TestNilSafe(t *testing.T) {
	var c *CounterVec
	var h *Histogram
	var r *Registry
	c.Inc("x")
	h.Observe(1)
	r.Write(nil)
	// Metrics built without a registry work and are simply not exported.
	New2 := (*Registry)(nil).NewCounterVec("x", "y")
	New2.Inc()
}

func TestLabelEscaping(t *testing.T) {
	if got := labelString([]string{"route", `a"b\c` + "\n"}); got != `{route="a\"b\\c\n"}` {
		t.Fatalf("got %s", got)
	}
}

func TestConcurrentUse(t *testing.T) {
	r := New()
	c := r.NewCounterVec("hr_c_total", "c", "k")
	h := r.NewHistogram("hr_h_seconds", "h", DurationBuckets)
	var wg sync.WaitGroup
	for i := 0; i < 32; i++ {
		wg.Go(func() {
			for j := 0; j < 1000; j++ {
				c.Inc("x")
				h.Observe(0.01)
			}
		})
	}
	wg.Wait()
	var b strings.Builder
	r.Write(&b)
	if !strings.Contains(b.String(), `hr_c_total{k="x"} 32000`) || !strings.Contains(b.String(), "hr_h_seconds_count 32000") {
		t.Fatalf("lost updates:\n%s", b.String())
	}
}
