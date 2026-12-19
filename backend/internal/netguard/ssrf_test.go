// @file ssrf_test.go
// @description Tests of address ranges, names, the resolved-address check and the guarded fetch's redirect re-check, and the dial check against DNS rebinding.
package netguard

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"lighthouse/internal/httperr"
)

const publicAddr = "93.184.215.14"

func publicResolver(_ context.Context, _ string) ([]string, error) { return []string{publicAddr}, nil }

func newClient(allowPrivate bool) *Client {
	c := New()
	c.Resolver = publicResolver
	c.AllowPrivate = func() bool { return allowPrivate }
	return c
}

func TestAddressRanges(t *testing.T) {
	cases := map[BlockReason][]string{
		ReasonPrivate: {
			"127.0.0.1", "127.1.2.3", "127.255.255.254", "10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.1",
			"100.64.0.1", "100.127.255.255", "192.0.0.8", "198.18.0.1",
			"::1", "fc00::1", "fd12:3456::1", "fec0::1",
			"::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "::ffff:c0a8:101", "::10.0.0.1",
			"64:ff9b::a00:1", "2002:c0a8:101::1",
		},
		ReasonAlways: {
			"0.0.0.0", "0.1.2.3", "169.254.169.254", "169.254.0.1", "224.0.0.1", "239.255.255.250", "240.0.0.1", "255.255.255.255",
			"::", "fe80::1", "febf::1", "ff02::1", "::ffff:169.254.169.254", "[fe80::1%25eth0]",
		},
		ReasonNone: {
			"93.184.215.14", "8.8.8.8", "172.32.0.1", "172.15.255.255", "100.63.255.255", "100.128.0.1", "192.169.0.1",
			"2606:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8", "64:ff9b::808:808",
		},
	}
	for want, ips := range cases {
		for _, ip := range ips {
			if got := AddressBlockReason(ip); got != want {
				t.Errorf("%s: got %q, want %q", ip, got, want)
			}
		}
	}
}

func TestParseIPv6(t *testing.T) {
	if g, ok := ParseIPv6("::1"); !ok || g != [8]int{0, 0, 0, 0, 0, 0, 0, 1} {
		t.Errorf("::1 -> %v %v", g, ok)
	}
	if g, ok := ParseIPv6("[::ffff:1.2.3.4]"); !ok || g != [8]int{0, 0, 0, 0, 0, 0xffff, 0x102, 0x304} {
		t.Errorf("mapped -> %v %v", g, ok)
	}
	if g, ok := ParseIPv6("1:2:3:4:5:6:7:8"); !ok || g != [8]int{1, 2, 3, 4, 5, 6, 7, 8} {
		t.Errorf("full -> %v %v", g, ok)
	}
	for _, bad := range []string{"1::2::3", "1:2:3:4:5:6:7:8:9", "example.com"} {
		if _, ok := ParseIPv6(bad); ok {
			t.Errorf("%q parsed", bad)
		}
	}
}

func TestAllowPrivateNetworkNeverLinkLocal(t *testing.T) {
	for _, c := range []struct {
		ip    string
		allow bool
		want  bool
	}{
		{"192.168.1.10", false, true}, {"192.168.1.10", true, false}, {"127.0.0.1", true, false},
		{"169.254.169.254", true, true}, {"fe80::1", true, true}, {"8.8.8.8", false, false},
	} {
		if got := IsBlockedAddress(c.ip, c.allow); got != c.want {
			t.Errorf("%s allow=%v: got %v", c.ip, c.allow, got)
		}
	}
}

func TestHostNames(t *testing.T) {
	for host, want := range map[string]BlockReason{
		"localhost": ReasonPrivate, "app.localhost": ReasonPrivate, "nas.local": ReasonPrivate, "LOCALHOST.": ReasonPrivate,
		"metadata.google.internal": ReasonAlways, "example.com": ReasonNone,
	} {
		if got := HostBlockReason(host); got != want {
			t.Errorf("%s: got %q want %q", host, got, want)
		}
	}
}

func TestValidateFeedURL(t *testing.T) {
	c := newClient(false)
	for _, u := range []string{"https://example.com/feed.xml", "http://blog.example.org/rss", "https://feeds.feedburner.com/test", "", "http://172.32.0.1/feed"} {
		if err := c.ValidateFeedURL(u); err != nil {
			t.Errorf("%q refused: %v", u, err)
		}
	}
	for _, u := range []string{
		"file:///etc/passwd", "ftp://example.com/feed", "javascript:alert(1)", "http://localhost/feed", "http://localhost:3000/feed",
		"http://127.0.0.1/feed", "http://[::1]/feed", "http://0.0.0.0/feed", "http://myhost.local/feed",
		"http://10.0.0.1/feed", "http://10.255.255.255/feed", "http://172.16.0.1/feed", "http://172.31.255.255/feed",
		"http://192.168.1.1/feed", "http://192.168.0.100/feed", "http://169.254.1.1/feed", "http://169.254.169.254/latest/meta-data",
		"http://metadata.google.internal/computeMetadata", "not-a-url",
		// The rest of 127/8, other spellings of loopback, IPv6 private ranges and IPv4-mapped IPv6.
		"http://127.0.0.2/feed", "http://127.1/feed", "http://2130706433/feed", "http://0x7f.0.0.1/feed", "http://0177.0.0.1/feed",
		"http://[fd00::1]/feed", "http://[fe80::1]/feed", "http://[::ffff:127.0.0.1]/feed", "http://100.64.1.1/",
	} {
		err := c.ValidateFeedURL(u)
		if err == nil {
			t.Errorf("%q allowed", u)
			continue
		}
		if _, ok := httperr.As(err); !ok {
			t.Errorf("%q: not an httperr: %v", u, err)
		}
	}
}

func TestValidateFeedURLOptOut(t *testing.T) {
	c := newClient(true)
	for _, u := range []string{"http://192.168.1.5:8080/feed", "http://localhost:8080/feed"} {
		if err := c.ValidateFeedURL(u); err != nil {
			t.Errorf("%q refused with the opt-out: %v", u, err)
		}
	}
	for _, u := range []string{"http://169.254.169.254/latest", "http://metadata.google.internal/"} {
		if err := c.ValidateFeedURL(u); err == nil {
			t.Errorf("%q allowed with the opt-out", u)
		}
	}
}

func TestAssertPublicURL(t *testing.T) {
	ctx := context.Background()
	c := newClient(false)
	c.Resolver = func(_ context.Context, h string) ([]string, error) {
		if h == "evil.example" {
			return []string{publicAddr, "10.0.0.5"}, nil
		}
		return []string{publicAddr}, nil
	}
	if err := c.AssertPublicURL(ctx, "https://evil.example/feed", false); err == nil || !strings.Contains(err.Error(), "private or reserved") {
		t.Errorf("evil.example: %v", err)
	}
	if err := c.AssertPublicURL(ctx, "https://fine.example/feed", false); err != nil {
		t.Errorf("fine.example: %v", err)
	}

	c.Resolver = func(context.Context, string) ([]string, error) { return []string{"::ffff:127.0.0.1"}, nil }
	if err := c.AssertPublicURL(ctx, "https://sneaky.example/", false); err == nil || !strings.Contains(err.Error(), "private or reserved") {
		t.Errorf("mapped loopback: %v", err)
	}

	c.Resolver = func(context.Context, string) ([]string, error) { return nil, errors.New("ENOTFOUND") }
	if err := c.AssertPublicURL(ctx, "https://gone.example/", false); err == nil || !strings.Contains(err.Error(), "Could not resolve") {
		t.Errorf("failed lookup: %v", err)
	}
	if err := c.AssertPublicURL(ctx, "https://gone.example/", true); err != nil {
		t.Errorf("lookup failure allowed: %v", err)
	}

	c = newClient(true)
	c.Resolver = func(context.Context, string) ([]string, error) { return []string{"192.168.1.20"}, nil }
	if err := c.AssertPublicURL(ctx, "http://nas.example/feed", false); err != nil {
		t.Errorf("private with opt-out: %v", err)
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

type fakeRoute struct {
	status   int
	location string
	body     string
}

// serve installs a fake web on c: each URL answers with a status and an optional Location. It returns what was asked.
func serve(c *Client, routes map[string]fakeRoute) *[]string {
	asked := &[]string{}
	c.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
		*asked = append(*asked, r.URL.String())
		rt, ok := routes[r.URL.String()]
		if !ok {
			rt = fakeRoute{status: 404}
		}
		h := http.Header{}
		if rt.location != "" {
			h.Set("Location", rt.location)
		}
		return &http.Response{StatusCode: rt.status, Header: h, Body: io.NopCloser(strings.NewReader(rt.body)), Request: r}, nil
	})
	return asked
}

func TestSafeFetchFollowsToPublic(t *testing.T) {
	c := newClient(false)
	asked := serve(c, map[string]fakeRoute{
		"https://a.example/feed": {status: 301, location: "https://b.example/feed"},
		"https://b.example/feed": {status: 200, body: "ok"},
	})
	res, err := c.SafeFetch(context.Background(), "https://a.example/feed", Request{SkipThrottle: true})
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != 200 || string(body) != "ok" || res.Request.URL.String() != "https://b.example/feed" {
		t.Errorf("got %d %q from %s", res.StatusCode, body, res.Request.URL)
	}
	if strings.Join(*asked, ",") != "https://a.example/feed,https://b.example/feed" {
		t.Errorf("asked %v", *asked)
	}
}

func TestSafeFetchRechecksEveryHop(t *testing.T) {
	c := newClient(false)
	asked := serve(c, map[string]fakeRoute{"https://a.example/feed": {status: 302, location: "http://127.0.0.1:3011/v1/me"}})
	if _, err := c.SafeFetch(context.Background(), "https://a.example/feed", Request{SkipThrottle: true}); err == nil || !strings.Contains(err.Error(), "private") {
		t.Errorf("literal private redirect: %v", err)
	}
	if len(*asked) != 1 {
		t.Errorf("asked %v", *asked)
	}

	c = newClient(false)
	c.Resolver = func(_ context.Context, h string) ([]string, error) {
		if h == "inside.example" {
			return []string{"fd00::5"}, nil
		}
		return []string{publicAddr}, nil
	}
	asked = serve(c, map[string]fakeRoute{"https://a.example/feed": {status: 307, location: "https://inside.example/admin"}})
	if _, err := c.SafeFetch(context.Background(), "https://a.example/feed", Request{SkipThrottle: true}); err == nil || !strings.Contains(err.Error(), "private or reserved") {
		t.Errorf("resolving-private redirect: %v", err)
	}
	if len(*asked) != 1 {
		t.Errorf("asked %v", *asked)
	}
}

func TestSafeFetchRelativeLocation(t *testing.T) {
	c := newClient(false)
	asked := serve(c, map[string]fakeRoute{
		"https://a.example/old": {status: 308, location: "/new"},
		"https://a.example/new": {status: 200},
	})
	res, err := c.SafeFetch(context.Background(), "https://a.example/old", Request{SkipThrottle: true})
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("%v %v", res, err)
	}
	res.Body.Close()
	if (*asked)[1] != "https://a.example/new" {
		t.Errorf("asked %v", *asked)
	}
}

func TestSafeFetchGivesUpAfterMaxRedirects(t *testing.T) {
	c := newClient(false)
	routes := map[string]fakeRoute{}
	for i := 0; i <= MaxRedirects+1; i++ {
		routes["https://a.example/"+itoa(i)] = fakeRoute{status: 302, location: "https://a.example/" + itoa(i+1)}
	}
	asked := serve(c, routes)
	if _, err := c.SafeFetch(context.Background(), "https://a.example/0", Request{SkipThrottle: true}); err == nil || !strings.Contains(err.Error(), "Too many redirects") {
		t.Errorf("got %v", err)
	}
	if len(*asked) != MaxRedirects+1 {
		t.Errorf("asked %d, want %d", len(*asked), MaxRedirects+1)
	}
}

func itoa(i int) string { return strconv.Itoa(i) }

func TestSafeFetchManualReturnsRedirect(t *testing.T) {
	c := newClient(false)
	serve(c, map[string]fakeRoute{"https://a.example/feed": {status: 302, location: "http://10.0.0.1/"}})
	res, err := c.SafeFetch(context.Background(), "https://a.example/feed", Request{SkipThrottle: true, Redirect: "manual"})
	if err != nil || res.StatusCode != 302 {
		t.Fatalf("%v %v", res, err)
	}
	res.Body.Close()
}

func TestSafeFetchRefusesFirstURLBeforeAnyRequest(t *testing.T) {
	c := newClient(false)
	asked := serve(c, nil)
	if _, err := c.SafeFetch(context.Background(), "http://[::ffff:7f00:1]/", Request{SkipThrottle: true}); err == nil {
		t.Error("allowed")
	}
	if len(*asked) != 0 {
		t.Errorf("asked %v", *asked)
	}
}

// DNS rebinding: the first lookup (the check) answers a public address, the second (the dial) a loopback one. The
// real transport must refuse the connection, and never reach the test server.
func TestDialRefusesRebindToLoopback(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { hits.Add(1) }))
	defer srv.Close()
	port := srv.Listener.Addr().String()[strings.LastIndex(srv.Listener.Addr().String(), ":")+1:]

	c := newClient(false)
	var calls atomic.Int32
	c.Resolver = func(context.Context, string) ([]string, error) {
		if calls.Add(1) == 1 {
			return []string{publicAddr}, nil
		}
		return []string{"127.0.0.1"}, nil
	}
	_, err := c.SafeFetch(context.Background(), "http://rebind.example:"+port+"/", Request{SkipThrottle: true, Timeout: 3 * time.Second})
	if err == nil || !strings.Contains(err.Error(), "private or reserved") {
		t.Fatalf("got %v", err)
	}
	if hits.Load() != 0 {
		t.Error("the server was reached")
	}
}

// With the opt-out a real loopback server is reachable through the real transport (what the handler tests rely on).
func TestRealTransportReachesLoopbackWithOptOut(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("hello")) }))
	defer srv.Close()
	c := newClient(true)
	res, err := c.SafeFetch(context.Background(), srv.URL, Request{SkipThrottle: true})
	if err != nil {
		t.Fatal(err)
	}
	b, _ := ReadTextCapped(res, 0)
	res.Body.Close()
	if b != "hello" {
		t.Errorf("got %q", b)
	}
	c = newClient(false)
	if _, err := c.SafeFetch(context.Background(), srv.URL, Request{SkipThrottle: true}); err == nil {
		t.Error("loopback allowed without the opt-out")
	}
}

func TestReadTextCapped(t *testing.T) {
	res := &http.Response{Body: io.NopCloser(strings.NewReader(strings.Repeat("a", 100)))}
	got, _ := ReadTextCapped(res, 10)
	if got != strings.Repeat("a", 10) {
		t.Errorf("got %q", got)
	}
	res = &http.Response{Body: io.NopCloser(strings.NewReader("ok\xffx"))}
	if got, _ := ReadTextCapped(res, 0); got != "ok�x" {
		t.Errorf("got %q", got)
	}
}
