// @file nrc.go
// @description The NRC sign-in: logs in to nrc.nl (the CAS flow of login.nrc.nl) with the subscriber's own account from the settings (modules.nrc.email, and the password, sealed in the store) and keeps the session cookies for four hours. The extractor sends them with requests to nrc.nl so ordinary RSS articles unlock.
// Used by: fetch.go (subscriberCookies); internal/server calls InvalidateNRC when the NRC settings change.
//
// The login hosts are fixed, so the requests use ThrottledFetch (no address check needed). The password lives in
// memory only as long as the process does and is never logged; the session is keyed by a hash of the credentials,
// so changing either one signs in again.
package fulltext

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/PuerkitoBio/goquery"

	"lighthouse/internal/netguard"
)

const (
	nrcSessionTTL  = 4 * time.Hour
	nrcServiceURL  = "https://www.nrc.nl/login/subscriber/"
	nrcLoginHost   = "https://login.nrc.nl"
	nrcMaxRedirect = 15
	nrcSessionName = "nrcnl_session_id"
)

// nrcSession is the cached sign-in.
type nrcSession struct {
	cookies  string
	obtained time.Time
	creds    [32]byte
	valid    bool
}

// InvalidateNRC drops the cached NRC session (the credentials changed).
func (e *Extractor) InvalidateNRC() {
	e.mu.Lock()
	e.nrc = nrcSession{}
	e.mu.Unlock()
}

// nrcCookies returns the session cookies for requests to nrc.nl, or "" when no credentials are set or the login
// failed (the page is then fetched as an anonymous reader would).
func (e *Extractor) nrcCookies(ctx context.Context) string {
	if e.Settings == nil {
		return ""
	}
	email, password := e.Settings.String("modules.nrc.email"), e.Settings.String("modules.nrc.password")
	if email == "" || password == "" {
		return ""
	}
	creds := sha256.Sum256([]byte(email + "\x00" + password))

	// One login at a time: a crawl asks for the cookies per entry.
	e.nrcMu.Lock()
	defer e.nrcMu.Unlock()
	e.mu.Lock()
	cur := e.nrc
	e.mu.Unlock()
	if cur.valid && cur.creds == creds && e.now().Sub(cur.obtained) < nrcSessionTTL {
		return cur.cookies
	}
	e.Log.Info("NRC session expired or missing, logging in")
	cookies, err := e.nrcLogin(ctx, email, password)
	if err != nil {
		e.Log.Debug("NRC: failed to get a session for the page fetch", "error", err)
		return ""
	}
	e.mu.Lock()
	e.nrc = nrcSession{cookies: cookies, obtained: e.now(), creds: creds, valid: true}
	e.mu.Unlock()
	return cookies
}

// cookieJar merges Set-Cookie headers into a "k=v; k2=v2" string, keeping the order cookies first appeared in.
type cookieJar struct {
	keys []string
	vals map[string]string
}

func newJar() *cookieJar { return &cookieJar{vals: map[string]string{}} }

func (j *cookieJar) set(k, v string) {
	k = strings.TrimSpace(k)
	if k == "" {
		return
	}
	if _, ok := j.vals[k]; !ok {
		j.keys = append(j.keys, k)
	}
	j.vals[k] = strings.TrimSpace(v)
}

func (j *cookieJar) merge(res *http.Response) {
	for _, h := range res.Header.Values("Set-Cookie") {
		pair, _, _ := strings.Cut(h, ";")
		k, v, _ := strings.Cut(pair, "=")
		j.set(k, v)
	}
}

func (j *cookieJar) String() string {
	parts := make([]string, 0, len(j.keys))
	for _, k := range j.keys {
		if v := j.vals[k]; v != "" {
			parts = append(parts, k+"="+v)
		} else {
			parts = append(parts, k)
		}
	}
	return strings.Join(parts, "; ")
}

func (e *Extractor) nrcDo(ctx context.Context, method, rawURL string, headers map[string]string, body string) (*http.Response, error) {
	r := netguard.Request{Method: method, Headers: headers, Redirect: "manual", Timeout: pageTimeout}
	if body != "" {
		r.Body = strings.NewReader(body)
	}
	return e.HTTP.ThrottledFetch(ctx, rawURL, r)
}

// nrcLogin performs the CAS login and returns the session cookies.
func (e *Extractor) nrcLogin(ctx context.Context, email, password string) (string, error) {
	loginURL := nrcLoginHost + "/login?service=" + url.QueryEscape(nrcServiceURL)
	jar := newJar()

	res, err := e.nrcDo(ctx, http.MethodGet, loginURL, map[string]string{"User-Agent": netguard.BrowserUserAgent}, "")
	if err != nil {
		return "", err
	}
	jar.merge(res)
	page, err := readCappedPage(res)
	if err != nil {
		return "", err
	}
	doc, err := goquery.NewDocumentFromReader(strings.NewReader(page))
	if err != nil {
		return "", err
	}

	action := loginURL
	if a, ok := doc.Find("form").First().Attr("action"); ok && a != "" {
		action = a
	}
	if !strings.HasPrefix(action, "http") {
		action = nrcLoginHost + action
	}
	if !strings.Contains(action, "?") {
		action += "?service=" + url.QueryEscape(nrcServiceURL)
	}

	form := url.Values{}
	doc.Find(`input[type="hidden"]`).Each(func(_ int, s *goquery.Selection) {
		if name, ok := s.Attr("name"); ok && name != "" {
			v, _ := s.Attr("value")
			form.Set(name, v)
		}
	})
	field := func(selector, fallback string) string {
		if name, ok := doc.Find(selector).First().Attr("name"); ok && name != "" {
			return name
		}
		return fallback
	}
	emailField := field(`input[type="email"]`, "")
	if emailField == "" {
		emailField = field(`input[name="email"]`, "")
	}
	if emailField == "" {
		emailField = field(`input[name="username"]`, "username")
	}
	form.Set(emailField, email)
	form.Set(field(`input[type="password"]`, "password"), password)

	res, err = e.nrcDo(ctx, http.MethodPost, action, map[string]string{
		"User-Agent":   netguard.BrowserUserAgent,
		"Content-Type": "application/x-www-form-urlencoded",
		"Cookie":       jar.String(),
		"Referer":      loginURL,
	}, form.Encode())
	if err != nil {
		return "", err
	}
	jar.merge(res)

	// The subscriber flow has about four hops.
	cur := action
	for hops := 0; res.StatusCode >= 300 && res.StatusCode < 400 && hops < nrcMaxRedirect; hops++ {
		loc := res.Header.Get("Location")
		drain(res)
		if loc == "" {
			break
		}
		next, err := resolveRef(cur, loc)
		if err != nil {
			return "", fmt.Errorf("NRC login redirect: %w", err)
		}
		cur = next
		res, err = e.nrcDo(ctx, http.MethodGet, cur, map[string]string{"User-Agent": netguard.BrowserUserAgent, "Cookie": jar.String()}, "")
		if err != nil {
			return "", err
		}
		jar.merge(res)
	}
	drain(res)

	cookies := jar.String()
	if !strings.Contains(cookies, nrcSessionName) {
		e.Log.Warn("NRC: " + nrcSessionName + " cookie not found, full text may not unlock")
		if cookies == "" {
			return "", errors.New("NRC login set no cookies")
		}
	}
	e.Log.Info("NRC login complete", "has_session_id", strings.Contains(cookies, nrcSessionName))
	return cookies, nil
}

// readCappedPage reads a small page (the login form) with a 1 MiB cap.
func readCappedPage(res *http.Response) (string, error) {
	defer res.Body.Close()
	return netguard.ReadTextCapped(res, 1<<20)
}
