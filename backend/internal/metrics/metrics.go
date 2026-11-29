// Package metrics is HookRelay's lightweight instrumentation: counters,
// gauges and fixed-bucket histograms, rendered in the Prometheus text
// exposition format (0.0.4) on an optional listener (HOOKRELAY_METRICS_ADDR).
//
// It deliberately has no dependencies: any Prometheus-compatible scraper can
// read it, `curl` is enough for an operator, and nothing is pushed anywhere.
// Labels are low-cardinality only (outcomes, routes, kinds); never IDs.
//
// Every method is safe on a nil receiver, so components can be built without
// metrics (tests) and call them unconditionally.
package metrics

import (
	"fmt"
	"io"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Registry holds every metric of one process.
type Registry struct {
	mu      sync.Mutex
	metrics []metric
	names   map[string]bool
}

// New returns an empty registry.
func New() *Registry { return &Registry{names: map[string]bool{}} }

type metric interface {
	name() string
	write(w io.Writer)
}

func (r *Registry) register(m metric) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.names[m.name()] {
		panic("metrics: duplicate metric " + m.name())
	}
	r.names[m.name()] = true
	r.metrics = append(r.metrics, m)
}

// Write renders every metric in the Prometheus text format, sorted by name.
func (r *Registry) Write(w io.Writer) {
	if r == nil {
		return
	}
	r.mu.Lock()
	ms := append([]metric(nil), r.metrics...)
	r.mu.Unlock()
	sort.Slice(ms, func(i, j int) bool { return ms[i].name() < ms[j].name() })
	for _, m := range ms {
		m.write(w)
	}
}

// Handler serves the registry at any path (mount it on /metrics).
func (r *Registry) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
		r.Write(w)
	})
}

func header(w io.Writer, name, help, typ string) {
	fmt.Fprintf(w, "# HELP %s %s\n# TYPE %s %s\n", name, help, name, typ)
}

// labelString renders {k="v",...} for pairs (k1, v1, k2, v2...).
func labelString(pairs []string) string {
	if len(pairs) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteByte('{')
	for i := 0; i+1 < len(pairs); i += 2 {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(pairs[i])
		b.WriteString(`="`)
		b.WriteString(strings.NewReplacer(`\`, `\\`, `"`, `\"`, "\n", `\n`).Replace(pairs[i+1]))
		b.WriteByte('"')
	}
	b.WriteByte('}')
	return b.String()
}

func formatFloat(v float64) string {
	switch {
	case math.IsInf(v, 1):
		return "+Inf"
	case math.IsInf(v, -1):
		return "-Inf"
	}
	return strconv.FormatFloat(v, 'g', -1, 64)
}

// ---- counters ----

// CounterVec is a monotonically increasing count per label set.
type CounterVec struct {
	nm, help string
	labels   []string
	mu       sync.Mutex
	values   map[string]*atomic.Uint64 // key: rendered label string
}

// NewCounterVec registers a counter with the given label names.
func (r *Registry) NewCounterVec(name, help string, labels ...string) *CounterVec {
	c := &CounterVec{nm: name, help: help, labels: labels, values: map[string]*atomic.Uint64{}}
	if r != nil {
		r.register(c)
	}
	return c
}

func (c *CounterVec) name() string { return c.nm }

// Add increments the counter for the label values (in label-name order).
func (c *CounterVec) Add(n uint64, labelValues ...string) {
	if c == nil {
		return
	}
	c.counter(labelValues).Add(n)
}

// Inc adds 1.
func (c *CounterVec) Inc(labelValues ...string) { c.Add(1, labelValues...) }

func (c *CounterVec) counter(labelValues []string) *atomic.Uint64 {
	pairs := make([]string, 0, 2*len(c.labels))
	for i, l := range c.labels {
		v := ""
		if i < len(labelValues) {
			v = labelValues[i]
		}
		pairs = append(pairs, l, v)
	}
	key := labelString(pairs)
	c.mu.Lock()
	defer c.mu.Unlock()
	v, ok := c.values[key]
	if !ok {
		v = &atomic.Uint64{}
		c.values[key] = v
	}
	return v
}

func (c *CounterVec) write(w io.Writer) {
	header(w, c.nm, c.help, "counter")
	c.mu.Lock()
	keys := make([]string, 0, len(c.values))
	for k := range c.values {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		fmt.Fprintf(w, "%s%s %d\n", c.nm, k, c.values[k].Load())
	}
	c.mu.Unlock()
}

// ---- gauges (sampled at scrape time) ----

// GaugeFunc reports a value computed when the registry is scraped.
type GaugeFunc struct {
	nm, help string
	samples  func() []Sample
}

// Sample is one gauge value with its label pairs (k1, v1, ...).
type Sample struct {
	Labels []string
	Value  float64
}

// NewGaugeFunc registers a gauge whose samples are computed on every scrape.
func (r *Registry) NewGaugeFunc(name, help string, samples func() []Sample) *GaugeFunc {
	g := &GaugeFunc{nm: name, help: help, samples: samples}
	if r != nil {
		r.register(g)
	}
	return g
}

func (g *GaugeFunc) name() string { return g.nm }

func (g *GaugeFunc) write(w io.Writer) {
	header(w, g.nm, g.help, "gauge")
	for _, s := range g.samples() {
		fmt.Fprintf(w, "%s%s %s\n", g.nm, labelString(s.Labels), formatFloat(s.Value))
	}
}

// CounterFunc reports a monotonically increasing value read at scrape time
// (e.g. counters kept by a library, like pgxpool's acquire totals).
type CounterFunc struct{ GaugeFunc }

// NewCounterFunc registers a counter read on every scrape.
func (r *Registry) NewCounterFunc(name, help string, samples func() []Sample) *CounterFunc {
	c := &CounterFunc{GaugeFunc{nm: name, help: help, samples: samples}}
	if r != nil {
		r.register(c)
	}
	return c
}

func (c *CounterFunc) write(w io.Writer) {
	header(w, c.nm, c.help, "counter")
	for _, s := range c.samples() {
		fmt.Fprintf(w, "%s%s %s\n", c.nm, labelString(s.Labels), formatFloat(s.Value))
	}
}

// ---- histograms ----

// DurationBuckets (seconds) cover 1 ms to 30 s: HTTP round trips, queue waits,
// database calls and the 10 s delivery timeout.
var DurationBuckets = []float64{0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30}

// Histogram counts observations into fixed buckets (seconds).
type Histogram struct {
	nm, help string
	labels   []string
	buckets  []float64
	mu       sync.Mutex
	series   map[string]*hseries
}

type hseries struct {
	counts []uint64 // per bucket, non-cumulative; last = +Inf
	sum    float64
	count  uint64
}

// NewHistogram registers a histogram with the given buckets and label names.
func (r *Registry) NewHistogram(name, help string, buckets []float64, labels ...string) *Histogram {
	h := &Histogram{nm: name, help: help, labels: labels, buckets: buckets, series: map[string]*hseries{}}
	if r != nil {
		r.register(h)
	}
	return h
}

func (h *Histogram) name() string { return h.nm }

// Observe records v (seconds) for the label values.
func (h *Histogram) Observe(v float64, labelValues ...string) {
	if h == nil {
		return
	}
	pairs := make([]string, 0, 2*len(h.labels))
	for i, l := range h.labels {
		val := ""
		if i < len(labelValues) {
			val = labelValues[i]
		}
		pairs = append(pairs, l, val)
	}
	key := strings.Join(pairs, "\x00")
	h.mu.Lock()
	defer h.mu.Unlock()
	s, ok := h.series[key]
	if !ok {
		s = &hseries{counts: make([]uint64, len(h.buckets)+1)}
		h.series[key] = s
	}
	i := sort.SearchFloat64s(h.buckets, v)
	s.counts[i]++
	s.sum += v
	s.count++
}

// ObserveDuration records d in seconds.
func (h *Histogram) ObserveDuration(d time.Duration, labelValues ...string) {
	h.Observe(d.Seconds(), labelValues...)
}

func (h *Histogram) write(w io.Writer) {
	header(w, h.nm, h.help, "histogram")
	h.mu.Lock()
	defer h.mu.Unlock()
	keys := make([]string, 0, len(h.series))
	for k := range h.series {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		s := h.series[k]
		var pairs []string
		if k != "" {
			pairs = strings.Split(k, "\x00")
		}
		var cum uint64
		for i, b := range h.buckets {
			cum += s.counts[i]
			fmt.Fprintf(w, "%s_bucket%s %d\n", h.nm, labelString(append(append([]string(nil), pairs...), "le", formatFloat(b))), cum)
		}
		cum += s.counts[len(h.buckets)]
		fmt.Fprintf(w, "%s_bucket%s %d\n", h.nm, labelString(append(append([]string(nil), pairs...), "le", "+Inf")), cum)
		fmt.Fprintf(w, "%s_sum%s %s\n", h.nm, labelString(pairs), formatFloat(s.sum))
		fmt.Fprintf(w, "%s_count%s %d\n", h.nm, labelString(pairs), s.count)
	}
}
