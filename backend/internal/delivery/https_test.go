package delivery

import (
	"bytes"
	"context"
	"crypto/x509"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// tlsServer is an HTTPS test server and a cert pool that trusts it. Its
// certificate is valid for 127.0.0.1, ::1 and example.com.
func tlsServer(t *testing.T, h http.HandlerFunc) (*httptest.Server, *x509.CertPool, *atomic.Int32) {
	t.Helper()
	var n atomic.Int32
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n.Add(1)
		h(w, r)
	}))
	t.Cleanup(srv.Close)
	pool := x509.NewCertPool()
	pool.AddCert(srv.Certificate())
	return srv, pool, &n
}

// Production refuses plain HTTP before any network activity, whatever the
// address policy: the scheme check does not depend on AllowPrivate.
func TestProductionSenderRefusesHTTPBeforeSending(t *testing.T) {
	t.Parallel()
	srv, hits := countingServer(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(200) })
	for name, s := range map[string]*Sender{
		"production defaults":             NewSender(SenderOptions{Timeout: 2 * time.Second}),
		"https required, private allowed": NewSender(SenderOptions{Timeout: 2 * time.Second, AllowPrivate: true}),
	} {
		for _, u := range []string{srv.URL + "/hook", strings.Replace(srv.URL, "http://", "HTTP://", 1) + "/hook"} {
			res := s.Send(context.Background(), Request{URL: u, Body: []byte(`{}`)})
			if res.ErrorKind != ErrKindSSRFBlocked || !res.Permanent || !strings.Contains(res.ErrorMsg, "https") {
				t.Errorf("%s, %s: result = %+v", name, u, res)
			}
			if res.Duration != 0 || res.StatusCode != 0 {
				t.Errorf("%s, %s: refused request must not reach the network: %+v", name, u, res)
			}
		}
	}
	if n := hits.Load(); n != 0 {
		t.Fatalf("plain-http server received %d requests", n)
	}
}

func TestProductionSenderDeliversHTTPS(t *testing.T) {
	t.Parallel()
	body := []byte(`{"id":"evt_1","n":1.50}`)
	var got []byte
	srv, pool, hits := tlsServer(t, func(w http.ResponseWriter, r *http.Request) {
		got, _ = io.ReadAll(r.Body)
		w.WriteHeader(204)
	})
	// HTTPS required (AllowHTTP unset); AllowPrivate only because the test
	// server listens on loopback.
	s := NewSender(SenderOptions{Timeout: 2 * time.Second, AllowPrivate: true, RootCAs: pool})
	res := s.Send(context.Background(), Request{URL: srv.URL + "/hook", Body: body,
		Headers: http.Header{"Webhook-Id": {"msg_1"}}})
	if !res.Success() || res.StatusCode != 204 || hits.Load() != 1 {
		t.Fatalf("result = %+v, hits %d", res, hits.Load())
	}
	if !bytes.Equal(got, body) {
		t.Fatalf("body = %q, want exact bytes %q", got, body)
	}
}

// Local development keeps working with plain HTTP, but only when the caller
// opts in explicitly (the worker does so only in development/test).
func TestDevelopmentSenderAllowsHTTPOnlyWhenOptedIn(t *testing.T) {
	t.Parallel()
	srv, hits := countingServer(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(200) })
	res := NewSender(SenderOptions{Timeout: 2 * time.Second, AllowPrivate: true, AllowHTTP: true}).
		Send(context.Background(), Request{URL: srv.URL, Body: []byte(`{}`)})
	if !res.Success() || hits.Load() != 1 {
		t.Fatalf("result = %+v, hits %d", res, hits.Load())
	}
	// AllowHTTP does not weaken the address policy.
	res = NewSender(SenderOptions{Timeout: 2 * time.Second, AllowHTTP: true}).
		Send(context.Background(), Request{URL: srv.URL, Body: []byte(`{}`)})
	if res.ErrorKind != ErrKindSSRFBlocked || hits.Load() != 1 {
		t.Fatalf("AllowHTTP without AllowPrivate reached loopback: %+v", res)
	}
}

type countingRoundTripper struct{ n atomic.Int32 }

func (c *countingRoundTripper) RoundTrip(*http.Request) (*http.Response, error) {
	c.n.Add(1)
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("")), Header: http.Header{}}, nil
}

// The transport guard refuses plain HTTP on its own, so a request that
// bypasses Send's check (a followed redirect, a future caller) still cannot
// leave over http.
func TestHTTPSOnlyTransportGuard(t *testing.T) {
	t.Parallel()
	next := &countingRoundTripper{}
	guard := httpsOnly{next: next}
	req, _ := http.NewRequest(http.MethodPost, "http://example.com/hook", strings.NewReader("x"))
	resp, err := guard.RoundTrip(req)
	if resp != nil {
		_ = resp.Body.Close()
	}
	if !errors.Is(err, errHTTPSRequired) || next.n.Load() != 0 {
		t.Fatalf("http request: err %v, forwarded %d", err, next.n.Load())
	}
	req, _ = http.NewRequest(http.MethodPost, "https://example.com/hook", strings.NewReader("x"))
	resp, err = guard.RoundTrip(req)
	if err != nil || next.n.Load() != 1 {
		t.Fatalf("https request: err %v, forwarded %d", err, next.n.Load())
	}
	_ = resp.Body.Close()
}

func TestRedirectToHTTPIsNeverFollowed(t *testing.T) {
	t.Parallel()
	target, targetHits := countingServer(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(200) })
	srv, pool, _ := tlsServer(t, func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL+"/stolen", http.StatusTemporaryRedirect)
	})
	s := NewSender(SenderOptions{Timeout: 2 * time.Second, AllowPrivate: true, RootCAs: pool})

	// Normal production client: the 3xx is the attempt's (failed) result.
	res := s.Send(context.Background(), Request{URL: srv.URL, Body: []byte(`{}`)})
	if res.ErrorKind != ErrKindHTTPStatus || res.StatusCode != http.StatusTemporaryRedirect {
		t.Fatalf("result = %+v", res)
	}
	// Even if redirect following were turned on by mistake, the transport
	// guard refuses the plain-http hop.
	s.client.CheckRedirect = nil
	res = s.Send(context.Background(), Request{URL: srv.URL, Body: []byte(`{}`)})
	if res.ErrorKind != ErrKindSSRFBlocked || !res.Permanent {
		t.Fatalf("followed redirect: result = %+v", res)
	}
	if n := targetHits.Load(); n != 0 {
		t.Fatalf("redirect target received %d requests", n)
	}
}

// Proxy environment variables cannot route deliveries through a proxy (which
// would make the proxy, not the target, the connected and checked address).
// The target is a hostname: Go never proxies 127.0.0.1, so a loopback URL
// would prove nothing.
func TestSenderIgnoresProxyEnvironment(t *testing.T) {
	proxy, proxyHits := countingServer(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(502) })
	for _, k := range []string{"HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY"} {
		t.Setenv(k, proxy.URL)
	}
	t.Setenv("NO_PROXY", "")
	t.Setenv("no_proxy", "")

	srv, pool, hits := tlsServer(t, func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(200) })
	u := "https://example.com:" + port(t, srv) + "/hook" // the test cert covers example.com
	r := &fakeResolver{answers: [][]netip.Addr{addrs("127.0.0.1")}}

	res := NewSender(SenderOptions{Timeout: 2 * time.Second, AllowPrivate: true, RootCAs: pool, Resolver: r}).
		Send(context.Background(), Request{URL: u, Body: []byte(`{}`)})
	if !res.Success() || hits.Load() != 1 {
		t.Fatalf("direct delivery failed: %+v (hits %d)", res, hits.Load())
	}
	// With production address checks the private answer is still refused:
	// the proxy cannot launder it.
	res = NewSender(SenderOptions{Timeout: 2 * time.Second, RootCAs: pool, Resolver: r}).
		Send(context.Background(), Request{URL: u, Body: []byte(`{}`)})
	if res.ErrorKind != ErrKindSSRFBlocked {
		t.Fatalf("private answer behind proxy env: %+v", res)
	}
	if n := proxyHits.Load(); n != 0 {
		t.Fatalf("proxy received %d requests", n)
	}
}

// x509Pool trusts srv's certificate.
func x509Pool(srv *httptest.Server) *x509.CertPool {
	pool := x509.NewCertPool()
	pool.AddCert(srv.Certificate())
	return pool
}
