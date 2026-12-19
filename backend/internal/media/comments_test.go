// @file comments_test.go
// @description Tests of the YouTube comments with fixtures in the shape of YouTube's answers (testdata/watch-page.html and next-entities.json): count parsing, the ytInitialData reader, both answer formats, the 30 minute cache and the soft failures. A last test runs the route against a stub YouTube (the watch page and POST /youtubei/v1/next) and checks the sign-in requirement and the headers.
package media_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"lighthouse/internal/media"
	"lighthouse/internal/netguard"
	"lighthouse/internal/outside"
	"lighthouse/internal/server"
)

func fixture(t testing.TB, name string) string {
	t.Helper()
	b, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// The older answer: everything on commentRenderer, and a button continuation.
const legacyJSON = `{"onResponseReceivedEndpoints":[{"appendContinuationItemsAction":{"continuationItems":[
 {"commentThreadRenderer":{"comment":{"commentRenderer":{"commentId":"legacy1","authorText":{"simpleText":"@channelowner"},
   "authorThumbnail":{"thumbnails":[{"url":"//yt3.ggpht.com/small"},{"url":"//yt3.ggpht.com/big"}]},
   "contentText":{"runs":[{"text":"Chapters: "},{"text":"0:00"},{"text":" Intro"}]},
   "publishedTimeText":{"runs":[{"text":"3 years ago"}]},"voteCount":{"simpleText":"2.5M"},"replyCount":42,
   "authorIsChannelOwner":true,"pinnedCommentBadge":{"pinnedCommentBadgeRenderer":{}}}}}},
 {"commentThreadRenderer":{"comment":{"commentRenderer":{"commentId":"legacy2","authorText":{"simpleText":"Someone"},
   "contentText":{"runs":[{"text":"Nice"}]},"publishedTimeText":{"runs":[{"text":"1 day ago"}]}}}}},
 {"continuationItemRenderer":{"button":{"buttonRenderer":{"command":{"continuationCommand":{"token":"LEGACY_NEXT"}}}}}}]}}]}`

func ordered(t testing.TB, s string) any {
	t.Helper()
	// ExtractJSONVar is the public way to get an ordered document.
	v := media.ExtractJSONVar("var x = "+s+";", "x")
	if v == nil {
		t.Fatal("not a JSON object")
	}
	return v
}

func TestParseCount(t *testing.T) {
	for in, want := range map[any]int{"1K": 1000, "1.2K": 1200, "3M": 3_000_000, "1,234": 1234, "12 replies": 12, "": 0, nil: 0, float64(7): 7, "2.5M": 2_500_000, "1.5B": 1_500_000_000, "no": 0, ",": 0} {
		if got := media.ParseCount(in); got != want {
			t.Errorf("%v: got %d, want %d", in, got, want)
		}
	}
}

func TestExtractJSONVarReadsTheWholeObjectBracesInStringsIncluded(t *testing.T) {
	data := media.ExtractJSONVar(`<script>var ytInitialData = {"a":"}{","b":{"c":1}};</script>`, "ytInitialData")
	if _, tok := media.FindCommentsToken(data); tok != "" {
		t.Fatal("no comments here")
	}
	if data == nil {
		t.Fatal("not read")
	}
	if media.ExtractJSONVar(`<script>nothing here</script>`, "ytInitialData") != nil {
		t.Fatal("found a variable that is not there")
	}
	if media.ExtractJSONVar(`<script>var ytInitialData = {"a": broken};</script>`, "ytInitialData") != nil {
		t.Fatal("read broken JSON")
	}
}

func TestReadWatchConfigTakesYtcfgTheTopTokenAndTheCount(t *testing.T) {
	cfg := media.ReadWatchConfig(fixture(t, "watch-page.html"))
	if cfg.APIKey != "AIzaTESTKEY" || cfg.ClientVersion != "2.20261028.01.00" || cfg.VisitorData != "VISITOR123" || cfg.Token != "TOP_TOKEN" || cfg.Count != "4.4K" {
		t.Fatalf("got %+v", cfg)
	}
	if got := media.ReadWatchConfig("<html></html>"); got.ClientVersion != "2.20250101.00.00" || got.Token != "" || got.APIKey != "" {
		t.Fatalf("fallbacks: %+v", got)
	}
}

func TestWithoutThePanelTheSectionUnderTheVideoGivesTheToken(t *testing.T) {
	data := ordered(t, `{"contents":{"itemSectionRenderer":{"sectionIdentifier":"comment-item-section","contents":[{"continuationItemRenderer":{"continuationEndpoint":{"continuationCommand":{"token":"SECTION"}}}}]}}}`)
	if tok, count := media.FindCommentsToken(data); tok != "SECTION" || count != "" {
		t.Fatalf("got %q %q", tok, count)
	}
}

func TestCommentsTurnedOffGiveNoToken(t *testing.T) {
	data := ordered(t, `{"contents":{"itemSectionRenderer":{"sectionIdentifier":"comment-item-section","contents":[{"messageRenderer":{"text":{"runs":[{"text":"Comments are turned off."}]}}}]}}}`)
	if tok, _ := media.FindCommentsToken(data); tok != "" {
		t.Fatal(tok)
	}
}

func TestTheFirstMatchInDocumentOrderWins(t *testing.T) {
	// Go maps have no order; the reader keeps the document's, as JavaScript objects do.
	data := ordered(t, `{"z":{"itemSectionRenderer":{"sectionIdentifier":"comment-item-section","contents":[{"continuationItemRenderer":{"continuationEndpoint":{"continuationCommand":{"token":"FIRST"}}}}]}},
	 "a":{"itemSectionRenderer":{"sectionIdentifier":"comment-item-section","contents":[{"continuationItemRenderer":{"continuationEndpoint":{"continuationCommand":{"token":"SECOND"}}}}]}}}`)
	for i := 0; i < 20; i++ {
		if tok, _ := media.FindCommentsToken(data); tok != "FIRST" {
			t.Fatalf("got %s", tok)
		}
	}
}

func TestParseCommentsResponseCurrentFormat(t *testing.T) {
	comments, next := media.ParseCommentsResponse(ordered(t, fixture(t, "next-entities.json")))
	if next != "NEXT_PAGE_TOKEN" || len(comments) != 3 {
		t.Fatalf("next %q, %d comments", next, len(comments))
	}
	pinned, liked, plain := comments[0], comments[1], comments[2]
	if pinned.Author != "@paperplanets" || !pinned.Pinned || !pinned.IsCreator || pinned.Likes != 1000 || pinned.ReplyCount != 40 || pinned.Published != "1 day ago" {
		t.Fatalf("pinned: %+v", pinned)
	}
	if !strings.HasPrefix(pinned.AvatarURL, "https://yt3.ggpht.com/") || !strings.Contains(pinned.Text, "Try Tidewater") {
		t.Fatalf("pinned: %+v", pinned)
	}
	if liked.Author != "@viewer1" || liked.Pinned || liked.IsCreator || liked.Likes != 1200 || liked.ReplyCount != 12 || !strings.Contains(liked.Text, "2:15") {
		t.Fatalf("liked: %+v", liked)
	}
	if plain.Author != "@viewer2" || plain.Likes != 0 || plain.ReplyCount != 0 || plain.Text != "Lovely video." {
		t.Fatalf("plain: %+v", plain)
	}
}

func TestParseCommentsResponseOlderFormat(t *testing.T) {
	comments, next := media.ParseCommentsResponse(ordered(t, legacyJSON))
	if next != "LEGACY_NEXT" || len(comments) != 2 {
		t.Fatalf("next %q, %d comments", next, len(comments))
	}
	want := media.Comment{ID: "legacy1", Author: "@channelowner", AvatarURL: "https://yt3.ggpht.com/big", Text: "Chapters: 0:00 Intro",
		Likes: 2_500_000, Published: "3 years ago", ReplyCount: 42, IsCreator: true, Pinned: true}
	if comments[0] != want {
		t.Fatalf("got %+v", comments[0])
	}
	if c := comments[1]; c.ID != "legacy2" || c.Author != "Someone" || c.Likes != 0 || c.Pinned || c.AvatarURL != "" {
		t.Fatalf("got %+v", c)
	}
}

func TestAnythingElseIsAnEmptyPage(t *testing.T) {
	for _, doc := range []any{nil, ordered(t, `{"onResponseReceivedEndpoints":"x"}`)} {
		if c, n := media.ParseCommentsResponse(doc); len(c) != 0 || c == nil || n != "" {
			t.Fatalf("got %v %q", c, n)
		}
	}
}

// commentsEnv is a Comments with counting stubs and a clock.
type commentsEnv struct {
	c         *media.Comments
	clock     time.Time
	pageCalls int
	posts     []map[string]any
	configs   []media.WatchConfig
}

func newCommentsEnv(t *testing.T) *commentsEnv {
	watch, next := fixture(t, "watch-page.html"), ordered(t, fixture(t, "next-entities.json"))
	e := &commentsEnv{clock: time.Unix(1_000, 0)}
	e.c = &media.Comments{
		Now:       func() time.Time { return e.clock },
		FetchPage: func(context.Context, string) string { e.pageCalls++; return watch },
		PostNext: func(_ context.Context, body any, cfg media.WatchConfig) (any, bool) {
			e.posts = append(e.posts, body.(map[string]any))
			e.configs = append(e.configs, cfg)
			return next, true
		},
	}
	return e
}

func TestFirstPagePostsTheTopTokenWithThePageClientVersionAndCarriesTheCount(t *testing.T) {
	e := newCommentsEnv(t)
	page := e.c.Get(context.Background(), "5_Fayfx2NUM", "")
	if page.Unavailable || page.Sort != "top" || page.Count != "4.4K" || page.Next == nil || *page.Next != "NEXT_PAGE_TOKEN" || len(page.Comments) != 3 {
		t.Fatalf("got %+v", page)
	}
	if e.posts[0]["continuation"] != "TOP_TOKEN" {
		t.Fatal(e.posts[0])
	}
	client := e.posts[0]["context"].(map[string]any)["client"].(map[string]any)
	if client["clientName"] != "WEB" || client["clientVersion"] != "2.20261028.01.00" || client["visitorData"] != "VISITOR123" {
		t.Fatal(client)
	}
}

func TestPagesAreCachedFor30MinutesPerVideoAndContinuation(t *testing.T) {
	e := newCommentsEnv(t)
	ctx := context.Background()
	e.c.Get(ctx, "5_Fayfx2NUM", "")
	e.c.Get(ctx, "5_Fayfx2NUM", "")
	if len(e.posts) != 1 {
		t.Fatalf("%d posts", len(e.posts))
	}
	second := e.c.Get(ctx, "5_Fayfx2NUM", "NEXT_PAGE_TOKEN")
	if len(e.posts) != 2 || e.posts[1]["continuation"] != "NEXT_PAGE_TOKEN" {
		t.Fatalf("posts %v", e.posts)
	}
	if second.Count != "" {
		t.Fatal("only the first page carries the count")
	}
	if e.pageCalls != 1 {
		t.Fatalf("the config is reused for the next page, got %d page fetches", e.pageCalls)
	}
	e.clock = e.clock.Add(media.CommentsCacheTTL + time.Second)
	e.c.Get(ctx, "5_Fayfx2NUM", "")
	if len(e.posts) != 3 {
		t.Fatalf("%d posts after expiry", len(e.posts))
	}
}

func TestEveryFailureIsUnavailable(t *testing.T) {
	ctx := context.Background()
	check := func(name string, tune func(e *commentsEnv), video, cont string) {
		t.Helper()
		e := newCommentsEnv(t)
		tune(e)
		got := e.c.Get(ctx, video, cont)
		raw, _ := json.Marshal(got)
		if string(raw) != `{"comments":[],"next":null,"sort":"top","unavailable":true}` {
			t.Errorf("%s: %s", name, raw)
		}
	}
	check("page fetch failed", func(e *commentsEnv) { e.c.FetchPage = func(context.Context, string) string { return "" } }, "5_Fayfx2NUM", "")
	check("post failed", func(e *commentsEnv) {
		e.c.PostNext = func(context.Context, any, media.WatchConfig) (any, bool) { return nil, false }
	}, "5_Fayfx2NUM", "")
	check("page without data", func(e *commentsEnv) {
		e.c.FetchPage = func(context.Context, string) string { return "<html>no data</html>" }
	}, "5_Fayfx2NUM", "")
	check("an empty answer", func(e *commentsEnv) {
		e.c.PostNext = func(context.Context, any, media.WatchConfig) (any, bool) { return ordered(t, `{}`), true }
	}, "5_Fayfx2NUM", "")
	check("bad video id", func(*commentsEnv) {}, "bad id!", "")
	check("bad continuation", func(*commentsEnv) {}, "5_Fayfx2NUM", "bad token!")
	e := newCommentsEnv(t)
	e.c.Get(ctx, "bad id!", "")
	e.c.Get(ctx, "5_Fayfx2NUM", "bad token!")
	if len(e.posts) != 0 || e.pageCalls != 0 {
		t.Fatal("a bad id or token reached the network")
	}
}

func TestContinuationTokensAreBase64urlish(t *testing.T) {
	if !media.IsContinuation("Eg0SCzVfRmF5ZngyTlVNGAYy%3D%3D") || media.IsContinuation("a b") || media.IsContinuation("") {
		t.Fatal("wrong")
	}
}

func TestCacheKeepsAtMost300Pages(t *testing.T) {
	e := newCommentsEnv(t)
	for i := 0; i < 305; i++ {
		e.c.Get(context.Background(), "video"+strings.Repeat("0", 3)+string(rune('a'+i%26))+string(rune('a'+i/26)), "")
	}
	before := len(e.posts)
	// The oldest was evicted, the newest is still cached.
	e.c.Get(context.Background(), "video000"+string(rune('a'+304%26))+string(rune('a'+304/26)), "")
	if len(e.posts) != before {
		t.Fatal("the newest page was not cached")
	}
	e.c.Get(context.Background(), "video000aa", "")
	if len(e.posts) != before+1 {
		t.Fatal("the oldest page was not evicted")
	}
}

// The route, against a stub YouTube. Signed-in users only; the page carries a private cache header.
func TestCommentsRouteThroughTheRouter(t *testing.T) {
	watch, next := fixture(t, "watch-page.html"), fixture(t, "next-entities.json")
	var posts atomic.Int32
	var down atomic.Bool
	var gotKey, gotVersion string
	stub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case down.Load():
			http.NotFound(w, r)
		case r.Method == http.MethodGet && r.URL.Path == "/watch":
			w.Write([]byte(watch))
		case r.Method == http.MethodPost && r.URL.Path == "/youtubei/v1/next":
			posts.Add(1)
			gotKey, gotVersion = r.URL.Query().Get("key"), r.Header.Get("X-Youtube-Client-Version")
			w.Write([]byte(next))
		default:
			http.NotFound(w, r)
		}
	}))
	defer stub.Close()
	g := netguard.New()
	g.AllowPrivate = func() bool { return true }
	c := outside.NewClient(g)
	c.Gap = func(string) time.Duration { return 0 }
	e := newEnv(t, server.WithOutside(server.Outside{Client: c, YouTubeHost: stub.URL}))

	status(t, e.doAs("", "GET", "/v1/youtube/5_Fayfx2NUM/comments", nil), 401)
	status(t, e.do("GET", "/v1/youtube/bad!/comments", nil), 400)
	status(t, e.do("GET", "/v1/youtube/5_Fayfx2NUM/comments?continuation=bad%20token", nil), 400)

	rec := e.do("GET", "/v1/youtube/5_Fayfx2NUM/comments", nil)
	status(t, rec, 200)
	if cc := rec.Header().Get("Cache-Control"); cc != "private, max-age=600" {
		t.Fatalf("Cache-Control %q", cc)
	}
	body := decode(t, rec)
	if body["sort"] != "top" || body["count"] != "4.4K" || body["next"] != "NEXT_PAGE_TOKEN" || len(body["comments"].([]any)) != 3 {
		t.Fatalf("%v", body)
	}
	if gotKey != "AIzaTESTKEY" || gotVersion != "2.20261028.01.00" {
		t.Fatalf("key %q version %q", gotKey, gotVersion)
	}
	// Cached for the next reader, whoever asks.
	_, token2 := e.newUser()
	status(t, e.doAs(token2, "GET", "/v1/youtube/5_Fayfx2NUM/comments", nil), 200)
	if posts.Load() != 1 {
		t.Fatalf("%d posts", posts.Load())
	}
	// An unknown video: unavailable, still a 200.
	down.Store(true)
	rec = e.do("GET", "/v1/youtube/aaaaaaaaaaa/comments", nil)
	status(t, rec, 200)
	if body := decode(t, rec); body["unavailable"] != true || body["next"] != nil {
		t.Fatalf("%v", body)
	}
}
