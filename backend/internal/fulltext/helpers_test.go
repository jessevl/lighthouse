// @file helpers_test.go
// @description Test helpers for the extractor: a fake web that answers by URL and records requests, a settings stub, and the extractor wired to them with no pacing and no network.
// Used by: the *_test.go files of this package.
package fulltext

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"lighthouse/internal/netguard"
)

// reply is one canned answer.
type reply struct {
	status  int
	body    string
	headers http.Header
}

func page(body string) reply { return reply{status: 200, body: body} }

func redirect(to string) reply {
	return reply{status: 302, headers: http.Header{"Location": {to}}}
}

type request struct {
	URL     string
	Method  string
	Headers http.Header
	Body    string
}

// fakeWeb answers from a table keyed by full URL, then by host; an unknown URL is a 404.
type fakeWeb struct {
	mu     sync.Mutex
	byURL  map[string]reply
	byHost map[string]reply
	log    []request
}

func newWeb() *fakeWeb { return &fakeWeb{byURL: map[string]reply{}, byHost: map[string]reply{}} }

func (w *fakeWeb) url(u string, r reply)  { w.byURL[u] = r }
func (w *fakeWeb) host(h string, r reply) { w.byHost[h] = r }
func (w *fakeWeb) status(h string, c int) { w.byHost[h] = reply{status: c} }
func (w *fakeWeb) reset()                 { w.mu.Lock(); w.log = nil; w.mu.Unlock() }
func (w *fakeWeb) requests() []request {
	w.mu.Lock()
	defer w.mu.Unlock()
	return append([]request(nil), w.log...)
}

func (w *fakeWeb) hosts() []string {
	var out []string
	for _, r := range w.requests() {
		out = append(out, strings.TrimPrefix(strings.SplitN(strings.TrimPrefix(r.URL, "https://"), "/", 2)[0], "www."))
	}
	return out
}

func (w *fakeWeb) RoundTrip(r *http.Request) (*http.Response, error) {
	body := ""
	if r.Body != nil {
		b, _ := io.ReadAll(r.Body)
		body = string(b)
	}
	w.mu.Lock()
	w.log = append(w.log, request{URL: r.URL.String(), Method: r.Method, Headers: r.Header.Clone(), Body: body})
	rep, ok := w.byURL[r.URL.String()]
	if !ok {
		rep, ok = w.byHost[r.URL.Hostname()]
	}
	w.mu.Unlock()
	if !ok {
		rep = reply{status: 404}
	}
	h := rep.headers
	if h == nil {
		h = http.Header{}
	}
	if rep.body != "" && h.Get("Content-Type") == "" {
		h.Set("Content-Type", "text/html; charset=utf-8")
	}
	return &http.Response{StatusCode: rep.status, Status: fmt.Sprintf("%d %s", rep.status, http.StatusText(rep.status)), Header: h, Body: io.NopCloser(strings.NewReader(rep.body)), Request: r}, nil
}

type stubSettings map[string]string

func (s stubSettings) String(k string) string      { return s[k] }
func (s stubSettings) ModuleEnabled(n string) bool { return s["modules."+n+".enabled"] == "true" }

// newTestExtractor wires an Extractor to a fake web: public addresses only, no pacing.
func newTestExtractor(t *testing.T, st stubSettings) (*Extractor, *fakeWeb) {
	t.Helper()
	web := newWeb()
	c := netguard.New()
	c.Transport = web
	c.Resolver = func(context.Context, string) ([]string, error) { return []string{"93.184.215.14"}, nil }
	c.DisableThrottle = true
	return New(c, st, slog.New(slog.NewTextHandler(io.Discard, nil))), web
}

func fixture(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

type (
	netRequest  = http.Request
	netResponse = http.Response
)

func respond(r *http.Request, rep reply) *http.Response {
	h := rep.headers
	if h == nil {
		h = http.Header{}
	}
	return &http.Response{StatusCode: rep.status, Status: fmt.Sprintf("%d %s", rep.status, http.StatusText(rep.status)), Header: h, Body: io.NopCloser(strings.NewReader(rep.body)), Request: r}
}

func discardLog() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }
