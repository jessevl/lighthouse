// @file nrc_test.go
// @description Tests of the NRC sign-in against a fake CAS flow: the login form's hidden fields and field names are posted back with the credentials, the redirect chain is followed with the cookie jar, the session cookies go with requests to nrc.nl, the session is kept four hours and dropped when the credentials change, and without credentials nothing is requested.
// Used by: go test.
package fulltext

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"lighthouse/internal/feeds"
)

const nrcLoginPage = `<html><body><form method="post" action="/login?service=https%3A%2F%2Fwww.nrc.nl%2Flogin%2Fsubscriber%2F">
<input type="hidden" name="lt" value="LT-1"><input type="hidden" name="execution" value="e1s1">
<input type="email" name="mail"><input type="password" name="pw"></form></body></html>`

func cookies(vals ...string) http.Header {
	h := http.Header{}
	for _, v := range vals {
		h.Add("Set-Cookie", v)
	}
	return h
}

func nrcWeb(web *fakeWeb) {
	service := "https%3A%2F%2Fwww.nrc.nl%2Flogin%2Fsubscriber%2F"
	h := cookies("JSESSIONID=js1; Path=/; HttpOnly")
	post := cookies("TGC=tgc1; Path=/")
	post.Set("Location", "https://www.nrc.nl/login/subscriber/?ticket=ST-1")
	web.url("https://login.nrc.nl/login?service="+service, reply{status: 200, body: nrcLoginPage, headers: h})
	web.byURL["POST https://login.nrc.nl/login?service="+service] = reply{status: 302, headers: post}
	hop := cookies("nrcnl_session_id=sess1; Path=/")
	hop.Set("Location", "/nieuws/2026/11/08/artikel-a1")
	web.url("https://www.nrc.nl/login/subscriber/?ticket=ST-1", reply{status: 302, headers: hop})
	web.url("https://www.nrc.nl/nieuws/2026/11/08/artikel-a1", reply{status: 200, body: "<html></html>"})
}

// nrcRoundTrip lets the fake web tell the POST from the GET of the same address.
type nrcRoundTrip struct{ web *fakeWeb }

func (n nrcRoundTrip) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.Method == http.MethodPost {
		n.web.mu.Lock()
		rep, ok := n.web.byURL["POST "+r.URL.String()]
		n.web.mu.Unlock()
		if ok {
			body := ""
			if r.Body != nil {
				b := make([]byte, 4096)
				k, _ := r.Body.Read(b)
				body = string(b[:k])
			}
			n.web.mu.Lock()
			n.web.log = append(n.web.log, request{URL: r.URL.String(), Method: r.Method, Headers: r.Header.Clone(), Body: body})
			n.web.mu.Unlock()
			return respond(r, rep), nil
		}
	}
	return n.web.RoundTrip(r)
}

func nrcExtractor(t *testing.T, st stubSettings) (*Extractor, *fakeWeb) {
	e, web := newTestExtractor(t, st)
	nrcWeb(web)
	e.HTTP.Transport = nrcRoundTrip{web}
	return e, web
}

func countRequests(web *fakeWeb, prefix string) int {
	n := 0
	for _, r := range web.requests() {
		if strings.HasPrefix(r.URL, prefix) {
			n++
		}
	}
	return n
}

var nrcCreds = stubSettings{"modules.nrc.email": "reader@example.org", "modules.nrc.password": "s3cret!"}

func TestNRCLoginPostsTheFormAndKeepsTheCookies(t *testing.T) {
	e, web := nrcExtractor(t, nrcCreds)
	got := e.nrcCookies(context.Background())
	for _, want := range []string{"JSESSIONID=js1", "TGC=tgc1", "nrcnl_session_id=sess1"} {
		if !strings.Contains(got, want) {
			t.Errorf("cookies %q lack %s", got, want)
		}
	}
	var post request
	for _, r := range web.requests() {
		if r.Method == http.MethodPost {
			post = r
		}
	}
	form, _ := url.ParseQuery(post.Body)
	if form.Get("lt") != "LT-1" || form.Get("execution") != "e1s1" || form.Get("mail") != "reader@example.org" || form.Get("pw") != "s3cret!" {
		t.Errorf("form: %v", form)
	}
	if !strings.Contains(post.Headers.Get("Cookie"), "JSESSIONID=js1") || post.Headers.Get("Content-Type") != "application/x-www-form-urlencoded" {
		t.Errorf("post headers: %v", post.Headers)
	}
	// The redirect hop carries the jar so far.
	for _, r := range web.requests() {
		if strings.Contains(r.URL, "ticket=ST-1") && !strings.Contains(r.Headers.Get("Cookie"), "TGC=tgc1") {
			t.Errorf("hop cookie: %q", r.Headers.Get("Cookie"))
		}
	}
}

func TestNRCCookiesGoWithRequestsToNRC(t *testing.T) {
	e, web := nrcExtractor(t, nrcCreds)
	_ = extractErr(t, e, "https://www.nrc.nl/nieuws/2026/11/08/artikel-a1", feeds.ExtractOptions{})
	var last request
	for _, r := range web.requests() {
		last = r
	}
	if !strings.Contains(last.Headers.Get("Cookie"), "nrcnl_session_id=sess1") {
		t.Errorf("article request cookie: %q", last.Headers.Get("Cookie"))
	}
	// Another site never gets them.
	web.reset()
	web.host("www.example.org", page("<html></html>"))
	_ = extractErr(t, e, "https://www.example.org/a", feeds.ExtractOptions{})
	if strings.Contains(web.requests()[0].Headers.Get("Cookie"), "nrcnl") {
		t.Error("NRC cookies leaked to another site")
	}
	// The feed's own cookie wins and no login is needed.
	e2, web2 := nrcExtractor(t, nrcCreds)
	_ = extractErr(t, e2, "https://www.nrc.nl/nieuws/x", feeds.ExtractOptions{Cookie: "mine=1"})
	if countRequests(web2, "https://login.nrc.nl") != 0 {
		t.Error("logged in although the feed has a cookie")
	}
}

func TestNRCSessionLastsFourHoursAndIsDroppedWhenCredentialsChange(t *testing.T) {
	now := time.Date(2026, 11, 8, 8, 0, 0, 0, time.UTC)
	st := stubSettings{"modules.nrc.email": "reader@example.org", "modules.nrc.password": "s3cret!"}
	e, web := nrcExtractor(t, st)
	e.Now = func() time.Time { return now }
	ctx := context.Background()
	e.nrcCookies(ctx)
	logins := func() int { return countRequests(web, "https://login.nrc.nl/login") }
	first := logins()
	now = now.Add(3*time.Hour + 59*time.Minute)
	e.nrcCookies(ctx)
	if logins() != first {
		t.Error("logged in again inside four hours")
	}
	now = now.Add(2 * time.Minute)
	e.nrcCookies(ctx)
	if logins() == first {
		t.Error("did not log in after four hours")
	}
	n := logins()
	st["modules.nrc.password"] = "other"
	e.nrcCookies(ctx)
	if logins() == n {
		t.Error("a new password did not sign in again")
	}
	n = logins()
	e.InvalidateNRC()
	e.nrcCookies(ctx)
	if logins() == n {
		t.Error("InvalidateNRC did not drop the session")
	}
}

func TestNRCWithoutCredentialsRequestsNothing(t *testing.T) {
	for _, st := range []stubSettings{{}, {"modules.nrc.email": "a@b.c"}, {"modules.nrc.password": "x"}} {
		e, web := nrcExtractor(t, st)
		if got := e.nrcCookies(context.Background()); got != "" {
			t.Errorf("cookies %q", got)
		}
		if len(web.requests()) != 0 {
			t.Errorf("requests: %v", web.requests())
		}
	}
}

func TestNRCLoginFailureFallsBackToAnonymous(t *testing.T) {
	e, web := newTestExtractor(t, nrcCreds)
	web.status("login.nrc.nl", 500)
	web.host("www.nrc.nl", page(fixture(t, "generic-news.html")))
	r, err := e.ExtractResult(context.Background(), "https://www.nrc.nl/nieuws/x", feeds.ExtractOptions{})
	if err != nil || r == nil {
		t.Fatalf("%v %v", r, err)
	}
}

func TestNRCSessionIsSharedByConcurrentCrawls(t *testing.T) {
	e, web := nrcExtractor(t, nrcCreds)
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); e.nrcCookies(context.Background()) }()
	}
	wg.Wait()
	posts := 0
	for _, r := range web.requests() {
		if r.Method == http.MethodPost {
			posts++
		}
	}
	if posts != 1 {
		t.Errorf("%d logins for 8 concurrent callers", posts)
	}
}
