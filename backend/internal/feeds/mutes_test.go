// @file mutes_test.go
// @description Mute rules: the matcher (word, phrase, /regex/, title or text, scope), the ingest hook that hides or marks read, the routes (create applies to unread and answers the ids, delete, 404 for another user's folder) and the rule that a hidden story shows in no list.
package feeds_test

import (
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/feeds"
)

func TestMuteMatching(t *testing.T) {
	word := &feeds.MuteRule{Pattern: "ai", Scope: "all", Match: "title", Action: "hide"}
	if !word.Matches("Why AI is everywhere", "") || word.Matches("He said so", "") {
		t.Error("a word matches whole words only")
	}
	phrase := &feeds.MuteRule{Pattern: "Black Friday", Match: "title"}
	if !phrase.Matches("The best black friday deals", "") {
		t.Error("phrase")
	}
	re := &feeds.MuteRule{Pattern: `/^\[sponsored\]/`, Match: "title"}
	if !re.Matches("[Sponsored] Buy", "") || re.Matches("Not [sponsored]", "") {
		t.Error("regex")
	}
	text := &feeds.MuteRule{Pattern: "crypto", Match: "text"}
	if !text.Matches("Plain", "<p>all about <b>crypto</b></p>") {
		t.Error("text match")
	}
	if (&feeds.MuteRule{Pattern: "crypto", Match: "title"}).Matches("Plain", "<p>crypto</p>") {
		t.Error("title rule read the text")
	}
	if _, err := feeds.CompileMutePattern("/([/"); err == nil {
		t.Error("an invalid regex is refused")
	}
	rules := []*feeds.MuteRule{
		{Pattern: "a", Scope: "feed", ScopeID: "f1", Match: "title", Action: "read"},
		{Pattern: "a", Scope: "folder", ScopeID: "c1", Match: "title", Action: "hide"},
	}
	if feeds.MuteStatus(rules, "f1", "c2", "a", "") != "read" || feeds.MuteStatus(rules, "f1", "c1", "a", "") != "removed" ||
		feeds.MuteStatus(rules, "f2", "c2", "a", "") != "" {
		t.Error("scope and precedence")
	}
}

func TestMuteRoutesAndIngest(t *testing.T) {
	e := newEnv(t)
	feedID := e.addFeed("https://example.com/mute.xml")
	now := time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
	in := []feeds.NewEntry{
		{Hash: "m1", Title: "Black Friday deals", URL: "https://example.com/1", Content: "<p>x</p>", PublishedAt: now},
		{Hash: "m2", Title: "A calm story", URL: "https://example.com/2", Content: "<p>x</p>", PublishedAt: now},
	}
	if _, err := e.svc.UpsertEntries(e.feed(feedID), in); err != nil {
		t.Fatal(err)
	}
	rec := e.do("POST", "/v1/mute-rules", map[string]any{"pattern": "black friday", "action": "hide"})
	if rec.Code != 201 {
		t.Fatalf("create %d %s", rec.Code, rec.Body.String())
	}
	b := decode(t, rec)
	if b["count"] != float64(1) || len(b["entry_ids"].([]any)) != 1 {
		t.Fatalf("applied %v", b)
	}
	if got := decode(t, e.do("GET", "/v1/entries?kind=articles", nil))["total"]; got != float64(1) {
		t.Errorf("a hidden story shows in the list: %v", got)
	}
	// A later arrival is hidden at ingest.
	if _, err := e.svc.UpsertEntries(e.feed(feedID), []feeds.NewEntry{{Hash: "m3", Title: "More Black Friday", URL: "https://example.com/3", PublishedAt: now}}); err != nil {
		t.Fatal(err)
	}
	if e.count(`SELECT COUNT(*) FROM entries WHERE status = 'removed'`) != 2 {
		t.Error("ingest did not hide")
	}
	if rec := e.do("POST", "/v1/mute-rules", map[string]any{"pattern": "/([/"}); rec.Code != 400 {
		t.Errorf("bad regex %d", rec.Code)
	}
	if rec := e.do("POST", "/v1/mute-rules", map[string]any{"pattern": "x", "scope": "folder", "scope_id": "nope"}); rec.Code != 404 {
		t.Errorf("unknown folder %d", rec.Code)
	}
	if list := decodeList(t, e.do("GET", "/v1/mute-rules", nil)); len(list) != 1 {
		t.Errorf("list %v", list)
	}
	id := b["rule"].(map[string]any)["id"].(string)
	_, other := e.newUser()
	if rec := e.doAs(other, "DELETE", "/v1/mute-rules/"+id, nil); rec.Code != 404 {
		t.Errorf("another user's rule %d", rec.Code)
	}
	if rec := e.do("DELETE", "/v1/mute-rules/"+id, nil); rec.Code != 204 {
		t.Errorf("delete %d", rec.Code)
	}
}

func TestVideoMuteRules(t *testing.T) {
	rules := []*feeds.MuteRule{
		{Pattern: "unboxing", Scope: "channels", Match: "title", Action: "hide"},
		{Pattern: "vlog", Scope: "feed", ScopeID: "c1", Match: "title", Action: "hide"},
		{Pattern: "news", Scope: "all", Match: "title", Action: "hide"},
	}
	if !feeds.VideoMuted(rules, "c2", "My Unboxing day") || !feeds.VideoMuted(rules, "c1", "Weekly vlog") ||
		feeds.VideoMuted(rules, "c2", "Weekly vlog") || feeds.VideoMuted(rules, "c1", "The news") {
		t.Error("video scope: channels and the one channel, never the article rules")
	}
	if feeds.MuteStatus(rules, "c1", "", "unboxing", "") != "" {
		t.Error("a rule of channels must not touch articles")
	}

	e := newEnv(t)
	ch := e.addFeed("https://example.com/yt.xml", withField("kind", "channel"))
	a := e.addEntry(ch, "v1", daysAgo(1), entryField("title", "Daily vlog 12"), entryField("media_state", "new"))
	b := e.addEntry(ch, "v2", daysAgo(1), entryField("title", "A build"), entryField("media_state", "new"))
	rec := e.do("POST", "/v1/mute-rules", map[string]any{"pattern": "vlog", "scope": "channels"})
	status(t, rec, 201)
	body := decode(t, rec)
	if body["count"].(float64) != 1 {
		t.Fatalf("count %v", body["count"])
	}
	if e.str(`SELECT media_state FROM entries WHERE id = {:i}`, dbx.Params{"i": a}) != "skipped" || e.str(`SELECT media_state FROM entries WHERE id = {:i}`, dbx.Params{"i": b}) != "new" {
		t.Error("the matching video is left out, the other stays in New")
	}
	if _, err := e.svc.UpsertEntries(e.feed(ch), []feeds.NewEntry{{Hash: "v3", Title: "Vlog 13", URL: "https://example.com/3", PublishedAt: time.Now().UTC().Format("2006-01-02T15:04:05.000Z")}}); err != nil {
		t.Fatal(err)
	}
	if e.str(`SELECT media_state FROM entries WHERE hash = 'v3'`) == "new" {
		t.Error("a later matching video is not New")
	}
}
