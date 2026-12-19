// @file htmlx_test.go
// @description Tests of the sanitiser, the URL rewrite and the picture rules. Where the tokenizer writes a changed tag again (double quotes, no space before "/>") the expected string says so; untouched markup must come out byte for byte.
package htmlx

import (
	"regexp"
	"strings"
	"testing"
)

func eq(t *testing.T, got, want string) {
	t.Helper()
	if got != want {
		t.Errorf("got  %q\nwant %q", got, want)
	}
}

func contains(t *testing.T, got, sub string) {
	t.Helper()
	if !strings.Contains(got, sub) {
		t.Errorf("%q does not contain %q", got, sub)
	}
}

func TestSanitizeHTML(t *testing.T) {
	eq(t, SanitizeHTML(`<p>Hello</p><script>alert("xss")</script><p>World</p>`), `<p>Hello</p><p>World</p>`)
	eq(t, SanitizeHTML(`<script type="text/javascript">var x = "<script>";</script>`), ``)

	got := SanitizeHTML(`<img src="x.jpg" onerror="alert(1)" />`)
	if strings.Contains(got, "onerror") {
		t.Errorf("onerror survived: %q", got)
	}
	contains(t, got, `src="x.jpg"`)

	got = SanitizeHTML(`<a href="#top" onclick="steal()">Click</a>`)
	if strings.Contains(got, "onclick") {
		t.Errorf("onclick survived: %q", got)
	}
	contains(t, got, `href="#top"`)

	in := `<p class="text">Hello <strong>world</strong></p>`
	eq(t, SanitizeHTML(in), in)
}

func TestSanitizeKeepsWhatReadersNeed(t *testing.T) {
	for _, in := range []string{
		`<figure><picture><source srcset="a.webp 1x" type="image/webp"><img src="https://e.org/a.jpg" alt="a"></picture><figcaption>c</figcaption></figure>`,
		`<table><thead><tr><th colspan="2">h</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>`,
		`<pre><code>a &lt; b</code></pre><ul><li>x</li></ul><blockquote cite="https://e.org/">q</blockquote>`,
		`<audio src="https://e.org/a.mp3" controls=""></audio><video src="https://e.org/a.mp4" poster="https://e.org/p.jpg" controls=""></video>`,
		`<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" width="560" height="315" allowfullscreen=""></iframe>`,
		`<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=3"></iframe>`,
		`<iframe src="https://player.vimeo.com/video/123456"></iframe>`,
		`<img src="data:image/png;base64,iVBORw0KGgo=">`,
		`<img src="/img/photo.jpg"><a href="#fn1" id="r1" class="lh-fnref" rel="noreferrer">1</a>`,
	} {
		eq(t, SanitizeHTML(in), in)
	}
	got := SanitizeHTML(`<a href="https://e.org/" target="_blank">x</a>`)
	contains(t, got, `target="_blank"`)
	contains(t, got, "noopener")
	contains(t, got, "noreferrer")
	// Quotes in text stay readable (mute rules read stored HTML).
	eq(t, SanitizeHTML(`<p>It's "fine"</p>`), `<p>It's "fine"</p>`)
}

// Each vector must come out with nothing the browser could run or load as a document.
func TestSanitizeBypassVectors(t *testing.T) {
	vectors := []string{
		`<iframe srcdoc="<script>alert(1)</script>"></iframe>`,
		`<iframe src="https://evil.example/embed/x"></iframe>`,
		`<iframe src="https://www.youtube.com.evil.example/embed/x"></iframe>`,
		`<iframe src="javascript:alert(1)"></iframe>`,
		`<object data="javascript:alert(1)"></object>`,
		`<object data="https://evil.example/x.swf"><param name="x" value="y"></object>`,
		`<embed src="https://evil.example/x.swf">`,
		`<form action="https://evil.example/"><input name="p"><button>Go</button></form>`,
		`<button formaction="javascript:alert(1)">x</button>`,
		`<input type="submit" formaction="https://evil.example/">`,
		`<svg><animate onbegin="alert(1)" attributeName="x"/></svg>`,
		`<svg><a><animate attributeName="href" values="javascript:alert(1)"/><text>x</text></a></svg>`,
		`<svg><set attributeName="onmouseover" to="alert(1)"/></svg>`,
		`<svg onload="alert(1)"></svg>`,
		`<math><mi xlink:href="javascript:alert(1)">x</mi></math>`,
		`<base href="https://evil.example/">`,
		`<meta http-equiv="refresh" content="0;url=https://evil.example/">`,
		`<link rel="stylesheet" href="https://evil.example/a.css">`,
		`<style>body{background:url(javascript:alert(1))}</style>`,
		`<p style="width:expression(alert(1))">x</p>`,
		`<a href="jav&#x09;ascript:alert(1)">x</a>`,
		`<a href="&#106;avascript:alert(1)">x</a>`,
		`<a href="&#x6A;&#x61;&#x76;&#x61;&#x73;&#x63;&#x72;&#x69;&#x70;&#x74;&#x3A;alert(1)">x</a>`,
		`<a href=" javascript:alert(1)">x</a>`,
		`<a href="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">x</a>`,
		`<img src="data:image/svg+xml;base64,PHN2Zz4=">`,
		`<img src=x onerror=alert(1)>`,
		`<details open ontoggle=alert(1)>x</details>`,
		`<video><source onerror="alert(1)" src="x"></video>`,
		`<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>`,
		`<template><script>alert(1)</script></template>`,
		`<textarea><script>alert(1)</script></textarea>`,
		`<xmp><script>alert(1)</script></xmp>`,
	}
	bad := regexp.MustCompile(`(?i)(<script|<svg|<object|<embed|<form|<base|<meta|<link|<style|<math|<input|<button|<template|<textarea|srcdoc|javascript:|onerror|onload|onbegin|ontoggle|formaction|expression|data:text|data:image/svg|evil\.example)`)
	for _, v := range vectors {
		if got := SanitizeHTML(v); bad.MatchString(got) {
			t.Errorf("%q came out as %q", v, got)
		}
	}
}

func TestResolveRelativeURLs(t *testing.T) {
	base := "https://example.com/blog/post"
	contains(t, ResolveRelativeURLs(`<img src="/images/photo.jpg" />`, base), `src="https://example.com/images/photo.jpg"`)
	contains(t, ResolveRelativeURLs(`<a href="../about">About</a>`, base), `href="https://example.com/about"`)
	for _, in := range []string{
		`<a href="https://other.com/page">Link</a>`,
		`<img src="data:image/png;base64,abc" />`,
		`<a href="mailto:user@example.com">Email</a>`,
		`<a href="#top">x</a>`,
	} {
		eq(t, ResolveRelativeURLs(in, base), in)
	}
	in := `<img src="/test.jpg" />`
	eq(t, ResolveRelativeURLs(in, ""), in)
	eq(t, ResolveRelativeURLs(in, "not-a-url"), in)
	// Also data-src and protocol-relative URLs, and text that only looks like an attribute.
	contains(t, ResolveRelativeURLs(`<img data-src="/lazy.jpg">`, base), `data-src="https://example.com/lazy.jpg"`)
	contains(t, ResolveRelativeURLs(`<img src="//cdn.example.net/a.png">`, base), `src="https://cdn.example.net/a.png"`)
	text := `<p>use href="/x" here</p>`
	eq(t, ResolveRelativeURLs(text, base), text)
}

func TestExtractFirstImage(t *testing.T) {
	eq(t, ExtractFirstImage(`<p>Text</p><img src="https://example.com/photo.jpg" /><img src="https://example.com/second.jpg" />`, ""), "https://example.com/photo.jpg")
	eq(t, ExtractFirstImage(`<img src="data:image/gif;base64,..." data-src="https://example.com/lazy.jpg" />`, ""), "https://example.com/lazy.jpg")
	eq(t, ExtractFirstImage(`<img src="https://track.com/pixel.gif" width="1" height="1" /><img src="https://example.com/real.jpg" />`, ""), "https://example.com/real.jpg")
	eq(t, ExtractFirstImage(`<img src="data:image/png;base64,abc" /><img src="https://example.com/real.jpg" />`, ""), "https://example.com/real.jpg")
	eq(t, ExtractFirstImage(`<img src="/images/photo.jpg" />`, "https://example.com"), "https://example.com/images/photo.jpg")
	eq(t, ExtractFirstImage(`<p>No images here</p>`, ""), "")
	eq(t, ExtractFirstImage("", ""), "")
	// Also figure first, og:image, srcset, SVG and badges skipped.
	eq(t, ExtractFirstImage(`<img src="https://a.test/first.jpg"><figure><img src="https://a.test/hero.jpg"></figure>`, ""), "https://a.test/hero.jpg")
	eq(t, ExtractFirstImage(`<meta property="og:image" content="https://a.test/og.jpg">`, ""), "https://a.test/og.jpg")
	eq(t, ExtractFirstImage(`<img src="placeholder.png" srcset="https://a.test/s.jpg 300w, https://a.test/l.jpg 900w">`, ""), "https://a.test/l.jpg")
	eq(t, ExtractFirstImage(`<img src="https://a.test/x.svg"><img src="https://a.test/twitter-icon.png"><img src="https://a.test/ok.jpg">`, ""), "https://a.test/ok.jpg")
}

func TestResolveLazyImages(t *testing.T) {
	contains(t, ResolveLazyImages(`<img src="data:image/gif;base64,R0lGOD..." data-src="https://example.com/real.jpg" />`), `src="https://example.com/real.jpg"`)
	contains(t, ResolveLazyImages(`<img src="data:image/gif;base64,..." data-original="https://example.com/photo.jpg" />`), `src="https://example.com/photo.jpg"`)
	contains(t, ResolveLazyImages(`<img src="https://example.com/real.jpg" data-src="https://example.com/other.jpg" />`), `src="https://example.com/real.jpg"`)
	contains(t, ResolveLazyImages(`<img src="" data-src="https://example.com/lazy.jpg" />`), `src="https://example.com/lazy.jpg"`)
	// Also no src at all, and the srcset fallback.
	contains(t, ResolveLazyImages(`<img data-original="https://a.test/z.jpg">`), `<img src="https://a.test/z.jpg" `)
	contains(t, ResolveLazyImages(`<img src="" srcset="https://a.test/s.jpg 300w, https://a.test/l.jpg 900w">`), `src="https://a.test/l.jpg"`)
}

func TestHasFullArticleText(t *testing.T) {
	for in, want := range map[string]bool{
		"": false,
		"<p>A one-line teaser about the article.</p>": false,
		strings.Repeat("<div>", 500):                  false,
		"<p>" + strings.Repeat("word ", 600) + "</p>": true,
	} {
		if got := HasFullArticleText(in); got != want {
			t.Errorf("%.30q: got %v", in, got)
		}
	}
}

func TestUnescapeAmp(t *testing.T) {
	cases := map[string]string{
		"https://i0.wp.com/a.jpg?resize=680%2C453&#038;ssl=1":  "https://i0.wp.com/a.jpg?resize=680%2C453&ssl=1",
		"https://x.example/a.jpg?w=1&amp;h=2&#38;q=3&#x26;z=4": "https://x.example/a.jpg?w=1&h=2&q=3&z=4",
		"https://x.example/a.jpg?a=1&copy=2":                   "https://x.example/a.jpg?a=1&copy=2",
		"https://x.example/a.jpg":                              "https://x.example/a.jpg",
	}
	for in, want := range cases {
		if got := UnescapeAmp(in); got != want {
			t.Errorf("UnescapeAmp(%q) = %q, want %q", in, got, want)
		}
	}
	if got := ExtractFirstImage(`<p><img src="https://x.example/big.jpg?w=800&amp;h=600" width="800" height="600"></p>`, ""); got != "https://x.example/big.jpg?w=800&h=600" {
		t.Errorf("first image = %q", got)
	}
}

func TestLargerImage(t *testing.T) {
	cases := map[string]string{
		"https://ichef.bbci.co.uk/ace/standard/240/cpsprodpb/ad2c/live/a.jpg": "https://ichef.bbci.co.uk/ace/standard/976/cpsprodpb/ad2c/live/a.jpg",
		"https://ichef.bbci.co.uk/news/320/cpsprodpb/1/b.png":                 "https://ichef.bbci.co.uk/news/976/cpsprodpb/1/b.png",
		"https://ichef.bbci.co.uk/ace/standard/1536/cpsprodpb/c.jpg":          "https://ichef.bbci.co.uk/ace/standard/1536/cpsprodpb/c.jpg",
		"https://i.guim.co.uk/img/media/x/master/5118.jpg?width=700&s=sig":    "https://i.guim.co.uk/img/media/x/master/5118.jpg?width=700&s=sig",
		"https://example.com/news/240/a.jpg":                                  "https://example.com/news/240/a.jpg",
	}
	for in, want := range cases {
		if got := LargerImage(in); got != want {
			t.Errorf("LargerImage(%q) = %q, want %q", in, got, want)
		}
	}
}
