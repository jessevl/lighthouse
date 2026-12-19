// @file service_test.go
// @description Today's edition end to end through /v1/today: the first request binds, the ETag answers 304 until the
// edition changes, the same edition on a second device, Add them, lead, hold and Undo, fewer like this, a new edition
// now, the issues, a folder hidden since the bind, the evening edition's minimum, the schedule binding at 06:00 in the
// person's zone, and a removed person's rows. Also the bind time over 500 unread stories.
package edition_test

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/tests"

	"lighthouse/internal/config"
	"lighthouse/internal/edition"
	"lighthouse/internal/server"
	"lighthouse/internal/testutil"
)

type env struct {
	srv   *testutil.Server
	ed    *edition.Service
	token string
	uid   string
	clock time.Time
}

func setup(t *testing.T) *env {
	t.Helper()
	vars := map[string]string{"SECRET_KEY": "test-secret", "DATA_DIR": t.TempDir()}
	cfg, err := config.Load(func(k string) string { return vars[k] })
	if err != nil {
		t.Fatal(err)
	}
	e := &env{}
	ams, _ := time.LoadLocation("Europe/Amsterdam")
	e.clock = time.Date(2026, 10, 26, 8, 0, 0, 0, ams)
	e.srv = testutil.NewServer(t, func(app *tests.TestApp) {
		fs := server.Setup(app, cfg, "test")
		for _, c := range fs.Companions {
			if s, ok := c.(*edition.Service); ok {
				e.ed = s
			}
		}
	})
	e.ed.Now = func() time.Time { return e.clock }
	u := testutil.CreateUser(t, e.srv.App, "a@example.test", "password123")
	e.uid, e.token = u.Id, "Bearer "+testutil.Token(t, u)
	return e
}

func (e *env) sql(t testing.TB, q string, args ...any) {
	t.Helper()
	if _, err := e.srv.App.NonconcurrentDB().NewQuery(fmt.Sprintf(q, args...)).Execute(); err != nil {
		t.Fatalf("%s: %v", q, err)
	}
}

// seed makes two folders with two feeds each and n unread stories, one every 10 minutes back from a minute before the
// clock; every third has a picture, every fifth is a long read.
func (e *env) seed(t testing.TB, uid string, n int) {
	t.Helper()
	e.sql(t, `INSERT INTO categories (id, user_id, title, position) VALUES ('c1%[1]s', '%[1]s', 'World', 1), ('c2%[1]s', '%[1]s', 'Tech', 2)`, uid)
	e.sql(t, `INSERT INTO feeds (id, user_id, title, feed_url, category_id, kind, source_type) VALUES
		('fa%[1]s', '%[1]s', 'Daily A', 'https://a.example/feed', 'c1%[1]s', 'articles', 'rss'),
		('fb%[1]s', '%[1]s', 'Daily B', 'https://b.example/feed', 'c1%[1]s', 'articles', 'rss'),
		('fc%[1]s', '%[1]s', 'Daily C', 'https://c.example/feed', 'c2%[1]s', 'articles', 'rss'),
		('fd%[1]s', '%[1]s', 'Daily D', 'https://d.example/feed', 'c2%[1]s', 'articles', 'rss')`, uid)
	e.add(t, uid, 0, n, e.clock.Add(-time.Minute))
}

// add stores n unread stories, one every 10 minutes back from at, each stored when it was published.
func (e *env) add(t testing.TB, uid string, from, n int, at time.Time) {
	t.Helper()
	e.addStored(t, uid, from, n, at, time.Time{})
}

// addStored stores n unread stories published one every 10 minutes back from at, all stored (fetched) at stored, or each
// when it was published when stored is zero.
func (e *env) addStored(t testing.TB, uid string, from, n int, at, stored time.Time) {
	t.Helper()
	var b strings.Builder
	for i := from; i < from+n; i++ {
		if b.Len() > 0 {
			b.WriteString(",")
		}
		feed := []string{"fa", "fb", "fc", "fd"}[i%4] + uid
		img, mins := "", 3
		if i%3 == 0 {
			img = "https://img.example/" + fmt.Sprint(i) + ".jpg"
		}
		if i%5 == 0 {
			mins = 15
		}
		at := at.Add(-time.Duration(i-from) * 10 * time.Minute)
		st := stored
		if st.IsZero() {
			st = at
		}
		pub := at.UTC().Format("2006-01-02T15:04:05.000Z")
		fmt.Fprintf(&b, `('e%04d%s', '%s', '%s', 'h%d', 'Story %d', '<p>Story %d text.</p>', 'unread', '%s', '%s', %d, '%s', 'https://x.example/%s/%d')`,
			i, uid, uid, feed, i, i, i, pub, st.UTC().Format("2006-01-02 15:04:05"), mins, img, uid, i)
	}
	e.sql(t, "%s", `INSERT INTO entries (id, user_id, feed_id, hash, title, content, status, published_at, created_at, reading_time, image_url, url) VALUES `+b.String())
}

type answer struct {
	Edition struct {
		ID       string `json:"id"`
		BoundAt  int64  `json:"boundAt"`
		Date     string `json:"date"`
		Kind     string `json:"kind"`
		Manual   bool   `json:"manual"`
		Lead     string `json:"lead"`
		Sections []struct {
			ID       string   `json:"id"`
			Kind     string   `json:"kind"`
			StoryIDs []string `json:"storyIds"`
		} `json:"sections"`
		Cards map[string]json.RawMessage `json:"cards"`
	} `json:"edition"`
	NewCount      int   `json:"newCount"`
	Evening       bool  `json:"evening"`
	NextBindAt    int64 `json:"nextBindAt"`
	WeightedFeeds int   `json:"weightedFeeds"`
	Held          []struct {
		ID     string `json:"id"`
		FeedID string `json:"feedId"`
	} `json:"heldForTomorrow"`
}

func (a answer) ids() []string {
	var out []string
	for _, s := range a.Edition.Sections {
		out = append(out, s.StoryIDs...)
	}
	return out
}

func (e *env) do(t *testing.T, method, url, body string, headers map[string]string) (int, answer, string) {
	t.Helper()
	rec := e.srv.Do(testutil.Request{Method: method, URL: url, Token: e.token, Body: body, Headers: headers})
	var a answer
	if rec.Code == 200 {
		if err := json.Unmarshal(rec.Body.Bytes(), &a); err != nil {
			t.Fatalf("%s %s: %v %s", method, url, err, rec.Body)
		}
	}
	return rec.Code, a, rec.Header().Get("ETag")
}

func TestTodayBindsOnceAndAnswersWithAnETag(t *testing.T) {
	e := setup(t)
	e.seed(t, e.uid, 40)
	code, a, etag := e.do(t, "GET", "/v1/today?tz=Europe/Amsterdam", "", nil)
	if code != 200 {
		t.Fatalf("first: %d %s", code, e.srv.Do(testutil.Request{Method: "GET", URL: "/v1/today", Token: e.token}).Body)
	}
	if a.Edition.Date != "2026-10-26" || a.Edition.Kind != "morning" || len(a.ids()) == 0 || etag == "" {
		t.Fatalf("first: %d %+v", code, a.Edition)
	}
	if a.Edition.Sections[0].Kind != "top" || len(a.Edition.Cards) != len(a.ids()) {
		t.Errorf("sections %+v, %d cards", a.Edition.Sections, len(a.Edition.Cards))
	}
	if want := time.Date(2026, 10, 27, 6, 0, 0, 0, e.clock.Location()).UnixMilli(); a.NextBindAt != want {
		t.Errorf("next bind %d, want %d", a.NextBindAt, want)
	}
	// A second device gets the same edition; an unchanged one is a 304.
	code, b, _ := e.do(t, "GET", "/v1/today", "", nil)
	if code != 200 || b.Edition.BoundAt != a.Edition.BoundAt || strings.Join(b.ids(), ",") != strings.Join(a.ids(), ",") {
		t.Errorf("second device: %d %v", code, b.Edition.BoundAt)
	}
	if code, _, _ := e.do(t, "GET", "/v1/today", "", map[string]string{"If-None-Match": etag}); code != 304 {
		t.Errorf("unchanged: %d", code)
	}
	// Later the same day: the same edition, with a count of what came since.
	e.clock = e.clock.Add(2 * time.Hour)
	e.add(t, e.uid, 100, 4, e.clock.Add(-time.Minute))
	code, c, etag2 := e.do(t, "GET", "/v1/today", "", map[string]string{"If-None-Match": etag})
	if code != 200 || c.Edition.BoundAt != a.Edition.BoundAt || c.NewCount != 4 || etag2 == etag {
		t.Errorf("later: %d bound %d new %d", code, c.Edition.BoundAt, c.NewCount)
	}
	// Add them: a last section, the count back to 0.
	code, d, _ := e.do(t, "POST", "/v1/today/add", "", nil)
	last := d.Edition.Sections[len(d.Edition.Sections)-1]
	if code != 200 || last.ID != "new" || len(last.StoryIDs) != 4 || d.NewCount != 0 {
		t.Errorf("add: %d %+v new %d", code, last, d.NewCount)
	}
	// The next morning binds a new edition; the old one is an issue.
	e.clock = e.clock.Add(24 * time.Hour)
	_, next, _ := e.do(t, "GET", "/v1/today", "", nil)
	if next.Edition.Date != "2026-10-27" || next.Edition.BoundAt == a.Edition.BoundAt {
		t.Errorf("next day: %+v", next.Edition.Date)
	}
	rec := e.srv.Do(testutil.Request{Method: "GET", URL: "/v1/today/issues", Token: e.token})
	if !strings.Contains(rec.Body.String(), a.Edition.ID) {
		t.Errorf("issues: %s", rec.Body)
	}
	rec = e.srv.Do(testutil.Request{Method: "GET", URL: "/v1/today/issues/" + a.Edition.ID, Token: e.token})
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"id":"new"`) {
		t.Errorf("issue: %d", rec.Code)
	}
}

// A story published before the bind but fetched after it is new: counted, added by Add them, and in the evening edition.
func TestALateFetchedStoryIsNew(t *testing.T) {
	e := setup(t)
	ams := e.clock.Location()
	e.clock = time.Date(2026, 10, 26, 6, 0, 0, 0, ams)
	e.seed(t, e.uid, 40)
	rec := e.srv.Do(testutil.Request{Method: "PUT", URL: "/v1/today/options", Token: e.token, Body: `{"evening":true,"weekend":false}`})
	if rec.Code != 200 {
		t.Fatalf("options: %d %s", rec.Code, rec.Body)
	}
	_, a, _ := e.do(t, "GET", "/v1/today?tz=Europe/Amsterdam", "", nil)
	if a.Edition.Kind != "morning" || len(a.ids()) == 0 {
		t.Fatalf("morning: %+v", a.Edition)
	}
	// Published 05:40, fetched 06:30; a second one fetched in the very second of the bind.
	e.clock = time.Date(2026, 10, 26, 6, 30, 0, 0, ams)
	e.addStored(t, e.uid, 500, 1, time.Date(2026, 10, 26, 5, 40, 0, 0, ams), e.clock)
	e.addStored(t, e.uid, 501, 1, time.Date(2026, 10, 26, 5, 30, 0, 0, ams), time.Date(2026, 10, 26, 6, 0, 0, 0, ams))
	late := []string{"e0500" + e.uid, "e0501" + e.uid}
	for _, id := range late {
		if slices.Contains(a.ids(), id) {
			t.Fatalf("%s is in the morning edition", id)
		}
	}
	e.clock = e.clock.Add(time.Minute)
	_, b, _ := e.do(t, "GET", "/v1/today", "", nil)
	if b.NewCount != 2 {
		t.Errorf("new %d, want 2", b.NewCount)
	}
	_, c, _ := e.do(t, "POST", "/v1/today/add", "", nil)
	last := c.Edition.Sections[len(c.Edition.Sections)-1]
	if last.ID != "new" || !slices.Equal(last.StoryIDs, late) || c.NewCount != 0 {
		t.Errorf("add: %+v new %d", last, c.NewCount)
	}
	// The evening takes what was stored since the morning, whenever it was published.
	e.addStored(t, e.uid, 600, 8, time.Date(2026, 10, 26, 6, 10, 0, 0, ams), time.Date(2026, 10, 26, 16, 0, 0, 0, ams))
	e.clock = time.Date(2026, 10, 26, 18, 0, 0, 0, ams)
	_, ev, _ := e.do(t, "GET", "/v1/today", "", nil)
	if ev.Edition.Kind != "evening" {
		t.Fatalf("evening: %s", ev.Edition.Kind)
	}
	for _, id := range ev.ids() {
		if slices.Contains(a.ids(), id) {
			t.Errorf("%s again in the evening", id)
		}
	}
	if !slices.Contains(ev.ids(), "e0600"+e.uid) || !slices.Contains(ev.ids(), late[0]) {
		t.Errorf("evening misses late stories: %v", ev.ids())
	}
}

// An answer kept from before a change of the settings is not reused after it, even when the change did not reach the
// cache (it landed while the answer was being built).
func TestTheKeptAnswerFollowsTheSettings(t *testing.T) {
	e := setup(t)
	e.seed(t, e.uid, 10)
	if _, a, _ := e.do(t, "GET", "/v1/today?tz=Europe/Amsterdam", "", nil); a.Evening {
		t.Fatal("evening on")
	}
	e.sql(t, `UPDATE edition_prefs SET evening = 1 WHERE user_id = '%s'`, e.uid)
	if _, b, _ := e.do(t, "GET", "/v1/today", "", nil); !b.Evening {
		t.Error("the kept answer still says evening off")
	}
}

func TestTheHandThroughTheRoutes(t *testing.T) {
	e := setup(t)
	e.seed(t, e.uid, 40)
	_, a, _ := e.do(t, "GET", "/v1/today?tz=Europe/Amsterdam", "", nil)
	pick := a.Edition.Sections[len(a.Edition.Sections)-1].StoryIDs[0]
	_, led, _ := e.do(t, "POST", "/v1/today/lead", `{"id":"`+pick+`"}`, nil)
	if led.Edition.Lead != pick || led.Edition.Sections[0].StoryIDs[0] != pick {
		t.Errorf("lead: %+v", led.Edition.Sections[0])
	}
	_, held, _ := e.do(t, "POST", "/v1/today/hold", `{"id":"`+pick+`"}`, nil)
	if strings.Contains(strings.Join(held.ids(), ","), pick) || len(held.Held) != 1 || held.Held[0].FeedID == "" || held.Edition.Lead != "" {
		t.Errorf("hold: %+v %+v", held.Held, held.Edition.Lead)
	}
	_, back, _ := e.do(t, "POST", "/v1/today/unhold", `{"id":"`+pick+`"}`, nil)
	if back.Edition.Sections[0].StoryIDs[0] != pick || back.Edition.Lead != pick || len(back.Held) != 0 {
		t.Errorf("undo: %+v", back.Edition.Sections[0])
	}
	// Held again, it leads tomorrow's edition.
	e.do(t, "POST", "/v1/today/hold", `{"id":"`+pick+`"}`, nil)
	rec := e.srv.Do(testutil.Request{Method: "PUT", URL: "/v1/today/weights", Token: e.token, Body: `{"feed_id":"fa` + e.uid + `","bump":true}`})
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"before":0`) {
		t.Errorf("fewer: %d %s", rec.Code, rec.Body)
	}
	e.clock = e.clock.Add(24 * time.Hour)
	_, next, _ := e.do(t, "GET", "/v1/today", "", nil)
	if next.Edition.Sections[0].StoryIDs[0] != pick || next.WeightedFeeds != 1 || len(next.Held) != 0 {
		t.Errorf("next: %+v weighted %d held %v", next.Edition.Sections[0], next.WeightedFeeds, next.Held)
	}
	if code, _, _ := e.do(t, "POST", "/v1/today/lead", `{"id":"nope"}`, nil); code != 404 {
		t.Errorf("lead of a story not in it: %d", code)
	}
	// A new edition now goes on top; with nothing unread it says so.
	_, manual, _ := e.do(t, "POST", "/v1/today/bind", "", nil)
	if !manual.Edition.Manual || manual.Edition.BoundAt <= next.Edition.BoundAt {
		t.Errorf("manual: %+v", manual.Edition.Manual)
	}
	e.sql(t, `UPDATE entries SET status = 'read'`)
	if code, _, _ := e.do(t, "POST", "/v1/today/bind", "", nil); code != 409 {
		t.Errorf("nothing to bind: %d", code)
	}
}

func TestHiddenSinceTheBindAndTheEvening(t *testing.T) {
	e := setup(t)
	e.seed(t, e.uid, 40)
	rec := e.srv.Do(testutil.Request{Method: "PUT", URL: "/v1/today/options", Token: e.token, Body: `{"evening":true,"weekend":false}`})
	if rec.Code != 200 {
		t.Fatalf("options: %d %s", rec.Code, rec.Body)
	}
	_, a, _ := e.do(t, "GET", "/v1/today?tz=Europe/Amsterdam", "", nil)
	e.sql(t, `UPDATE categories SET hide_globally = 1 WHERE id = 'c2%s'`, e.uid)
	e.clock = e.clock.Add(3 * time.Minute) // past the answer's reuse
	_, b, _ := e.do(t, "GET", "/v1/today", "", nil)
	if b.Edition.BoundAt != a.Edition.BoundAt || len(b.ids()) >= len(a.ids()) {
		t.Errorf("hidden folder stays: %d of %d", len(b.ids()), len(a.ids()))
	}
	for _, s := range b.Edition.Sections {
		if s.ID == "folder:c2"+e.uid {
			t.Error("hidden folder's section stays")
		}
	}
	// 17:00 with two stories since the morning: the morning stays, the evening is handled.
	e.clock = time.Date(2026, 10, 26, 17, 30, 0, 0, e.clock.Location())
	e.add(t, e.uid, 200, 2, e.clock.Add(-time.Minute))
	_, ev, _ := e.do(t, "GET", "/v1/today", "", nil)
	if ev.Edition.BoundAt != a.Edition.BoundAt {
		t.Error("an evening edition from two stories")
	}
	// The next evening, with enough since the morning: an evening edition of those only.
	e.clock = time.Date(2026, 10, 27, 9, 0, 0, 0, e.clock.Location())
	_, m, _ := e.do(t, "GET", "/v1/today", "", nil)
	e.clock = time.Date(2026, 10, 27, 18, 0, 0, 0, e.clock.Location())
	e.add(t, e.uid, 300, 8, e.clock.Add(-time.Minute))
	e.sql(t, `UPDATE categories SET hide_globally = 0`)
	_, ev, _ = e.do(t, "GET", "/v1/today", "", nil)
	if ev.Edition.Kind != "evening" || ev.Edition.BoundAt == m.Edition.BoundAt || len(ev.ids()) != 8 {
		t.Errorf("evening: %s %d stories", ev.Edition.Kind, len(ev.ids()))
	}
}

func TestTheScheduleBindsInThePersonsZoneAndForgetsTheRemoved(t *testing.T) {
	e := setup(t)
	e.seed(t, e.uid, 20)
	e.do(t, "GET", "/v1/today?tz=America/New_York", "", nil)
	var n int
	count := func() int {
		_ = e.srv.App.DB().NewQuery(`SELECT COUNT(*) FROM editions WHERE user_id = {:u}`).Bind(map[string]any{"u": e.uid}).Row(&n)
		return n
	}
	// 08:00 in Amsterdam is 03:00 in New York: still the 25th there.
	if c := count(); c != 1 {
		t.Fatalf("%d editions", c)
	}
	e.clock = time.Date(2026, 10, 26, 10, 59, 0, 0, e.clock.Location()) // 05:59 in New York
	e.ed.Tick()
	if c := count(); c != 1 {
		t.Errorf("bound before 06:00: %d", c)
	}
	e.clock = e.clock.Add(2 * time.Minute)
	e.ed.Tick()
	if c := count(); c != 2 {
		t.Errorf("not bound at 06:00: %d", c)
	}
	e.sql(t, `DELETE FROM entries`)
	e.sql(t, `DELETE FROM feeds`)
	e.sql(t, `DELETE FROM categories`)
	user, _ := e.srv.App.FindRecordById("users", e.uid)
	if err := e.srv.App.Delete(user); err != nil {
		t.Fatal(err)
	}
	if c := count(); c != 0 {
		t.Errorf("%d editions of a removed person", c)
	}
}

// TestBindTime binds over 500 unread stories (and 1500 more) and reports how long the first Today answer takes, cold
// (bind and cards) and warm (the kept answer and the count).
func TestBindTime(t *testing.T) {
	e := setup(t)
	e.seed(t, e.uid, 2000)
	t0 := time.Now()
	code, a, etag := e.do(t, "GET", "/v1/today?tz=Europe/Amsterdam", "", nil)
	cold := time.Since(t0)
	if code != 200 || len(a.ids()) == 0 {
		t.Fatalf("%d", code)
	}
	t1 := time.Now()
	e.do(t, "GET", "/v1/today", "", nil)
	warm := time.Since(t1)
	t2 := time.Now()
	code, _, _ = e.do(t, "GET", "/v1/today", "", map[string]string{"If-None-Match": etag})
	notModified := time.Since(t2)
	t.Logf("2000 unread: first answer (bind + cards) %v, warm %v, 304 %v, %d stories", cold, warm, notModified, len(a.ids()))
	if code != 304 {
		t.Errorf("304: %d", code)
	}
}
