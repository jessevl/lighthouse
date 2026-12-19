// @file fetch.go
// @description The shared HTTP client for outbound requests: User-Agent and header sets, per-domain pacing (500 ms gap, two at a time), a 15 s timeout, capped body reads, and SafeFetch, the only way to fetch a URL a user gave us (name check, resolved-address check and a redirect check on every hop).
// Used by: internal/feeds (RSS source, discovery, icons, resolve, chapters, the full-text extractor).
//
// The dialer resolves the name itself and refuses a blocked address at
// connect time (DNS rebinding between the check and the connection); the timeout covers the whole exchange including
// the body; Accept-Encoding and Connection are left to Go's transport, which
// negotiates gzip and decompresses itself; no proxy environment is honoured, because a proxy would see the target
// name instead of our address check.
package netguard

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"syscall"
	"time"

	"lighthouse/internal/httperr"
)

// User agents and limits shared by every fetch.
const (
	BrowserUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36"
	BotUserAgent     = "Lighthouse/1.0 (+https://github.com/jessevl/lighthouse)"

	DefaultTimeout   = 15 * time.Second
	MaxResponseBytes = 15 * 1024 * 1024
	MaxHTMLBytes     = 5 * 1024 * 1024
	MaxRedirects     = 5

	FeedAccept = "application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, */*"
	// Chrome 136's navigation Accept header; bot detection checks for the whole string.
	HTMLAccept = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7"

	lookupTimeout = 5 * time.Second
)

// HostResolver resolves a name to every address it has. Tests replace it so they never touch the network.
type HostResolver func(ctx context.Context, host string) ([]string, error)

// SystemResolver uses the operating system's resolver with a 5 s limit.
func SystemResolver(ctx context.Context, host string) ([]string, error) {
	ctx, cancel := context.WithTimeout(ctx, lookupTimeout)
	defer cancel()
	addrs, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, fmt.Errorf("DNS lookup timed out for %s", host)
		}
		return nil, err
	}
	out := make([]string, 0, len(addrs))
	for _, a := range addrs {
		out = append(out, a.IP.String())
	}
	return out, nil
}

// Client holds what a fetch needs. The zero value is not usable; use New.
type Client struct {
	// Resolver answers name lookups (default SystemResolver).
	Resolver HostResolver
	// AllowPrivate reads ALLOW_PRIVATE_NETWORK_FEEDS (default: never).
	AllowPrivate func() bool
	// Transport replaces the hardened default; tests set a fake web here.
	Transport http.RoundTripper
	// DisableThrottle turns the per-domain pacing off for every request (tests).
	DisableThrottle bool

	once      sync.Once
	transport http.RoundTripper
	throttle  throttle
}

// New returns a Client with the system resolver and no private-network opt-out.
func New() *Client {
	return &Client{Resolver: SystemResolver, AllowPrivate: func() bool { return false }}
}

func (c *Client) allowPrivate() bool { return c.AllowPrivate != nil && c.AllowPrivate() }

func (c *Client) resolve(ctx context.Context, host string) ([]string, error) {
	host = strings.TrimSuffix(strings.TrimPrefix(host, "["), "]")
	if _, ok := ParseIPv4(host); ok {
		return []string{host}, nil
	}
	if _, ok := ParseIPv6(host); ok {
		return []string{host}, nil
	}
	r := c.Resolver
	if r == nil {
		r = SystemResolver
	}
	return r(ctx, host)
}

// ValidateFeedURL refuses a URL by its name: http(s) only, and not a blocked name or address literal. It cannot see
// what a public name resolves to; AssertPublicURL and SafeFetch add that. An empty URL passes.
func (c *Client) ValidateFeedURL(raw string) error {
	if raw == "" {
		return nil
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme == "" {
		return httperr.BadRequest("Invalid URL: " + raw)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return httperr.BadRequest("Unsupported URL scheme: " + u.Scheme + ":")
	}
	if u.Hostname() == "" {
		return httperr.BadRequest("Invalid URL: " + raw)
	}
	switch HostBlockReason(u.Hostname()) {
	case ReasonAlways:
		return httperr.BadRequest("Feed URLs pointing to metadata, link-local or reserved addresses are not allowed")
	case ReasonPrivate:
		if !c.allowPrivate() {
			return httperr.BadRequest("Feed URLs pointing to localhost or private networks are not allowed")
		}
	}
	return nil
}

// AssertPublicURL is ValidateFeedURL plus every address the host resolves to. A failed lookup is an error unless
// lookupFailureAllowed, which routes use so a feed whose host is down for a moment can still be saved and the
// scheduler reports the error.
func (c *Client) AssertPublicURL(ctx context.Context, raw string, lookupFailureAllowed bool) error {
	if err := c.ValidateFeedURL(raw); err != nil {
		return err
	}
	if raw == "" {
		return nil
	}
	u, _ := url.Parse(raw)
	host := u.Hostname()
	addrs, err := c.resolve(ctx, host)
	if err != nil {
		if lookupFailureAllowed {
			return nil
		}
		return fmt.Errorf("Could not resolve %s: %w", host, err)
	}
	for _, a := range addrs {
		if IsBlockedAddress(a, c.allowPrivate()) {
			return httperr.BadRequest(host + " resolves to a private or reserved address, which is not allowed")
		}
	}
	return nil
}

// defaultTransport resolves names itself and dials only addresses that pass the check.
func (c *Client) defaultTransport() http.RoundTripper {
	c.once.Do(func() {
		if c.Transport != nil {
			c.transport = c.Transport
			return
		}
		dialer := &net.Dialer{
			Timeout: 10 * time.Second,
			// The last line of defence: whatever address the connection really goes to is checked.
			Control: func(_, address string, _ syscall.RawConn) error {
				host, _, err := net.SplitHostPort(address)
				if err != nil {
					return err
				}
				if IsBlockedAddress(host, c.allowPrivate()) {
					return httperr.BadRequest(host + " is a private or reserved address, which is not allowed")
				}
				return nil
			},
		}
		c.transport = &http.Transport{
			DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
				host, port, err := net.SplitHostPort(addr)
				if err != nil {
					return nil, err
				}
				addrs, err := c.resolve(ctx, host)
				if err != nil {
					return nil, err
				}
				for _, a := range addrs {
					if IsBlockedAddress(a, c.allowPrivate()) {
						return nil, httperr.BadRequest(host + " resolves to a private or reserved address, which is not allowed")
					}
				}
				var last error
				for _, a := range addrs {
					conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(a, port))
					if err == nil {
						return conn, nil
					}
					last = err
				}
				if last == nil {
					last = fmt.Errorf("no address for %s", host)
				}
				return nil, last
			},
			TLSHandshakeTimeout:   10 * time.Second,
			MaxIdleConns:          50,
			MaxIdleConnsPerHost:   2,
			IdleConnTimeout:       30 * time.Second,
			ResponseHeaderTimeout: 0,
			ForceAttemptHTTP2:     true,
		}
	})
	return c.transport
}

// Request is one outbound call.
type Request struct {
	Method  string
	Headers map[string]string
	Body    io.Reader
	// Timeout covers the whole exchange (default 15 s).
	Timeout time.Duration
	// DomainDelay is the minimum gap between requests to one domain (default 500 ms); DomainConcurrency the cap on
	// requests in flight to it (default 2); SkipThrottle turns both off (trusted or local URLs, tests).
	DomainDelay       time.Duration
	DomainConcurrency int
	SkipThrottle      bool
	// Redirect is "follow" (default), "manual" (the 3xx comes back) or "error".
	Redirect string
}

// cancelBody ends the request's context when the caller is done with the body.
type cancelBody struct {
	io.ReadCloser
	cancel context.CancelFunc
}

func (b cancelBody) Close() error {
	err := b.ReadCloser.Close()
	b.cancel()
	return err
}

// ThrottledFetch paces the request per domain, applies the timeout and the default headers, and never follows a
// redirect itself. It does not check the address: use it for fixed outside services only (iTunes, SponsorBlock,
// youtube.com); a URL from a user goes through SafeFetch.
func (c *Client) ThrottledFetch(ctx context.Context, rawURL string, r Request) (*http.Response, error) {
	timeout := r.Timeout
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	if !r.SkipThrottle && !c.DisableThrottle {
		delay, conc := r.DomainDelay, r.DomainConcurrency
		if delay <= 0 {
			delay = 500 * time.Millisecond
		}
		if conc <= 0 {
			conc = 2
		}
		release, err := c.throttle.acquire(ctx, domainOf(rawURL), delay, conc)
		if err != nil {
			cancel()
			return nil, err
		}
		defer release()
	}
	method := r.Method
	if method == "" {
		method = http.MethodGet
	}
	req, err := http.NewRequestWithContext(ctx, method, rawURL, r.Body)
	if err != nil {
		cancel()
		return nil, err
	}
	for k, v := range r.Headers {
		req.Header.Set(k, v)
	}
	client := &http.Client{
		Transport:     c.defaultTransport(),
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	res, err := client.Do(req)
	if err != nil {
		cancel()
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, fmt.Errorf("Request timed out fetching %s: %w", domainOf(rawURL), err)
		}
		return nil, fmt.Errorf("Network error fetching %s: %w", domainOf(rawURL), err)
	}
	res.Body = cancelBody{ReadCloser: res.Body, cancel: cancel}
	return res, nil
}

func isRedirect(status int) bool {
	switch status {
	case 301, 302, 303, 307, 308:
		return true
	}
	return false
}

// SafeFetch is ThrottledFetch for a URL from a user. Each hop's URL passes AssertPublicURL before it is requested.
// With Redirect "manual" the caller gets the 3xx back and follows it itself (calling SafeFetch again, so that hop is
// checked too); otherwise redirects are followed here, up to MaxRedirects, and the final response's Request.URL is
// the URL it came from.
func (c *Client) SafeFetch(ctx context.Context, rawURL string, r Request) (*http.Response, error) {
	mode := r.Redirect
	if mode == "" {
		mode = "follow"
	}
	current := rawURL
	for hop := 0; hop <= MaxRedirects; hop++ {
		if err := c.AssertPublicURL(ctx, current, false); err != nil {
			return nil, err
		}
		res, err := c.ThrottledFetch(ctx, current, r)
		if err != nil {
			return nil, err
		}
		if !isRedirect(res.StatusCode) || mode == "manual" {
			return res, nil
		}
		location := res.Header.Get("Location")
		if location == "" {
			return res, nil
		}
		_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10))
		res.Body.Close()
		if mode == "error" {
			return nil, fmt.Errorf("Redirected from %s where no redirect was allowed", domainOf(current))
		}
		base, err := url.Parse(current)
		if err != nil {
			return nil, err
		}
		next, err := base.Parse(location)
		if err != nil {
			return nil, fmt.Errorf("Bad redirect from %s: %w", domainOf(current), err)
		}
		current = next.String()
	}
	return nil, fmt.Errorf("Too many redirects from %s", domainOf(rawURL))
}

// ReadCapped reads a body, stopping at maxBytes (the rest is dropped). maxBytes <= 0 means MaxResponseBytes.
func ReadCapped(res *http.Response, maxBytes int64) ([]byte, error) {
	if res == nil || res.Body == nil {
		return nil, nil
	}
	if maxBytes <= 0 {
		maxBytes = MaxResponseBytes
	}
	return io.ReadAll(io.LimitReader(res.Body, maxBytes))
}

// ReadTextCapped is ReadCapped as text, invalid UTF-8 replaced as a TextDecoder does.
func ReadTextCapped(res *http.Response, maxBytes int64) (string, error) {
	b, err := ReadCapped(res, maxBytes)
	if err != nil {
		return "", err
	}
	return strings.ToValidUTF8(string(b), "�"), nil
}

func domainOf(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" {
		return "unknown"
	}
	return strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
}

// FeedHeaderSource is what FeedFetchHeaders reads from a feed.
type FeedHeaderSource struct {
	ETag, LastModified string
	IgnoreHTTPCache    bool
	UserAgent, Cookie  string
	Username, Password string
}

// FeedFetchHeaders are the headers of a feed request: conditional GET unless ignored, the feed's own agent, cookie and credentials.
func FeedFetchHeaders(f FeedHeaderSource) map[string]string {
	ua := f.UserAgent
	if ua == "" {
		ua = BrowserUserAgent
	}
	h := map[string]string{"Accept": FeedAccept, "User-Agent": ua}
	if !f.IgnoreHTTPCache {
		if f.ETag != "" {
			h["If-None-Match"] = f.ETag
		}
		if f.LastModified != "" {
			h["If-Modified-Since"] = f.LastModified
		}
	}
	if f.Username != "" && f.Password != "" {
		h["Authorization"] = "Basic " + base64.StdEncoding.EncodeToString([]byte(f.Username+":"+f.Password))
	}
	if f.Cookie != "" {
		h["Cookie"] = f.Cookie
	}
	return h
}

// HTMLFetchHeaders are the headers of a page request as a browser navigation sends them; the Chrome client hints
// only go with the real browser agent, not with bot agents.
func HTMLFetchHeaders(userAgent, cookie, referer string) map[string]string {
	ua := userAgent
	if ua == "" {
		ua = BrowserUserAgent
	}
	isChrome := strings.Contains(ua, "Chrome/") && !strings.Contains(ua, "Googlebot") && !strings.Contains(ua, "Lighthouse")
	site := "none"
	if referer != "" {
		site = "cross-site"
	}
	h := map[string]string{
		"Accept":                    HTMLAccept,
		"Accept-Language":           "en-US,en;q=0.9,nl;q=0.8",
		"User-Agent":                ua,
		"Cache-Control":             "max-age=0",
		"Upgrade-Insecure-Requests": "1",
		"Sec-Fetch-Dest":            "document",
		"Sec-Fetch-Mode":            "navigate",
		"Sec-Fetch-Site":            site,
		"Sec-Fetch-User":            "?1",
	}
	if isChrome {
		h["Sec-Ch-Ua"] = `"Chromium";v="136", "Google Chrome";v="136", "Not.A/Brand";v="99"`
		h["Sec-Ch-Ua-Mobile"] = "?0"
		h["Sec-Ch-Ua-Platform"] = `"macOS"`
	}
	if cookie != "" {
		h["Cookie"] = cookie
	}
	if referer != "" {
		h["Referer"] = referer
	}
	return h
}
