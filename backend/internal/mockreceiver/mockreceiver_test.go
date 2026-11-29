package mockreceiver

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jeevss131436/Hookrelay/backend/internal/secrets"
	"github.com/jeevss131436/Hookrelay/backend/internal/signing"
)

func post(t *testing.T, h http.Handler, target string, hdr http.Header, body []byte) int {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, target, bytes.NewReader(body))
	for k, v := range hdr {
		req.Header[k] = v
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec.Code
}

func TestReceiverVerifiesSignaturesAndCountsDuplicates(t *testing.T) {
	secret := secrets.GenerateSigningSecret()
	rc := New(secret, nil)
	body := []byte(`{"a":1}`)
	hdr, err := signing.Sign(secret, "dlv_1", time.Now(), body)
	if err != nil {
		t.Fatal(err)
	}

	if code := post(t, rc, "/hook", hdr, body); code != http.StatusOK {
		t.Fatalf("valid signature: status %d", code)
	}
	if code := post(t, rc, "/hook", hdr, body); code != http.StatusOK {
		t.Fatalf("duplicate: status %d", code)
	}
	if code := post(t, rc, "/hook", hdr, []byte(`{"a":2}`)); code != http.StatusUnauthorized {
		t.Fatalf("tampered body: status %d, want 401", code)
	}
	if rc.Count("dlv_1") != 3 || rc.Duplicates() != 2 {
		t.Fatalf("count = %d, duplicates = %d", rc.Count("dlv_1"), rc.Duplicates())
	}
	reqs := rc.Requests()
	if !reqs[0].SignatureValid || reqs[2].SignatureValid {
		t.Fatalf("SignatureValid flags wrong: %+v", reqs)
	}
}

func TestReceiverFailureKnobs(t *testing.T) {
	rc := New("", nil)
	if code := post(t, rc, "/hook?status=503", nil, []byte(`{}`)); code != 503 {
		t.Fatalf("status knob: %d", code)
	}
	if code := post(t, rc, "/hook?fail_rate=1", nil, []byte(`{}`)); code != 500 {
		t.Fatalf("fail_rate=1: %d", code)
	}
	start := time.Now()
	if code := post(t, rc, "/hook?latency_ms=50", nil, []byte(`{}`)); code != 200 {
		t.Fatalf("latency: %d", code)
	}
	if time.Since(start) < 50*time.Millisecond {
		t.Fatal("latency_ms not applied")
	}
}

func TestStatsEndpoint(t *testing.T) {
	rc := NewWithOptions("", nil, Options{DiscardRequests: true})
	post := func(id, query string) {
		req := httptest.NewRequest(http.MethodPost, "/hook"+query, strings.NewReader(`{}`))
		req.Header.Set("webhook-id", id)
		rc.ServeHTTP(httptest.NewRecorder(), req)
	}
	post("a", "")
	post("a", "")
	post("b", "?status=503")

	rec := httptest.NewRecorder()
	rc.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/_stats", nil))
	var st Stats
	if err := json.Unmarshal(rec.Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if st.Requests != 3 || st.Unique != 2 || st.Duplicates != 1 || st.ByStatus["200"] != 2 || st.ByStatus["503"] != 1 {
		t.Fatalf("stats = %+v", st)
	}
	if len(rc.Requests()) != 0 {
		t.Fatal("DiscardRequests must not keep request bodies")
	}

	rc.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, "/_reset", nil))
	if s := rc.Stats(); s.Requests != 0 || s.Unique != 0 {
		t.Fatalf("after reset: %+v", s)
	}
}
