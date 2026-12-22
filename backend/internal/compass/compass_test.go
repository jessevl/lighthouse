// @file compass_test.go
// @description The Compass features end to end against the fake Compass: summaries of long reads only (shared between
// people), groups of stories from different feeds, Today's lines with cited ids, the digest and the translation streamed
// then stored, the voice's passages and their cached audio, the person's switches, and an app without Compass.
package compass_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/tests"

	"lighthouse/internal/compass"
	"lighthouse/internal/compass/compasstest"
	"lighthouse/internal/config"
	"lighthouse/internal/feeds"
	"lighthouse/internal/server"
	"lighthouse/internal/testutil"
)

type env struct {
	srv   *testutil.Server
	ai    *compass.Service
	fake  *compasstest.Fake
	token string
	uid   string
}

func setup(t *testing.T, withCompass bool) *env {
	t.Helper()
	fake := compasstest.New("lh-token")
	t.Cleanup(fake.Close)
	vars := map[string]string{"SECRET_KEY": "test-secret", "DATA_DIR": t.TempDir()}
	if withCompass {
		vars["LIGHTHOUSE_COMPASS_URL"] = fake.URL
		vars["LIGHTHOUSE_COMPASS_TOKEN"] = "lh-token"
	}
	cfg, err := config.Load(func(k string) string { return vars[k] })
	if err != nil {
		t.Fatal(err)
	}
	e := &env{fake: fake}
	e.srv = testutil.NewServer(t, func(app *tests.TestApp) {
		fs := server.Setup(app, cfg, "test")
		e.ai = fs.Companions[0].(*compass.Service)
	})
	u := testutil.CreateUser(t, e.srv.App, "a@example.test", "password123")
	e.uid, e.token = u.Id, "Bearer "+testutil.Token(t, u)
	return e
}

func (e *env) sql(t *testing.T, q string) {
	t.Helper()
	if _, err := e.srv.App.NonconcurrentDB().NewQuery(q).Execute(); err != nil {
		t.Fatalf("%s: %v", q, err)
	}
}

func words(n int, seed string) string {
	var b strings.Builder
	for i := 0; i < n; i++ {
		fmt.Fprintf(&b, "%s%d ", seed, i%50)
		if i%12 == 11 {
			b.WriteString("end. ")
		}
	}
	return b.String()
}

func iso(d time.Duration) string { return time.Now().Add(-d).UTC().Format("2006-01-02T15:04:05.000Z") }

// seed makes two feeds in one folder: a long read and a short story in the first, and the same news told by the second.
func (e *env) seed(t *testing.T, uid, suffix string) {
	t.Helper()
	e.sql(t, `INSERT INTO categories (id, user_id, title) VALUES ('cat`+suffix+`', '`+uid+`', 'News`+suffix+`')`)
	e.sql(t, `INSERT INTO feeds (id, user_id, title, feed_url, category_id, kind, source_type) VALUES
		('fa`+suffix+`', '`+uid+`', 'Daily A', 'https://a.example/feed', 'cat`+suffix+`', 'articles', 'rss'),
		('fb`+suffix+`', '`+uid+`', 'Daily B', 'https://b.example/feed', 'cat`+suffix+`', 'articles', 'rss')`)
	long := "<p>" + words(500, "river") + "</p><p>Second paragraph about the river.</p>"
	e.sql(t, `INSERT INTO entries (id, user_id, feed_id, hash, title, content, status, published_at, content_fetched) VALUES
		('long`+suffix+`', '`+uid+`', 'fa`+suffix+`', 'h1', 'Flood waters rise along the river delta', '`+long+`', 'unread', '`+iso(time.Hour)+`', 1),
		('short`+suffix+`', '`+uid+`', 'fa`+suffix+`', 'h2', 'Parliament votes on budget tonight', '<p>Parliament votes on the budget tonight in a late session.</p>', 'unread', '`+iso(2*time.Hour)+`', 1),
		('twin`+suffix+`', '`+uid+`', 'fb`+suffix+`', 'h3', 'Flood waters rise along the river delta', '<p>`+words(60, "river")+`</p>', 'unread', '`+iso(3*time.Hour)+`', 1)`)
}

func (e *env) list(t *testing.T) map[string]map[string]any {
	t.Helper()
	res, err := feeds.QueryEntries(e.srv.App, e.uid, map[string]string{"kind": "articles"})
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]map[string]any{}
	for _, en := range res["entries"].([]map[string]any) {
		out[en["id"].(string)] = en
	}
	return out
}

func TestSummariesGroupsAndSharing(t *testing.T) {
	e := setup(t, true)
	e.seed(t, e.uid, "")
	other := testutil.CreateUser(t, e.srv.App, "b@example.test", "password123")
	e.seed(t, other.Id, "2")
	e.ai.RunOnce(context.Background())

	got := e.list(t)
	ai, ok := got["long"]["ai"].(map[string]any)
	if !ok || ai["dek"] != "In short: Flood waters rise along the river delta." || len(ai["points"].([]string)) != 3 || ai["model"] != "Fake-4B" {
		t.Fatalf("long read summary: %#v", got["long"]["ai"])
	}
	if _, ok := got["short"]["ai"]; ok {
		t.Error("a short story got a summary")
	}
	if n := e.fake.Count("/v1/text/summary"); n != 1 {
		t.Errorf("summary asked %d times, want 1 (the second person's copy shares it)", n)
	}
	also, _ := got["long"]["also"].([]map[string]any)
	if len(also) != 1 || also[0]["id"] != "twin" || also[0]["feed_title"] != "Daily B" {
		t.Errorf("also: %#v", got["long"]["also"])
	}
	if _, ok := got["short"]["also"]; ok {
		t.Error("an unrelated story was grouped")
	}
	// The second person's copies group among themselves, never with the first person's.
	res, _ := feeds.QueryEntries(e.srv.App, other.Id, map[string]string{"kind": "articles"})
	for _, en := range res["entries"].([]map[string]any) {
		for _, a := range asList(en["also"]) {
			if !strings.HasSuffix(a["id"].(string), "2") {
				t.Errorf("a group crosses people: %v", a)
			}
		}
	}
}

func asList(v any) []map[string]any {
	l, _ := v.([]map[string]any)
	return l
}

func TestHiddenAndSwitches(t *testing.T) {
	e := setup(t, true)
	rec := e.srv.Get("/v1/ai", e.token)
	var st struct {
		Can       map[string]bool   `json:"can"`
		Show      map[string]bool   `json:"show"`
		Languages []string          `json:"languages"`
		Voice     map[string]string `json:"voice_by_lang"`
		Admin     struct {
			Managed bool `json:"managed"`
		} `json:"admin"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &st)
	if rec.Code != 200 || !st.Can["summary"] || !st.Can["voice"] || !st.Show["summary"] || st.Voice["en"] != "en_alba" || st.Voice["nl"] != "nl_daan" || !st.Admin.Managed {
		t.Fatalf("status %d %s", rec.Code, rec.Body)
	}
	if strings.Join(st.Languages, ",") != "en" {
		t.Errorf("languages %v", st.Languages)
	}
	e.srv.Do(testutil.Request{Method: "PUT", URL: "/v1/settings", Token: e.token, Body: `{"user.ai.hidden":["summary"],"compass.translate":false}`})
	rec = e.srv.Get("/v1/ai", e.token)
	_ = json.Unmarshal(rec.Body.Bytes(), &st)
	if st.Show["summary"] || st.Can["translate"] || !st.Show["digest"] {
		t.Errorf("after hiding: %s", rec.Body)
	}
}

// On a processor the editor's note would take many minutes: it is not offered, asked for or put in the edition.
func TestNoEditorNoteOnAProcessor(t *testing.T) {
	e := setup(t, true)
	e.fake.Device = "cpu"
	e.seed(t, e.uid, "")
	e.sql(t, `UPDATE entries SET image_url = 'https://img.example/p.jpg'`)
	e.srv.Get("/v1/today?tz=Europe/Amsterdam", e.token)
	e.ai.RunOnce(context.Background())
	var st struct{ Can, Show map[string]bool }
	rec := e.srv.Get("/v1/ai", e.token)
	if json.Unmarshal(rec.Body.Bytes(), &st) != nil || st.Can["today"] || !st.Can["summary"] {
		t.Errorf("the note offered on a processor: %s", rec.Body)
	}
	if e.fake.Count("/v1/text/cover") != 0 {
		t.Error("Compass was asked for a note")
	}
	if rec := e.srv.Get("/v1/today?tz=Europe/Amsterdam", e.token); !strings.Contains(rec.Body.String(), `"ai":null`) {
		t.Errorf("a note in the edition: %s", rec.Body)
	}
}

func TestWithoutCompass(t *testing.T) {
	e := setup(t, false)
	e.seed(t, e.uid, "")
	e.ai.RunOnce(context.Background())
	if _, ok := e.list(t)["long"]["ai"]; ok {
		t.Error("a summary without Compass")
	}
	rec := e.srv.Get("/v1/ai", e.token)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"configured":false`) || strings.Contains(rec.Body.String(), `"summary":true,"today"`) && strings.Contains(rec.Body.String(), `"can":{"digest":true`) {
		t.Errorf("status without Compass: %s", rec.Body)
	}
	if rec := e.srv.Get("/v1/entries/long/speech", e.token); rec.Code != http.StatusServiceUnavailable {
		t.Errorf("speech without Compass: %d", rec.Code)
	}
	if rec := e.srv.Do(testutil.Request{Method: "POST", URL: "/v1/ai/digest", Token: e.token, Body: `{"since":1}`}); rec.Code != http.StatusServiceUnavailable {
		t.Errorf("digest without Compass: %d", rec.Code)
	}
	if e.fake.Count("/v1/capabilities") != 0 {
		t.Error("Compass was asked although it is not configured")
	}
}

func TestTodayLinesCiteStories(t *testing.T) {
	e := setup(t, true)
	e.seed(t, e.uid, "")
	// Pictures put the three seeded stories in Top stories; three more short ones make a folder (no intro is written).
	e.sql(t, `UPDATE entries SET image_url = 'https://img.example/p.jpg'`)
	e.sql(t, `INSERT INTO entries (id, user_id, feed_id, hash, title, content, status, published_at) VALUES
		('x1', '`+e.uid+`', 'fa', 'x1', 'Trains run late', '<p>Late trains.</p>', 'unread', '`+iso(4*time.Hour)+`'),
		('x2', '`+e.uid+`', 'fa', 'x2', 'Schools open', '<p>Schools.</p>', 'unread', '`+iso(5*time.Hour)+`'),
		('x3', '`+e.uid+`', 'fb', 'x3', 'Markets calm', '<p>Markets.</p>', 'unread', '`+iso(6*time.Hour)+`')`)
	type today struct {
		Edition struct {
			AI *struct {
				Note  []compass.Line `json:"note"`
				Model string         `json:"model"`
				Done  bool           `json:"done"`
			} `json:"ai"`
		} `json:"edition"`
	}
	get := func(token string) (today, string) {
		rec := e.srv.Do(testutil.Request{Method: "GET", URL: "/v1/today?tz=Europe/Amsterdam", Token: token})
		var out today
		if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &out) != nil {
			t.Fatalf("today: %d %s", rec.Code, rec.Body)
		}
		return out, rec.Body.String()
	}
	// long and twin tell the same news: the note is asked about it once.
	e.sql(t, `INSERT INTO entry_ai (entry_id, user_id, feed_id, grp) VALUES ('long', '`+e.uid+`', 'fa', 'g1'), ('twin', '`+e.uid+`', 'fb', 'g1')`)
	// Binding wakes the worker; the lines are written into the edition, ahead of the next look.
	if first, _ := get(e.token); first.Edition.AI != nil {
		t.Fatalf("lines before the worker ran: %+v", first.Edition.AI)
	}
	e.ai.RunOnce(context.Background())
	out, body := get(e.token)
	ai := out.Edition.AI
	if ai == nil || !ai.Done || len(ai.Note) != 3 || ai.Model != "Fake-4B" {
		t.Fatalf("note: %s", body)
	}
	// Story 99 does not exist: only the real story stays cited. The first sentence is the first paragraph.
	if len(ai.Note[0].IDs) != 1 || ai.Note[0].IDs[0] != "long" || ai.Note[0].Para != 0 || ai.Note[1].Para != 1 || ai.Note[2].Para != 1 {
		t.Errorf("note: %+v", ai.Note)
	}
	// The other feed's report goes along as facts of the story that is asked about.
	stories, _ := e.fake.Cover["stories"].([]any)
	if first, _ := stories[0].(map[string]any); !strings.Contains(fmt.Sprint(first["facts"]), "Daily B: ") || first["told"] != 2.0 {
		t.Errorf("the note's first story: %v", first)
	}
	for _, l := range ai.Note {
		if slices.Contains(l.IDs, "twin") {
			t.Errorf("the same news twice: %+v", ai.Note)
		}
	}
	if strings.Contains(body, `"sections":{`) || e.fake.Count("/v1/text/section") != 0 {
		t.Errorf("section intros asked for or stored: %s", body)
	}
	// Another person's edition is bound from their own stories only.
	other := testutil.CreateUser(t, e.srv.App, "b@example.test", "password123")
	get("Bearer " + testutil.Token(t, other))
	e.ai.RunOnce(context.Background())
	if _, body := get("Bearer " + testutil.Token(t, other)); strings.Contains(body, "Flood") {
		t.Errorf("foreign stories in lines: %s", body)
	}
}

func TestDigestAndTranslateStreamThenStore(t *testing.T) {
	e := setup(t, true)
	e.seed(t, e.uid, "")
	since := time.Now().Add(-4 * 24 * time.Hour).UnixMilli()
	rec := e.srv.Do(testutil.Request{Method: "POST", URL: "/v1/ai/digest", Token: e.token, Body: fmt.Sprintf(`{"since":%d}`, since)})
	if !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/event-stream") || !strings.Contains(rec.Body.String(), "event: delta") || !strings.Contains(rec.Body.String(), `"ids":["`) {
		t.Fatalf("digest stream: %s", rec.Body)
	}
	rec = e.srv.Do(testutil.Request{Method: "POST", URL: "/v1/ai/digest", Token: e.token, Body: fmt.Sprintf(`{"since":%d}`, since)})
	if !strings.HasPrefix(rec.Header().Get("Content-Type"), "application/json") || !strings.Contains(rec.Body.String(), "While away") || !strings.Contains(rec.Body.String(), `"stories":[{"id":"`) {
		t.Fatalf("digest stored: %s", rec.Body)
	}

	rec = e.srv.Do(testutil.Request{Method: "POST", URL: "/v1/entries/long/translate", Token: e.token, Body: `{"to":"nl"}`})
	if !strings.Contains(rec.Body.String(), "event: done") || !strings.Contains(rec.Body.String(), `"title":"[nl] Flood waters`) {
		t.Fatalf("translate stream: %s", rec.Body)
	}
	rec = e.srv.Do(testutil.Request{Method: "POST", URL: "/v1/entries/long/translate", Token: e.token, Body: `{"to":"nl"}`})
	var tr struct {
		Paragraphs []string `json:"paragraphs"`
		From       string   `json:"from"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &tr); err != nil || len(tr.Paragraphs) != 2 || tr.From != "de" {
		t.Fatalf("translate stored: %s", rec.Body)
	}
	if e.fake.Count("/v1/text/translate") != 1 {
		t.Error("the stored translation was asked again")
	}
	other := testutil.CreateUser(t, e.srv.App, "b@example.test", "password123")
	if rec := e.srv.Do(testutil.Request{Method: "POST", URL: "/v1/entries/long/translate", Token: "Bearer " + testutil.Token(t, other), Body: `{}`}); rec.Code != 404 {
		t.Errorf("another person's story: %d", rec.Code)
	}
}

func TestSpeechPassagesAndCache(t *testing.T) {
	e := setup(t, true)
	e.seed(t, e.uid, "")
	rec := e.srv.Get("/v1/entries/long/speech", e.token)
	var sp struct {
		Passages []string `json:"passages"`
		Voice    string   `json:"voice"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &sp); err != nil || len(sp.Passages) < 3 || sp.Voice != "en_alba" {
		t.Fatalf("passages: %d %s", rec.Code, rec.Body)
	}
	if len(sp.Passages[0]) > 140 || len(sp.Passages[2]) > 320 {
		t.Errorf("passage sizes %d %d", len(sp.Passages[0]), len(sp.Passages[2]))
	}
	rec = e.srv.Get("/v1/entries/long/speech/0?voice=en_george", e.token)
	if rec.Code != 200 || rec.Header().Get("Content-Type") != "audio/mpeg" || !strings.Contains(rec.Body.String(), "en_george en: "+sp.Passages[0]) {
		t.Fatalf("audio: %d %q", rec.Code, rec.Body)
	}
	rec = e.srv.Get("/v1/entries/long/speech/0?voice=en_george", e.token)
	if rec.Code != 200 || e.fake.Count("/v1/speak") != 1 {
		t.Errorf("second ask was not a file read: %d calls", e.fake.Count("/v1/speak"))
	}
	other := "Bearer " + testutil.Token(t, testutil.CreateUser(t, e.srv.App, "b@example.test", "password123"))
	for _, p := range []string{"/v1/entries/long/speech", "/v1/entries/long/speech/0"} {
		if rec := e.srv.Get(p, other); rec.Code != 404 {
			t.Errorf("%s for another person: %d", p, rec.Code)
		}
	}
	if rec := e.srv.Get("/v1/entries/long/speech/999", e.token); rec.Code != 404 {
		t.Errorf("past the end: %d", rec.Code)
	}
	// Up next: the voice is made ahead.
	e.sql(t, `INSERT INTO queue_items (id, user_id, queue, kind, entry_id, position) VALUES ('q1', '`+e.uid+`', 'up_next', 'story', 'long', 1)`)
	e.ai.RunOnce(context.Background())
	if n := e.fake.Count("/v1/speak"); n != 1+len(sp.Passages) {
		t.Errorf("made ahead: %d speak calls, want %d", n, 1+len(sp.Passages))
	}
}

// A story is read in its own language, by the voice the person chose for it; one no voice speaks is left alone.
func TestSpeechInTheStorysLanguage(t *testing.T) {
	e := setup(t, true)
	e.seed(t, e.uid, "")
	const nl = "<p>De rivier is een van de langste van het land, maar het water staat niet zo hoog als vorig jaar.</p>"
	const de = "<p>Der Fluss ist einer der längsten und das Wasser steht nicht so hoch wie im letzten Jahr, aber es ist auch noch nicht vorbei.</p>"
	e.sql(t, `UPDATE entries SET content = '`+nl+`' WHERE id = 'short'`)
	e.sql(t, `UPDATE entries SET content = '`+de+`' WHERE id = 'twin'`)
	voice := func(id string) string {
		t.Helper()
		var sp struct{ Voice, Lang string }
		rec := e.srv.Get("/v1/entries/"+id+"/speech", e.token)
		if err := json.Unmarshal(rec.Body.Bytes(), &sp); err != nil {
			t.Fatalf("%s: %d %s", id, rec.Code, rec.Body)
		}
		return sp.Lang + " " + sp.Voice
	}
	if v := voice("short"); v != "nl nl_daan" {
		t.Fatalf("Dutch story: %q", v)
	}
	if v := voice("twin"); v != "de " {
		t.Errorf("German story: %q", v)
	}
	e.srv.Do(testutil.Request{Method: "PUT", URL: "/v1/settings", Token: e.token, Body: `{"user.speech.voice.nl":"nl_anna","user.speech.voice":"en_george"}`})
	if v := voice("short"); v != "nl nl_anna" {
		t.Errorf("chosen Dutch voice: %q", v)
	}
	// An English voice does not read a Dutch story, also when asked for.
	if rec := e.srv.Get("/v1/entries/short/speech/0?voice=en_george", e.token); rec.Code != 200 || !strings.Contains(rec.Body.String(), "nl_anna nl: ") {
		t.Errorf("Dutch audio: %d %q", rec.Code, rec.Body)
	}
	if rec := e.srv.Get("/v1/entries/twin/speech/0", e.token); rec.Code != 422 {
		t.Errorf("German audio: %d", rec.Code)
	}
	if rec := e.srv.Get("/v1/speech/preview?voice=nl_daan", e.token); !strings.Contains(rec.Body.String(), "nl_daan nl: Zo klinken") {
		t.Errorf("Dutch preview: %q", rec.Body)
	}
	before := e.fake.Count("/v1/speak")
	e.sql(t, `INSERT INTO queue_items (id, user_id, queue, kind, entry_id, position) VALUES ('q1', '`+e.uid+`', 'up_next', 'story', 'twin', 1)`)
	e.ai.RunOnce(context.Background())
	if n := e.fake.Count("/v1/speak"); n != before {
		t.Errorf("a German story was made ahead: %d calls", n-before)
	}
}

func TestCleanupDropsWhatIsGone(t *testing.T) {
	e := setup(t, true)
	e.seed(t, e.uid, "")
	e.ai.RunOnce(context.Background())
	e.sql(t, `DELETE FROM entries WHERE id = 'long'`)
	if err := e.ai.Cleanup(); err != nil {
		t.Fatal(err)
	}
	var n int
	_ = e.srv.App.DB().NewQuery(`SELECT COUNT(*) FROM ai_texts WHERE task = 'summary'`).Row(&n)
	if n != 0 {
		t.Errorf("%d unused summaries kept", n)
	}
}

// A story Compass fails on (500 model_error) is given up after three tries; the step that met it rests, longer each
// time, and the other steps go on meanwhile.
func TestAFailingStoryIsGivenUp(t *testing.T) {
	e := setup(t, true)
	e.seed(t, e.uid, "")
	e.fake.Poison = "river"
	state := func(id string) (summary, model string) {
		var r struct {
			S string `db:"summary_state"`
			M string `db:"vec_model"`
		}
		_ = e.srv.App.DB().NewQuery(`SELECT summary_state, vec_model FROM entry_ai WHERE entry_id = {:e}`).Bind(map[string]any{"e": id}).One(&r)
		return r.S, r.M
	}
	e.ai.RunOnce(context.Background())
	// The embedding batch failed, and the summaries were still tried.
	if e.fake.Count("/v1/embed") != 1 || e.fake.Count("/v1/text/summary") != 1 {
		t.Fatalf("first pass: %d embeds, %d summaries", e.fake.Count("/v1/embed"), e.fake.Count("/v1/text/summary"))
	}
	if d := e.ai.Resting("related"); d < 2*time.Minute || d > 3*time.Minute {
		t.Errorf("first rest %v", d)
	}
	e.ai.RunOnce(context.Background())
	if e.fake.Count("/v1/embed") != 1 {
		t.Error("a resting step ran")
	}
	e.ai.Unrest()
	e.ai.RunOnce(context.Background())
	if d := e.ai.Resting("related"); d < 5*time.Minute || d > 6*time.Minute {
		t.Errorf("second rest %v, want twice the first", d)
	}
	for i := 0; i < 3; i++ {
		e.ai.Unrest()
		e.ai.RunOnce(context.Background())
	}
	if s, _ := state("long"); s != "failed" {
		t.Errorf("long read's summary state %q", s)
	}
	for id, want := range map[string]string{"long": "failed", "twin": "failed", "short": "fake-e5"} {
		if _, m := state(id); m != want {
			t.Errorf("%s embedded by %q, want %q", id, m, want)
		}
	}
	embeds, summaries := e.fake.Count("/v1/embed"), e.fake.Count("/v1/text/summary")
	if summaries != 3 {
		t.Errorf("summary asked %d times, want 3", summaries)
	}
	e.ai.Unrest()
	e.ai.RunOnce(context.Background())
	if e.fake.Count("/v1/embed") != embeds || e.fake.Count("/v1/text/summary") != summaries {
		t.Error("given-up stories asked again")
	}
}

// A request cancelled while the capabilities are read gets its own error; the read goes on, is remembered, and the
// next request has the features.
func TestCancelledRequestDoesNotHideCapabilities(t *testing.T) {
	fake := compasstest.New("lh-token")
	defer fake.Close()
	release := make(chan struct{})
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-release
		fake.Config.Handler.ServeHTTP(w, r)
	}))
	defer slow.Close()
	c := compass.NewClient(func() compass.Config { return compass.Config{URL: slow.URL, Token: "lh-token"} })
	ctx, cancel := context.WithCancel(context.Background())
	got := make(chan error, 1)
	go func() {
		_, err := c.Capabilities(ctx)
		got <- err
	}()
	time.Sleep(20 * time.Millisecond)
	cancel()
	if err := <-got; !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled request: %v", err)
	}
	close(release)
	caps, err := c.Capabilities(context.Background())
	if err != nil || caps == nil || caps.Models["text"] == "" {
		t.Fatalf("after a cancelled request: %+v %v", caps, err)
	}
	// An already cancelled request is not remembered as a failure either.
	c2 := compass.NewClient(func() compass.Config { return compass.Config{URL: fake.URL, Token: "lh-token"} })
	done, stop := context.WithCancel(context.Background())
	stop()
	_, _ = c2.Capabilities(done)
	if caps, err := c2.Capabilities(context.Background()); err != nil || caps == nil {
		t.Errorf("after an already cancelled request: %v", err)
	}
}
