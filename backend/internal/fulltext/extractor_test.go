// @file extractor_test.go
// @description Tests of fetching and extraction through the fake web: site cookies and referers, the feed's own cookie and agent, consent-wall sites, consent redirects, bot-challenge pages, redirects (by hand, each hop checked), size and charset, the predefined and custom rules, the standfirst, and the Extractor seam's results. No network.
// Used by: go test.
package fulltext

import (
	"context"
	"strings"
	"testing"

	"lighthouse/internal/feeds"
	"lighthouse/internal/netguard"
)

func extractErr(t *testing.T, e *Extractor, u string, o feeds.ExtractOptions) error {
	t.Helper()
	_, err := e.ExtractResult(context.Background(), u, o)
	return err
}

func TestExtractThroughTheSeam(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.host("news.example.org", page(fixture(t, "generic-news.html")))
	got, err := e.Extract(context.Background(), "https://news.example.org/2026/11/depot", feeds.ExtractOptions{})
	if err != nil || got == nil {
		t.Fatalf("got %v, err %v", got, err)
	}
	contains(t, got.Content, "voted nine to four")
	lacks(t, got.Content, "Be the first to comment")
	lacks(t, got.Content, "Related")
	lacks(t, got.Content, "dataLayer")
	if got.ImageURL != "https://news.example.org/media/depot-wide.jpg" {
		t.Errorf("image: %s", got.ImageURL)
	}
}

func TestAPageWithNoArticleIsNilNil(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.host("empty.example.org", page("<html><body></body></html>"))
	got, err := e.Extract(context.Background(), "https://empty.example.org/x", feeds.ExtractOptions{})
	if got != nil || err != nil {
		t.Errorf("got %v, %v", got, err)
	}
	if got, err := e.Extract(context.Background(), "", feeds.ExtractOptions{}); got != nil || err != nil {
		t.Errorf("empty url: %v, %v", got, err)
	}
}

func TestSiteCookieAndRefererGoWithTheRequest(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.host("www.nu.nl", page(fixture(t, "generic-news.html")))
	web.host("arstechnica.com", page(fixture(t, "generic-news.html")))
	_ = extractErr(t, e, "https://www.nu.nl/a", feeds.ExtractOptions{})
	_ = extractErr(t, e, "https://arstechnica.com/a", feeds.ExtractOptions{})
	reqs := web.requests()
	if got := reqs[0].Headers.Get("Cookie"); got != "nmt_closed_cookiebar=1" {
		t.Errorf("nu.nl cookie: %q", got)
	}
	if got := reqs[1].Headers.Get("Referer"); got != "https://arstechnica.com/" {
		t.Errorf("referer: %q", got)
	}
	if !strings.Contains(reqs[0].Headers.Get("User-Agent"), "Chrome/") || reqs[0].Headers.Get("Sec-Ch-Ua") == "" {
		t.Errorf("browser headers missing: %v", reqs[0].Headers)
	}
}

func TestTheFeedsOwnCookieAndAgentWin(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.host("www.nu.nl", page(fixture(t, "generic-news.html")))
	_ = extractErr(t, e, "https://www.nu.nl/a", feeds.ExtractOptions{Cookie: "mine=1", UserAgent: "MyReader/2"})
	r := web.requests()[0]
	if r.Headers.Get("Cookie") != "mine=1" || r.Headers.Get("User-Agent") != "MyReader/2" || r.Headers.Get("Sec-Ch-Ua") != "" {
		t.Errorf("headers: %v", r.Headers)
	}
}

func TestAConsentWallSiteGetsTheBotAgentStraightAway(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.url("https://tweakers.net/nieuws/1", redirect("/nieuws/2"))
	web.url("https://tweakers.net/nieuws/2", page(fixture(t, "generic-news.html")))
	r, err := e.ExtractResult(context.Background(), "https://tweakers.net/nieuws/1", feeds.ExtractOptions{})
	if err != nil || r == nil {
		t.Fatalf("%v %v", r, err)
	}
	for _, req := range web.requests() {
		if req.Headers.Get("User-Agent") != netguard.BotUserAgent {
			t.Errorf("agent %q for %s", req.Headers.Get("User-Agent"), req.URL)
		}
	}
	if len(web.requests()) != 2 {
		t.Errorf("requests: %d", len(web.requests()))
	}
	// A feed that sets its own agent is believed.
	web.reset()
	_ = extractErr(t, e, "https://tweakers.net/nieuws/2", feeds.ExtractOptions{UserAgent: "Mine/1"})
	if web.requests()[0].Headers.Get("User-Agent") != "Mine/1" {
		t.Error("feed agent ignored")
	}
}

func TestAConsentRedirectIsRetriedWithTheBotAgent(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.url("https://www.example.org/story", reply{status: 302, headers: map[string][]string{"Location": {"https://myprivacy.dpgmedia.nl/consent?url=x"}}})
	// The browser agent is sent to the gate, the bot agent is let through.
	e.HTTP.Transport = botOnly{web: web, ok: page(fixture(t, "generic-news.html"))}
	res, err := e.ExtractResult(context.Background(), "https://www.example.org/story", feeds.ExtractOptions{})
	if err != nil || res == nil {
		t.Fatalf("%v %v", res, err)
	}
	for _, req := range web.requests() {
		if strings.Contains(req.URL, "myprivacy") {
			t.Error("the consent gate was requested")
		}
	}
}

// botOnly sends browser agents to a consent gate and lets the bot agent through.
type botOnly struct {
	web *fakeWeb
	ok  reply
}

func (b botOnly) RoundTrip(r *netRequest) (*netResponse, error) {
	if r.Header.Get("User-Agent") == netguard.BotUserAgent {
		return respond(r, b.ok), nil
	}
	return b.web.RoundTrip(r)
}

func TestAConsentRedirectThatRepeatsForTheBotFails(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.host("www.example.org", reply{status: 302, headers: map[string][]string{"Location": {"https://consent.google.com/ml?continue=x"}}})
	err := extractErr(t, e, "https://www.example.org/story", feeds.ExtractOptions{})
	if err == nil || !strings.Contains(err.Error(), "consent page of consent.google.com") {
		t.Errorf("err: %v", err)
	}
}

func TestIsConsentRedirect(t *testing.T) {
	yes := []string{
		"https://myprivacy.dpgmedia.nl/consent", "https://sub.consentmanager.net/x", "https://example.org/gdpr/accept",
		"https://example.org/x?cookie-wall=1", "https://example.org/privacy-gate", "https://accounts.google.com/consent?x=1",
	}
	no := []string{"", "/relative/consent", "https://example.org/story/2", "https://example.org/a?b=c"}
	for _, u := range yes {
		if !isConsentRedirect(u) {
			t.Errorf("%s should be a consent redirect", u)
		}
	}
	for _, u := range no {
		if isConsentRedirect(u) {
			t.Errorf("%s should not be", u)
		}
	}
}

func TestBotChallengePagesAreRefused(t *testing.T) {
	for name, body := range map[string]string{
		"datadome":   `<html><script src="https://ct.captcha-delivery.com/c.js"></script></html>`,
		"perimeterx": `<html><div id="px-captcha"></div></html>`,
		"cloudflare": `<html><form id="cf-browser-verification"></form></html>`,
		"cf opt":     `<html><script>window._cf_chl_opt={}</script></html>`,
		"js block":   `<html><body>Please enable JavaScript to continue</body></html>`,
	} {
		e, web := newTestExtractor(t, nil)
		web.host("www.example.org", page(body))
		err := extractErr(t, e, "https://www.example.org/s", feeds.ExtractOptions{})
		if err == nil || !strings.Contains(err.Error(), "Bot challenge") {
			t.Errorf("%s: err %v", name, err)
		}
	}
	// A big real page that mentions a challenge in passing is not one.
	if isBotChallengePage(strings.Repeat("x", 60_000) + "datadome.co") {
		t.Error("a large page is never a challenge")
	}
}

func TestStatusAndRedirectErrors(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.status("www.example.org", 403)
	if err := extractErr(t, e, "https://www.example.org/a", feeds.ExtractOptions{}); err == nil || !strings.Contains(err.Error(), "HTTP 403") {
		t.Errorf("403: %v", err)
	}
	web.byURL["https://www.example.org/loop"] = redirect("/loop")
	if err := extractErr(t, e, "https://www.example.org/loop", feeds.ExtractOptions{}); err == nil || !strings.Contains(err.Error(), "Too many redirects") {
		t.Errorf("loop: %v", err)
	}
	if n := len(web.requests()); n != 6 { // one for the 403, five hops of the loop
		t.Errorf("requests: %d", n)
	}
}

func TestAPrivateAddressIsNeverRequested(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	for _, u := range []string{"http://localhost/x", "http://169.254.169.254/latest", "http://10.0.0.5/a"} {
		if err := extractErr(t, e, u, feeds.ExtractOptions{}); err == nil {
			t.Errorf("%s was fetched", u)
		}
	}
	// A redirect from a public page to a private one is refused on that hop.
	web.url("https://www.example.org/r", redirect("http://192.168.1.1/admin"))
	if err := extractErr(t, e, "https://www.example.org/r", feeds.ExtractOptions{}); err == nil {
		t.Error("redirect to a private address was followed")
	}
	for _, r := range web.requests() {
		if strings.Contains(r.URL, "192.168") || strings.Contains(r.URL, "169.254") {
			t.Errorf("requested %s", r.URL)
		}
	}
}

func TestAnOversizedPageIsRefused(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.host("www.example.org", page(strings.Repeat("a", netguard.MaxResponseBytes+10)))
	if err := extractErr(t, e, "https://www.example.org/big", feeds.ExtractOptions{}); err == nil || !strings.Contains(err.Error(), "too large") {
		t.Errorf("err: %v", err)
	}
}

func TestLatin1PagesAreDecoded(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	body := strings.Replace(fixture(t, "generic-news.html"), `<meta charset="utf-8">`, `<meta charset="iso-8859-1">`, 1)
	body = strings.Replace(body, "harbour district", "caf\xe9 district", 1)
	web.host("www.example.org", reply{status: 200, body: body, headers: map[string][]string{"Content-Type": {"text/html; charset=ISO-8859-1"}}})
	r, err := e.ExtractResult(context.Background(), "https://www.example.org/l", feeds.ExtractOptions{})
	if err != nil || r == nil {
		t.Fatalf("%v %v", r, err)
	}
	contains(t, r.Content, "café district")
}

func TestPredefinedRuleForTheHost(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.host("nos.nl", page(`<html><head><title>x</title></head><body><nav>Menu</nav><div class="article-body__content"><p>`+strings.Repeat("Hier staat de tekst van het artikel. ", 4)+`</p><div class="related-posts">Lees ook dit</div></div><div class="other">Not the article at all, but it is long enough to count as text for sure.</div></body></html>`))
	r, err := e.ExtractResult(context.Background(), "https://nos.nl/artikel/1", feeds.ExtractOptions{})
	if err != nil || r == nil {
		t.Fatalf("%v %v", r, err)
	}
	contains(t, r.Content, "Hier staat de tekst")
	lacks(t, r.Content, "Not the article")
	lacks(t, r.Content, "Lees ook")
}

func TestTheFeedsRuleBeatsThePredefinedOne(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.host("comic.example.org", page(fixture(t, "custom-rule.html")))
	r, err := e.ExtractResult(context.Background(), "https://comic.example.org/412", feeds.ExtractOptions{ScraperRules: "div.notes"})
	if err != nil || r == nil {
		t.Fatalf("%v %v", r, err)
	}
	contains(t, r.Content, "Author's notes")
	lacks(t, r.Content, "Panel one")
}

func TestARuleThatMatchesNothingFallsBackToReadability(t *testing.T) {
	e, web := newTestExtractor(t, nil)
	web.host("news.example.org", page(fixture(t, "generic-news.html")))
	r, _ := e.ExtractResult(context.Background(), "https://news.example.org/a", feeds.ExtractOptions{ScraperRules: "div.nonexistent, !!!bad"})
	if r == nil {
		t.Fatal("no result")
	}
	contains(t, r.Content, "voted nine to four")
}

func TestStandfirst(t *testing.T) {
	log := discardLog()
	// A dek selector's text is prepended.
	r := extractFromHTML(fixture(t, "wired-dek.html"), "https://www.wired.com/s", "", log)
	contains(t, r.Content, `<p class="article-standfirst" data-standfirst="1">Hospitals, notaries`)
	// Not repeated when the article already opens with it.
	page := `<html><body><div class="standfirst">The harbour lamps are back after three dark winters.</div><div data-testid="BodyWrapper"><p>The harbour lamps are back after three dark winters, and the town has noticed. ` + strings.Repeat("More words of the story follow here. ", 6) + `</p></div></body></html>`
	r = extractFromHTML(page, "https://www.wired.com/s", "", log)
	lacks(t, r.Content, "article-standfirst")
	// Escaped.
	page = `<html><body><div class="standfirst">Tom &amp; Jerry say "hello" to the <b>harbour</b> lights</div><div data-testid="BodyWrapper"><p>` + strings.Repeat("Quite different words about something else entirely. ", 4) + `</p></div></body></html>`
	r = extractFromHTML(page, "https://www.wired.com/s", "", log)
	contains(t, r.Content, `Tom &amp; Jerry say &quot;hello&quot; to the harbour lights`)
	// A dek of 500 characters or more is not a dek.
	long := strings.Repeat("long ", 110)
	page = `<html><body><div class="standfirst">` + long + `</div><div data-testid="BodyWrapper"><p>` + strings.Repeat("Different words entirely, and enough of them. ", 4) + `</p></div></body></html>`
	r = extractFromHTML(page, "https://www.wired.com/s", "", log)
	lacks(t, r.Content, "article-standfirst")
}

func TestPostProcess(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"a lone image in a paragraph becomes a figure", `<p>Text here.</p><p><img src="/a.jpg" alt="x"></p>`, `<p>Text here.</p><figure><img src="https://e.org/a.jpg" alt="x"/></figure>`},
		{"alt text becomes the caption", `<img src="/a.jpg" alt="A long enough description">`, `<figure><img src="https://e.org/a.jpg" alt="A long enough description"/><figcaption>A long enough description</figcaption></figure>`},
		{"short and generic alt text is not a caption", `<img src="/a.jpg" alt="image"><img src="/b.jpg" alt="Image may contain: a dog">`, `<figure><img src="https://e.org/a.jpg" alt="image"/></figure><figure><img src="https://e.org/b.jpg" alt="Image may contain: a dog"/></figure>`},
		{"a linked image wraps the link", `<a href="/big.jpg"><img src="/a.jpg"></a>`, `<figure><a href="https://e.org/big.jpg" rel="noreferrer"><img src="https://e.org/a.jpg"/></a></figure>`},
		{"an image in text keeps its paragraph", `<p>Before <img src="/a.jpg"> after</p>`, `<p>Before <figure><img src="https://e.org/a.jpg"/></figure> after</p>`},
		{"a figure that has a caption gets none added", `<figure><div><img src="/a.jpg" alt="A long enough description"></div><figcaption>Real one</figcaption></figure>`, `<figure><div><img src="https://e.org/a.jpg" alt="A long enough description"/></div><figcaption>Real one</figcaption></figure>`},
		{"vendor caption divs become figcaption", `<figure><img src="/a.jpg"><div class="photo-caption">  Boats in the bay </div></figure>`, `<figure><img src="https://e.org/a.jpg"/><figcaption>Boats in the bay</figcaption></figure>`},
		{"an empty vendor caption goes", `<figure><img src="/a.jpg"><div class="caption"> </div></figure>`, `<figure><img src="https://e.org/a.jpg"/></figure>`},
		{"empty elements go in one pass", "<p>Keep</p><p> </p><div></div><span>\n</span><div><span></span></div>", "<p>Keep</p><div></div>"},
		{"container divs are flattened", `<div><div><p>One</p></div><div><p>Two</p><figure><img src="/a.jpg"></figure></div></div>`, `<p>One</p><p>Two</p><figure><img src="https://e.org/a.jpg"/></figure>`},
		{"a div with its own text stays", `<div>Loose text<p>Para</p></div>`, `<div>Loose text<p>Para</p></div>`},
		{"scripts and handlers go", `<p onclick="x()">Hi</p><script>bad()</script>`, `<p>Hi</p>`},
		{"WordPress noise is dropped, the caption attribute used", `<img src="/a.jpg" data-attachment-id="3" data-image-caption="&lt;p&gt;From the attribute&lt;/p&gt;">`, `<figure><img src="https://e.org/a.jpg"/><figcaption>From the attribute</figcaption></figure>`},
		{"quotes and apostrophes stay readable", `<p>It's "fine" &amp; good</p>`, `<p>It's "fine" &amp; good</p>`},
		{"blank lines collapse", "<p>a</p>\n\n\n\n<p>b</p>", "<p>a</p>\n\n<p>b</p>"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := postProcess(c.in, "https://e.org/story"); got != c.want {
				t.Errorf("\n got: %s\nwant: %s", got, c.want)
			}
		})
	}
}

func TestSelectorsAllCompile(t *testing.T) {
	// The tables are compiled at start-up (a bad one panics); the predefined rules are split on commas at run time.
	for domain, rule := range predefinedRules {
		for _, s := range strings.Split(rule, ",") {
			if _, err := compileSel(strings.TrimSpace(s)); err != nil {
				t.Errorf("%s: %q: %v", domain, s, err)
			}
		}
	}
	if len(predefinedRules) != 65 {
		t.Errorf("only %d predefined rules", len(predefinedRules))
	}
}

func TestHeaderNotInArticleIsRemovedButArticleHeaderStays(t *testing.T) {
	doc := parseFragment(`<header>Site</header><article><header>Title block text</header><p>Body</p></article>`)
	for _, sel := range removeSels {
		for _, el := range sel.MatchAll(doc) {
			remove(el)
		}
	}
	got := innerHTML(doc)
	if strings.Contains(got, "Site") || !strings.Contains(got, "Title block text") {
		t.Errorf("got %s", got)
	}
}
