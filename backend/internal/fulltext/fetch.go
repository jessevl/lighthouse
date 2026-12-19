// @file fetch.go
// @description Fetching a story's page: browser-like headers, site cookies and referers, the consent-wall sites that get the bot agent straight away, consent redirects (retried once with the bot agent), bot-challenge pages (DataDome, Cloudflare, PerimeterX) and the NRC subscriber cookies. Redirects are followed by hand so a consent gate can be refused before its page replaces the story.
// Used by: extractor.go.
package fulltext

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"golang.org/x/net/html/charset"

	"lighthouse/internal/feeds"
	"lighthouse/internal/netguard"
)

const (
	pageTimeout  = 20 * time.Second
	maxHops      = 5
	botPageLimit = 50_000
)

var (
	enableJSRe = regexp.MustCompile(`(?i)please enable (javascript|js)|enable js and disable`)
	consentRe  = regexp.MustCompile(`(?i)consent|privacy.gate|cookie.?wall|gdpr`)
)

func bareHost(rawURL string) string {
	u, err := url.Parse(rawURL)
	if err != nil {
		return ""
	}
	return strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
}

func isConsentWallSite(host string) bool {
	for _, d := range consentWallSites {
		if host == d || strings.HasSuffix(host, "."+d) {
			return true
		}
	}
	return false
}

// isConsentRedirect says whether a redirect target is a consent or privacy gate. A relative target never is: the
// gates live on other hosts.
func isConsentRedirect(location string) bool {
	if location == "" {
		return false
	}
	u, err := url.Parse(location)
	if err != nil || u.Scheme == "" || u.Hostname() == "" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	for _, d := range consentDomains {
		if host == d || strings.HasSuffix(host, "."+d) || strings.Contains(u.String(), d) {
			return true
		}
	}
	p := u.EscapedPath()
	if u.RawQuery != "" {
		p += "?" + u.RawQuery
	}
	return consentRe.MatchString(p)
}

// isBotChallengePage recognises the pages anti-bot services return with a 200 and no article: DataDome,
// PerimeterX, Cloudflare's JavaScript challenge and the bare "enable JavaScript" block.
func isBotChallengePage(page string) bool {
	if len(page) > botPageLimit {
		return false // real pages are much larger
	}
	has := func(s string) bool { return strings.Contains(page, s) }
	return has("captcha-delivery.com") || has("datadome.co") || has("geo.captcha-delivery.com") ||
		has("perimeterx.net") || has("px-captcha") ||
		has("cf-browser-verification") || has("_cf_chl_opt") ||
		(len(page) < 2_000 && enableJSRe.MatchString(page))
}

// readPage reads a page body with the 15 MiB cap (more is an error) and decodes it from the
// charset the server or the page's meta tag names; UTF-8 when it names none.
func readPage(res *http.Response) (string, error) {
	defer res.Body.Close()
	if res.ContentLength > netguard.MaxResponseBytes {
		return "", fmt.Errorf("Response too large: %d bytes", res.ContentLength)
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, netguard.MaxResponseBytes+1))
	if err != nil {
		return "", err
	}
	if len(raw) > netguard.MaxResponseBytes {
		return "", fmt.Errorf("Response too large: over %d bytes", netguard.MaxResponseBytes)
	}
	r, err := charset.NewReader(strings.NewReader(string(raw)), res.Header.Get("Content-Type"))
	if err != nil {
		return strings.ToValidUTF8(string(raw), "�"), nil
	}
	decoded, err := io.ReadAll(r)
	if err != nil {
		return strings.ToValidUTF8(string(raw), "�"), nil
	}
	return strings.ToValidUTF8(string(decoded), "�"), nil
}

func drain(res *http.Response) {
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10))
	res.Body.Close()
}

func finalURL(res *http.Response, fallback string) string {
	if res.Request != nil && res.Request.URL != nil {
		return res.Request.URL.String()
	}
	return fallback
}

func (e *Extractor) get(ctx context.Context, rawURL string, headers map[string]string) (*http.Response, error) {
	return e.HTTP.SafeFetch(ctx, rawURL, netguard.Request{Headers: headers, Redirect: "manual", Timeout: pageTimeout})
}

// subscriberCookies are the session cookies of a site the reader has a subscription to and gave the sign-in for; "" when none.
func (e *Extractor) subscriberCookies(ctx context.Context, host string) string {
	if host == "nrc.nl" || strings.HasSuffix(host, ".nrc.nl") {
		return e.nrcCookies(ctx)
	}
	return ""
}

func lookup(table []siteCookie, host string) string {
	for _, e := range table {
		if strings.Contains(host, e.domain) {
			return e.cookie
		}
	}
	return ""
}

// followBot fetches rawURL with the bot agent, following redirects by hand. For a consent-wall site (gate empty) a
// consent redirect is followed like any other; for the retry after a consent redirect to gate, a second one fails.
func (e *Extractor) followBot(ctx context.Context, rawURL, host, gate string) (string, string, error) {
	tooMany := fmt.Errorf("Too many redirects for consent-wall site %s", host)
	if gate != "" {
		tooMany = fmt.Errorf("Too many redirects on bot-UA retry for %s", rawURL)
	}
	cur := rawURL
	for hop := 0; hop < maxHops; hop++ {
		res, err := e.get(ctx, cur, netguard.HTMLFetchHeaders(netguard.BotUserAgent, "", ""))
		if err != nil {
			return "", "", err
		}
		switch {
		case res.StatusCode >= 200 && res.StatusCode < 300:
			page, err := readPage(res)
			return page, finalURL(res, cur), err
		case res.StatusCode >= 300 && res.StatusCode < 400:
			loc := res.Header.Get("Location")
			drain(res)
			if loc == "" {
				return "", "", tooMany
			}
			if gate != "" && isConsentRedirect(loc) {
				return "", "", fmt.Errorf("The page redirects to the consent page of %s", hostOf(gate))
			}
			next, err := resolveRef(cur, loc)
			if err != nil {
				return "", "", tooMany
			}
			cur = next
		default:
			drain(res)
			if gate != "" {
				return "", "", fmt.Errorf("Consent redirect to %s — cannot extract content", hostOf(gate))
			}
			return "", "", fmt.Errorf("HTTP %d from consent-wall site %s", res.StatusCode, host)
		}
	}
	return "", "", tooMany
}

func hostOf(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	return u.Hostname()
}

func resolveRef(base, ref string) (string, error) {
	b, err := url.Parse(base)
	if err != nil {
		return "", err
	}
	n, err := b.Parse(ref)
	if err != nil {
		return "", err
	}
	return n.String(), nil
}

// fetchPage returns the page's HTML and the address it finally came from.
func (e *Extractor) fetchPage(ctx context.Context, rawURL string, opts feeds.ExtractOptions) (string, string, error) {
	host := bareHost(rawURL)

	// Sites that wall off browser agents: skip the browser attempt, use the bot agent.
	if opts.UserAgent == "" && isConsentWallSite(host) {
		e.Log.Debug("Using bot UA for consent-wall site", "hostname", host)
		return e.followBot(ctx, rawURL, host, "")
	}

	// Cookie priority: the feed's own, then a subscriber's session, then the consent cookie of the site.
	cookie := opts.Cookie
	if cookie == "" {
		if c := e.subscriberCookies(ctx, host); c != "" {
			cookie = c
		} else {
			cookie = lookup(siteCookies, host)
		}
	}
	headers := netguard.HTMLFetchHeaders(opts.UserAgent, cookie, lookup(siteReferers, host))

	cur := rawURL
	for hop := 0; hop < maxHops; hop++ {
		res, err := e.get(ctx, cur, headers)
		if err != nil {
			return "", "", err
		}
		switch {
		case res.StatusCode >= 200 && res.StatusCode < 300:
			page, err := readPage(res)
			if err != nil {
				return "", "", err
			}
			if isBotChallengePage(page) {
				return "", "", fmt.Errorf("Bot challenge page returned by %s — cannot extract content", host)
			}
			return page, cur, nil
		case res.StatusCode >= 300 && res.StatusCode < 400:
			loc := res.Header.Get("Location")
			drain(res)
			if loc == "" {
				return "", "", fmt.Errorf("Too many redirects for %s", rawURL)
			}
			if isConsentRedirect(loc) {
				// Ask for the ORIGINAL address again as a feed reader: sites serve crawlers the page without the consent step.
				e.Log.Debug("Consent redirect blocked, retrying with bot UA", "url", cur, "redirect", loc)
				return e.followBot(ctx, rawURL, host, loc)
			}
			next, err := resolveRef(cur, loc)
			if err != nil {
				return "", "", fmt.Errorf("Too many redirects for %s", rawURL)
			}
			cur = next
		default:
			drain(res)
			return "", "", fmt.Errorf("HTTP %s", res.Status)
		}
	}
	return "", "", errors.New("Too many redirects for " + rawURL)
}
