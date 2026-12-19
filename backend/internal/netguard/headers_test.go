// @file headers_test.go
// @description Tests of the User-Agent and the feed header rules (conditional GET, credentials, cookie).
package netguard

import "testing"

func TestBotUserAgent(t *testing.T) {
	if BotUserAgent != "Lighthouse/1.0 (+https://github.com/jessevl/lighthouse)" {
		t.Errorf("got %q", BotUserAgent)
	}
	own := HTMLFetchHeaders("Chrome/136.0 "+BotUserAgent, "", "")
	if _, ok := own["Sec-Ch-Ua"]; ok {
		t.Error("client hints sent with the bot agent")
	}
	if _, ok := HTMLFetchHeaders("", "", "")["Sec-Ch-Ua"]; !ok {
		t.Error("no client hints with the browser agent")
	}
}

func TestFeedFetchHeaders(t *testing.T) {
	h := FeedFetchHeaders(FeedHeaderSource{ETag: `"x"`, LastModified: "Tue", Username: "me", Password: "pw", Cookie: "a=b"})
	if h["If-None-Match"] != `"x"` || h["If-Modified-Since"] != "Tue" || h["Cookie"] != "a=b" || h["Authorization"] != "Basic bWU6cHc=" {
		t.Errorf("got %v", h)
	}
	if h["User-Agent"] != BrowserUserAgent {
		t.Errorf("agent %q", h["User-Agent"])
	}
	h = FeedFetchHeaders(FeedHeaderSource{ETag: `"x"`, IgnoreHTTPCache: true, UserAgent: "UA", Username: "me"})
	if _, ok := h["If-None-Match"]; ok || h["User-Agent"] != "UA" {
		t.Errorf("got %v", h)
	}
	if _, ok := h["Authorization"]; ok {
		t.Error("credentials sent without a password")
	}
}
