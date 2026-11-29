package delivery

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jeevss131436/Hookrelay/backend/internal/mockreceiver"
	"github.com/jeevss131436/Hookrelay/backend/internal/signing"
	"github.com/jeevss131436/Hookrelay/backend/internal/store/sqlcgen"
)

// Production worker settings: HTTPS required (AllowHTTP unset). AllowPrivate
// is set only because the test receivers listen on loopback.
func (e *env) productionHTTPSHandler(t *testing.T, srv *httptest.Server) *Handler {
	t.Helper()
	pool := x509Pool(srv)
	return e.handler(SenderOptions{AllowPrivate: true, RootCAs: pool})
}

func TestProductionDeliversToHTTPSEndpoint(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	rc := mockreceiver.New("", nil)
	srv := httptest.NewTLSServer(rc)
	t.Cleanup(srv.Close)
	id, _, secret := e.pendingDelivery(srv.URL + "/hook")

	if out := e.deliver(e.productionHTTPSHandler(t, srv), e.queue(id)); out != OutcomeSucceeded {
		t.Fatalf("outcome = %s", out)
	}
	reqs := rc.Requests()
	if len(reqs) != 1 || string(reqs[0].Body) != string(testPayload) {
		t.Fatalf("receiver got %d requests (body %q)", len(reqs), reqs[0].Body)
	}
	if err := signing.Verify(secret, reqs[0].Header, reqs[0].Body, time.Now(), 0); err != nil {
		t.Fatalf("signature: %v", err)
	}
}

// The endpoint passed registration as https, then its stored URL changed to
// plain http (edited outside the API, restored from a development database,
// or written by a bug). The worker re-reads the URL on every attempt and must
// refuse it before sending: a permanent ssrf_blocked failure, no request.
func TestChangedEndpointURLCannotBypassHTTPS(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	tlsRC := mockreceiver.New("", nil)
	tlsSrv := httptest.NewTLSServer(tlsRC)
	t.Cleanup(tlsSrv.Close)
	plainRC, plainSrv := receiver(t, "")

	id, endpointID, _ := e.pendingDelivery(tlsSrv.URL + "/hook")
	if _, err := e.db.Pool.Exec(e.ctx, `UPDATE endpoints SET url = $1 WHERE project_id = $2 AND id = $3`,
		plainSrv.URL+"/hook", e.projectID, endpointID); err != nil {
		t.Fatal(err)
	}

	if out := e.deliver(e.productionHTTPSHandler(t, tlsSrv), e.queue(id)); out != OutcomeDead {
		t.Fatalf("outcome = %s, want dead (permanent)", out)
	}
	d := e.delivery(id)
	if d.Status != sqlcgen.DeliveryStatusDead || d.AttemptCount != 1 {
		t.Fatalf("delivery = %+v", d)
	}
	a := e.attempts(id)
	if len(a) != 1 || a[0].ErrorKind == nil || *a[0].ErrorKind != ErrKindSSRFBlocked || a[0].ResponseStatus != nil {
		t.Fatalf("attempts = %+v", a)
	}
	if n := len(plainRC.Requests()) + len(tlsRC.Requests()); n != 0 {
		t.Fatalf("receivers got %d requests", n)
	}
}
