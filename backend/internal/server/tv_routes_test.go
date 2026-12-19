// @file tv_routes_test.go
// @description GET /v1/tv/channels through the real router, with iptv-org's index replaced by a stub: signed in only,
// the lineup when the index answers, 503 when it never did, and the guide from the stubbed XMLTV files.
package server_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"lighthouse/internal/netguard"
	"lighthouse/internal/outside"
	"lighthouse/internal/server"
)

func tvOption(t *testing.T, up bool) server.Option {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !up {
			http.Error(w, "down", http.StatusBadGateway)
			return
		}
		if strings.HasSuffix(r.URL.Path, ".xml.gz") {
			_, _ = w.Write([]byte(`<tv></tv>`))
			return
		}
		_, _ = w.Write([]byte(`[]`))
	}))
	t.Cleanup(srv.Close)
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	c := outside.NewClient(g)
	c.Gap = func(string) time.Duration { return 0 }
	return server.WithOutside(server.Outside{Client: c, TVHost: srv.URL, TVGuideHost: srv.URL, TVJumpHost: srv.URL})
}

func TestTVChannelsRoute(t *testing.T) {
	a := newActors(t, tvOption(t, true))
	if rec := a.do("GET", "/v1/tv/channels", "", ""); rec.Code != http.StatusUnauthorized {
		t.Fatalf("signed out: %d", rec.Code)
	}
	rec := a.do("GET", "/v1/tv/channels", a.user, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d %s", rec.Code, rec.Body.String())
	}
	got := decode(t, rec)
	if _, ok := got["channels"].([]any); !ok || got["checked_at"] == nil {
		t.Errorf("body %v", got)
	}
	// The guide: every file the lineup names answers with no programmes, so the guide is empty, not an error.
	rec = a.do("GET", "/v1/tv/guide", a.user, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("guide status %d %s", rec.Code, rec.Body.String())
	}
	if g := decode(t, rec); g["programmes"] == nil || g["checked_at"] == nil {
		t.Errorf("guide %v", g)
	}
}

func TestTVChannelsRouteWithoutAnIndex(t *testing.T) {
	a := newActors(t, tvOption(t, false))
	if rec := a.do("GET", "/v1/tv/channels", a.user, ""); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status %d", rec.Code)
	}
}
