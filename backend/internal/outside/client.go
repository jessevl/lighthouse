// @file client.go
// @description The HTTP client for Lighthouse's fixed outside services (Hacker News through Algolia, Reddit, SponsorBlock, iTunes, iptv-org and the TV guide's files): a thin layer over netguard.Client.ThrottledFetch that adds per-host gaps, the status mapping and reads capped in size. Get reads the whole body; Open streams a large one and can ask whether it changed since the last read (ETag, Last-Modified), so an unchanged file is neither downloaded nor read again. Hosts are fixed in code, never taken from a user; netguard's dialer still refuses private and reserved addresses at connect time, so a poisoned name or a redirect cannot reach the local network.
// Used by: internal/outside (comments), internal/sponsorblock, internal/podcasts, internal/tv, internal/server.
//
// Pacing, the transport, timeouts and the redirect cap are netguard's; a URL taken from a user never goes through
// here (that is netguard.Client.SafeFetch).
package outside

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"

	"lighthouse/internal/netguard"
)

// DefaultUserAgent identifies Lighthouse; Reddit refuses requests without a meaningful one.
const DefaultUserAgent = "Lighthouse/1.0 (+https://github.com/jessevl/lighthouse)"

// Errors callers map to a response.
var (
	// ErrNotFound is an upstream 404.
	ErrNotFound = errors.New("outside: not found upstream")
	// ErrUnavailable is any other failure: a timeout, a refusal, a 5xx, a too-large body, an unreadable one.
	ErrUnavailable = errors.New("outside: upstream unavailable")
)

// Client fetches from fixed hosts.
type Client struct {
	// Guard is the shared outbound client (transport, pacing, address check at connect time).
	Guard *netguard.Client
	// UserAgent is sent on every request.
	UserAgent string
	// Gap returns the minimum time between two requests to a host (host name). Nil means DefaultGap; 0 means no pacing.
	Gap func(host string) time.Duration
}

// DefaultGap is the pause between requests to one host. Reddit allows few unauthenticated requests, so it gets more.
func DefaultGap(host string) time.Duration {
	switch host {
	case "www.reddit.com", "reddit.com":
		return time.Second
	case "hn.algolia.com":
		return 100 * time.Millisecond
	}
	return 500 * time.Millisecond
}

// NewClient returns a Client on a netguard client (nil: a private one). Production passes the server's one client, so
// the pacing of a domain is shared with the feed fetcher.
func NewClient(guard *netguard.Client) *Client {
	if guard == nil {
		guard = netguard.New()
	}
	return &Client{Guard: guard, UserAgent: DefaultUserAgent, Gap: DefaultGap}
}

// Get fetches rawURL (https in production) after the host's pacing and returns at most max bytes of body. A body
// larger than max is an error (ErrUnavailable), not a truncated answer, so cut-off JSON is never parsed. Status 404 is
// ErrNotFound; any other non-2xx is ErrUnavailable. timeout bounds the whole call, redirects included.
func (c *Client) Get(ctx context.Context, rawURL string, max int64, timeout time.Duration, accept string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	res, err := c.open(ctx, rawURL, timeout, accept, Validators{})
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	body, err := netguard.ReadCapped(res, max+1)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	if int64(len(body)) > max {
		return nil, fmt.Errorf("%w: response over %d bytes", ErrUnavailable, max)
	}
	return body, nil
}

// Validators are what a response says about its version (ETag, Last-Modified); sent back, they ask the host whether
// the resource changed since.
type Validators struct {
	ETag         string
	LastModified string
}

// Empty reports whether there is nothing to ask with.
func (v Validators) Empty() bool { return v.ETag == "" && v.LastModified == "" }

// ErrNotModified is a host's answer to a conditional request: the resource is unchanged.
var ErrNotModified = errors.New("outside: not modified")

// Open is Get for large bodies read as they arrive: the body is handed back as a stream that fails once it passes max
// bytes, with the response's validators. With validators in since, the request is conditional, and an unchanged
// resource is ErrNotModified. timeout bounds the whole call, reading the body included; the caller closes the body.
func (c *Client) Open(ctx context.Context, rawURL string, max int64, timeout time.Duration, accept string, since Validators) (io.ReadCloser, Validators, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	res, err := c.open(ctx, rawURL, timeout, accept, since)
	if err != nil {
		cancel()
		return nil, Validators{}, err
	}
	got := Validators{ETag: res.Header.Get("ETag"), LastModified: res.Header.Get("Last-Modified")}
	return &cappedBody{r: res.Body, left: max, max: max, cancel: cancel}, got, nil
}

// open sends the request, follows up to three redirects and maps the status; on success the caller closes the body.
func (c *Client) open(ctx context.Context, rawURL string, timeout time.Duration, accept string, since Validators) (*http.Response, error) {
	u, err := url.Parse(rawURL)
	if err != nil || u.Host == "" {
		return nil, fmt.Errorf("%w: bad URL", ErrUnavailable)
	}
	headers := map[string]string{"User-Agent": c.UserAgent}
	if accept != "" {
		headers["Accept"] = accept
	}
	if since.ETag != "" {
		headers["If-None-Match"] = since.ETag
	}
	if since.LastModified != "" {
		headers["If-Modified-Since"] = since.LastModified
	}
	gap := DefaultGap(u.Hostname())
	if c.Gap != nil {
		gap = c.Gap(u.Hostname())
	}
	req := netguard.Request{Headers: headers, Timeout: timeout, SkipThrottle: gap <= 0, DomainDelay: gap, DomainConcurrency: 4}

	var res *http.Response
	current := rawURL
	for hop := 0; ; hop++ {
		res, err = c.Guard.ThrottledFetch(ctx, current, req)
		if err != nil {
			return nil, fmt.Errorf("%w: %v", ErrUnavailable, err)
		}
		loc := res.Header.Get("Location")
		if res.StatusCode < 300 || res.StatusCode > 399 || res.StatusCode == http.StatusNotModified || loc == "" {
			break
		}
		drain(res)
		if hop >= 3 {
			return nil, fmt.Errorf("%w: too many redirects", ErrUnavailable)
		}
		next, err := u.Parse(loc)
		if err != nil {
			return nil, fmt.Errorf("%w: bad redirect", ErrUnavailable)
		}
		current = next.String()
	}
	switch {
	case res.StatusCode == http.StatusNotModified && !since.Empty():
		drain(res)
		return nil, ErrNotModified
	case res.StatusCode == http.StatusNotFound:
		drain(res)
		return nil, ErrNotFound
	case res.StatusCode < 200 || res.StatusCode > 299:
		drain(res)
		return nil, fmt.Errorf("%w: status %d", ErrUnavailable, res.StatusCode)
	}
	return res, nil
}

// cappedBody is Open's body: reading past max is an error (never a quiet cut), and closing ends the call's context.
type cappedBody struct {
	r         io.ReadCloser
	left, max int64
	cancel    context.CancelFunc
}

func (b *cappedBody) Read(p []byte) (int, error) {
	if b.left <= 0 {
		// One byte more tells a body of exactly max bytes from a longer one.
		var one [1]byte
		if n, _ := b.r.Read(one[:]); n > 0 {
			return 0, fmt.Errorf("%w: response over %d bytes", ErrUnavailable, b.max)
		}
		return 0, io.EOF
	}
	if int64(len(p)) > b.left {
		p = p[:b.left]
	}
	n, err := b.r.Read(p)
	b.left -= int64(n)
	return n, err
}

func (b *cappedBody) Close() error {
	err := b.r.Close()
	b.cancel()
	return err
}

func drain(res *http.Response) {
	io.Copy(io.Discard, io.LimitReader(res.Body, 4096))
	res.Body.Close()
}
