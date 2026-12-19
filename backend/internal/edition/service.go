// @file service.go
// @description Today's edition, bound by the server: one edition per person per period, the
// same on every device. An edition is bound at 06:00 in the person's time zone (their device reports it) by the
// schedule, or at once on the first request after that when the schedule has not got to it; the optional evening
// edition at 17:00 and The Weekend on Saturdays. Binding is one indexed pass over the person's unread stories (500 at
// most, newest first) plus their folders and finish stats; the rules are select.go's. Compass is woken right after, so
// the cover lines are written before the person opens Today. The answer the app gets (`Answer`) carries the edition's
// sections, the cards of its stories as they are now (stories hidden from Today since are left out), the lines, the
// count of new stories and when the next edition comes; it is kept per person, and its hash is the ETag a device
// re-checks with.
// Used by: routes.go, compass.go, internal/server (wiring).
package edition

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log/slog"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/httperr"
)

const (
	// fetchCap is the most unread stories a bind chooses from.
	fetchCap = 500
	// eveningMin: an evening edition needs this many stories since the morning's; with fewer the morning stays.
	eveningMin = 3
	// tickEvery is how often the schedule looks for editions that came due.
	tickEvery = 5 * time.Minute
	// answerTTL is how long a built answer is reused while its edition is unchanged (pictures found later, folders
	// hidden since, show within this).
	answerTTL = 2 * time.Minute
	// maxTZ is the longest time zone name accepted.
	maxTZ = 64
)

// Service binds and serves Today's editions.
type Service struct {
	App     core.App
	Log     *slog.Logger
	Now     func() time.Time
	OnBound func()

	db      store
	locks   sync.Map // user id → *sync.Mutex
	mu      sync.Mutex
	answers map[string]*built
	stop    chan struct{}
	done    chan struct{}
}

type built struct {
	boundAt int64
	version int
	prefs   string // prefsKey of the settings it was built with
	at      time.Time
	body    *Answer
}

// prefsKey sums up the settings an answer is built from (time zone, options, weights, held stories), so an answer
// built while they changed is not reused after.
func prefsKey(p Prefs) string {
	b, _ := json.Marshal(p)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:8])
}

// New makes the service; Start runs the schedule.
func New(app core.App, log *slog.Logger) *Service {
	s := &Service{App: app, Log: log, Now: time.Now, db: store{app}, answers: map[string]*built{}}
	app.OnRecordAfterDeleteSuccess("users").BindFunc(func(e *core.RecordEvent) error {
		if err := s.db.forget(e.Record.Id); err != nil {
			s.Log.Warn("edition cleanup failed", "error", err)
		}
		s.drop(e.Record.Id)
		return e.Next()
	})
	return s
}

func (s *Service) lock(userID string) func() {
	m, _ := s.locks.LoadOrStore(userID, &sync.Mutex{})
	mu := m.(*sync.Mutex)
	mu.Lock()
	return mu.Unlock
}

func (s *Service) drop(userID string) {
	s.mu.Lock()
	delete(s.answers, userID)
	s.mu.Unlock()
}

// zone is the person's time zone; the server's own until a device reported one.
func zone(name string) *time.Location {
	if name != "" {
		if loc, err := time.LoadLocation(name); err == nil {
			return loc
		}
	}
	return time.Local
}

// validTZ reports whether a device's time zone name can be used.
func validTZ(name string) bool {
	if name == "" || len(name) > maxTZ || name == "Local" {
		return false
	}
	_, err := time.LoadLocation(name)
	return err == nil
}

// Current is the person's current edition, bound first when one is due. A time zone the device reports is kept.
func (s *Service) Current(userID, tz string) (*Edition, Prefs, error) {
	defer s.lock(userID)()
	p, err := s.db.prefs(userID)
	if err != nil {
		return nil, p, err
	}
	if tz != p.TZ && validTZ(tz) {
		p.TZ = tz
		if err := s.db.savePrefs(userID, p); err != nil {
			return nil, p, err
		}
	}
	cur, err := s.db.current(userID)
	if err != nil {
		return nil, p, err
	}
	now := s.Now()
	per := CurrentPeriod(now.In(zone(p.TZ)), p.options())
	if cur != nil && cur.Period >= per.Key {
		return cur, p, nil
	}
	ed, err := s.bind(userID, now, &p, cur, per, false)
	return ed, p, err
}

// ErrNothing: a manual edition with nothing unread to bind; the current edition stays.
var ErrNothing = httperr.Conflict("Nothing new to bind")

var errNotInEdition = httperr.NotFound("Story not in this edition")

// BindNow binds a fresh edition of the unread stories on top of the current one ("New edition now").
func (s *Service) BindNow(userID string) (*Edition, error) {
	defer s.lock(userID)()
	p, err := s.db.prefs(userID)
	if err != nil {
		return nil, err
	}
	cur, err := s.db.current(userID)
	if err != nil {
		return nil, err
	}
	now := s.Now()
	return s.bind(userID, now, &p, cur, CurrentPeriod(now.In(zone(p.TZ)), p.options()), true)
}

// bind chooses and stores an edition. The caller holds the person's lock.
func (s *Service) bind(userID string, now time.Time, p *Prefs, prev *Edition, per Period, manual bool) (*Edition, error) {
	nowMs := now.UnixMilli()
	// An evening edition needs the morning's of the same day to come after; without one the evening binds a full edition.
	evening := !manual && per.Kind == KindEvening && prev != nil && prev.Date == per.Date
	kind := per.Kind
	if manual || (kind == KindEvening && !evening) {
		kind = KindMorning
	}
	// The id of an issue is its bind time: never the same as the edition it goes on top of.
	boundAt := nowMs
	if prev != nil && boundAt <= prev.BoundAt {
		boundAt = prev.BoundAt + 1
	}
	// What a bind holds is what was stored before it, whenever it was published: a story published at 05:40 but fetched
	// at 06:30 is not in the 06:00 edition, so it is "new" until Add them or the evening takes it.
	var since int64
	w := window{to: boundAt}
	if evening {
		since = prev.BoundAt
		w.from = since
	}
	if kind == KindWeekend {
		w.published = nowMs - weekMs
	}
	stories, err := s.candidates(userID, w)
	if err != nil {
		return nil, err
	}
	var starred []*Story
	if kind == KindWeekend {
		if starred, err = s.starred(userID); err != nil {
			return nil, err
		}
	}
	folders, err := s.folders(userID)
	if err != nil {
		return nil, err
	}
	stats, err := s.stats(userID)
	if err != nil {
		return nil, err
	}
	// Stories held for tomorrow lead the next bound edition (not a manual one, nor the evening's).
	useHeld := !manual && kind != KindEvening
	var held []string
	if useHeld {
		for _, h := range p.Held {
			held = append(held, h.ID)
		}
	}
	sections, usedHeld := Select(SelectInput{Stories: stories, Starred: starred, Folders: folders, NowMs: nowMs, Kind: kind,
		Since: since, Held: held, Weights: p.Weights, Stats: stats})
	count := len(storyIDs(sections))
	if evening && count < eveningMin {
		// Too little since the morning: the morning edition stays, and the evening counts as handled.
		prev.Period = per.Key
		return prev, s.db.update(prev)
	}
	if manual && count == 0 {
		return nil, ErrNothing
	}
	if useHeld && len(p.Held) > 0 {
		p.Held = nil
		if err := s.db.savePrefs(userID, *p); err != nil {
			return nil, err
		}
	}
	ed := &Edition{UserID: userID, BoundAt: boundAt, Period: per.Key, Date: per.Date, Kind: kind, Manual: manual,
		Since: since, Seed: seedOf(per.Date), Sections: sections, Held: usedHeld, Version: 1}
	if err := s.db.insert(ed); err != nil {
		return nil, err
	}
	s.drop(userID)
	if s.OnBound != nil {
		s.OnBound()
	}
	return ed, nil
}

// storyCols are the columns a Story is read from. The text is read only when the feed gave no picture: it is where the
// picture is looked for; the cards read it again for their excerpt.
const storyCols = `e.id, e.feed_id, f.title AS feed_title, f.category_id AS folder_id, c.title AS folder_title, e.title, e.url,
	CASE WHEN e.image_url = '' THEN e.content ELSE '' END AS content, e.image_url, e.published_at, e.created_at, e.reading_time,
	e.status, COALESCE(e.tags, '') AS tags`

// visible joins a story to its feed and folder and keeps what Today shows: story feeds, not hidden from Today.
const visible = `FROM entries e JOIN feeds f ON f.id = e.feed_id JOIN categories c ON c.id = f.category_id
	WHERE e.user_id = {:u} AND f.kind = 'articles' AND f.hide_globally = 0 AND c.hide_globally = 0`

type storyRow struct {
	ID          string `db:"id"`
	FeedID      string `db:"feed_id"`
	FeedTitle   string `db:"feed_title"`
	FolderID    string `db:"folder_id"`
	FolderTitle string `db:"folder_title"`
	Title       string `db:"title"`
	URL         string `db:"url"`
	Content     string `db:"content"`
	ImageURL    string `db:"image_url"`
	Published   string `db:"published_at"`
	Stored      string `db:"created_at"`
	Minutes     int    `db:"reading_time"`
	Status      string `db:"status"`
	Tags        string `db:"tags"`
}

func storiesOf(rows []storyRow) []*Story {
	out := make([]*Story, len(rows))
	for i, r := range rows {
		st := &Story{ID: r.ID, FeedID: r.FeedID, FeedTitle: r.FeedTitle, FolderID: r.FolderID, FolderTitle: r.FolderTitle,
			Title: r.Title, URL: r.URL, Content: r.Content, ImageURL: r.ImageURL, Published: r.Published, Minutes: r.Minutes, Status: r.Status}
		if t, ok := feedkit.ParseDate(r.Published); ok {
			st.PublishedMs = t.UnixMilli()
		}
		if t, ok := feedkit.ParseDate(r.Stored); ok {
			st.StoredMs = t.UnixMilli()
		}
		if r.Tags != "" && r.Tags != "[]" && r.Tags != "null" {
			_ = json.Unmarshal([]byte(r.Tags), &st.Tags)
		}
		out[i] = st
	}
	return out
}

// window narrows the candidates: published after published (epoch ms; 0 for any), stored from from's second up to
// before to's second (epoch ms; 0 for open). created_at has whole seconds, so a bind or Add them at t takes what was
// stored before t's second and leaves what was stored in it or later for the next: every story lands on one side.
type window struct {
	published, from, to int64
}

func storedMark(ms int64) string { return feedkit.SQLTime(time.UnixMilli(ms)) }

// candidates are the person's unread stories Today may show within w, newest first, 500 at most: one pass over
// idx_entries_user_status.
func (s *Service) candidates(userID string, w window) ([]*Story, error) {
	q := `SELECT ` + storyCols + ` ` + visible + ` AND e.status = 'unread'`
	params := dbx.Params{"u": userID, "n": fetchCap}
	if w.published > 0 {
		q += ` AND e.published_at > {:pub}`
		params["pub"] = feedkit.ToISO(time.UnixMilli(w.published))
	}
	if w.from > 0 {
		q += ` AND e.created_at >= {:from}`
		params["from"] = storedMark(w.from)
	}
	if w.to > 0 {
		q += ` AND e.created_at < {:to}`
		params["to"] = storedMark(w.to)
	}
	var rows []storyRow
	if err := s.App.DB().NewQuery(q + ` ORDER BY e.published_at DESC LIMIT {:n}`).Bind(params).All(&rows); err != nil {
		return nil, err
	}
	return storiesOf(rows), nil
}

// starred is the person's Read later (The Weekend), newest first, 100 at most.
func (s *Service) starred(userID string) ([]*Story, error) {
	var rows []storyRow
	err := s.App.DB().NewQuery(`SELECT ` + storyCols + ` ` + visible + ` AND e.starred = 1 AND e.status != 'removed'
		ORDER BY e.published_at DESC LIMIT 100`).Bind(dbx.Params{"u": userID}).All(&rows)
	if err != nil {
		return nil, err
	}
	return storiesOf(rows), nil
}

// folders are the person's folders Today shows, in pane order.
func (s *Service) folders(userID string) ([]Folder, error) {
	var rows []struct {
		ID    string `db:"id"`
		Title string `db:"title"`
	}
	err := s.App.DB().NewQuery(`SELECT id, title FROM categories WHERE user_id = {:u} AND hide_globally = 0
		ORDER BY position ASC, title COLLATE NOCASE ASC`).Bind(dbx.Params{"u": userID}).All(&rows)
	if err != nil {
		return nil, err
	}
	out := make([]Folder, len(rows))
	for i, r := range rows {
		out[i] = Folder{ID: r.ID, Title: r.Title}
	}
	return out, nil
}

// stats are the stories started and finished per feed, from the reading progress every device reports.
func (s *Service) stats(userID string) (map[string]FeedStat, error) {
	var rows []struct {
		FeedID string `db:"feed_id"`
		FeedStat
	}
	err := s.App.DB().NewQuery(`SELECT e.feed_id, SUM(p.fraction >= {:s}) AS started, SUM(p.fraction >= {:f}) AS finished
		FROM entry_progress p JOIN entries e ON e.id = p.entry_id
		WHERE p.user_id = {:u} AND p.fraction >= {:s} GROUP BY e.feed_id`).
		Bind(dbx.Params{"u": userID, "s": startedAt, "f": finishedAt}).All(&rows)
	if err != nil {
		return nil, err
	}
	out := make(map[string]FeedStat, len(rows))
	for _, r := range rows {
		out[r.FeedID] = r.FeedStat
	}
	return out, nil
}

// cards are the cards of the given stories as they are now; stories gone or hidden from Today since are not there.
func (s *Service) cards(userID string, ids []string) (map[string]Card, error) {
	out := make(map[string]Card, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	params := dbx.Params{"u": userID}
	names := make([]string, len(ids))
	for i, id := range ids {
		k := "i" + strconv.Itoa(i)
		params[k] = id
		names[i] = "{:" + k + "}"
	}
	cols := strings.Replace(storyCols, `CASE WHEN e.image_url = '' THEN e.content ELSE '' END AS content`, `e.content`, 1)
	var rows []storyRow
	if err := s.App.DB().NewQuery(`SELECT ` + cols + ` ` + visible + ` AND e.id IN (` + strings.Join(names, ",") + `)`).Bind(params).All(&rows); err != nil {
		return nil, err
	}
	for _, st := range storiesOf(rows) {
		out[st.ID] = cardOf(st)
	}
	return out, nil
}

// newCount is how many unread stories Add them would take: stored since the bind (or the last Add them).
func (s *Service) newCount(userID string, after int64) (int, error) {
	var n int
	err := s.App.DB().NewQuery(`SELECT COUNT(*) ` + visible + ` AND e.status = 'unread' AND e.created_at >= {:from}`).
		Bind(dbx.Params{"u": userID, "from": storedMark(after)}).Row(&n)
	return n, err
}

// AddNew appends the unread stories stored since the bind (or the last Add them) as "Since this morning".
func (s *Service) AddNew(userID string) (*Edition, error) {
	defer s.lock(userID)()
	cur, err := s.db.current(userID)
	if err != nil || cur == nil {
		return cur, err
	}
	since := cur.BoundAt
	if cur.AddedAt > 0 {
		since = cur.AddedAt
	}
	now := s.Now().UnixMilli()
	if now <= since {
		now = since + 1
	}
	fresh, err := s.candidates(userID, window{from: since, to: now})
	if err != nil {
		return nil, err
	}
	next, added := AppendNew(cur.Sections, fresh)
	cur.AddedAt = now
	if added {
		cur.Sections = next
	}
	if err := s.db.update(cur); err != nil {
		return nil, err
	}
	s.drop(userID)
	return cur, nil
}

// edit changes the current edition under the person's lock and stores it when fn reports a change.
func (s *Service) edit(userID string, fn func(ed *Edition, p *Prefs) (bool, bool, error)) (*Edition, error) {
	defer s.lock(userID)()
	cur, err := s.db.current(userID)
	if err != nil {
		return nil, err
	}
	if cur == nil {
		return nil, errNotInEdition
	}
	p, err := s.db.prefs(userID)
	if err != nil {
		return nil, err
	}
	changed, prefsChanged, err := fn(cur, &p)
	if err != nil {
		return nil, err
	}
	if prefsChanged {
		if err := s.db.savePrefs(userID, p); err != nil {
			return nil, err
		}
	}
	if changed {
		if err := s.db.update(cur); err != nil {
			return nil, err
		}
	}
	s.drop(userID)
	return cur, nil
}

// LeadWith puts a story first in Top stories: the cover's lead.
func (s *Service) LeadWith(userID, id string) (*Edition, error) {
	return s.edit(userID, func(ed *Edition, _ *Prefs) (bool, bool, error) {
		next, ok := leadWith(ed.Sections, id)
		if !ok {
			return false, false, errNotInEdition
		}
		ed.Sections, ed.Lead = next, id
		return true, false, nil
	})
}

// Hold takes a story out of the edition; it leads Top stories in the next.
func (s *Service) Hold(userID, id string) (*Edition, error) {
	return s.edit(userID, func(ed *Edition, p *Prefs) (bool, bool, error) {
		next, h, ok := holdOut(ed.Sections, id, ed.Lead, s.Now().UnixMilli())
		if !ok {
			return false, false, errNotInEdition
		}
		if err := s.App.DB().NewQuery(`SELECT feed_id FROM entries WHERE id = {:id} AND user_id = {:u}`).
			Bind(dbx.Params{"id": id, "u": userID}).Row(&h.FeedID); err != nil {
			return false, false, errNotInEdition
		}
		ed.Sections = next
		if h.WasLead {
			ed.Lead = ""
		}
		p.Held = addHeld(p.Held, h)
		return true, true, nil
	})
}

// Unhold puts a held story back where it was (Undo).
func (s *Service) Unhold(userID, id string) (*Edition, error) {
	return s.edit(userID, func(ed *Edition, p *Prefs) (bool, bool, error) {
		at := slices.IndexFunc(p.Held, func(h Held) bool { return h.ID == id })
		if at < 0 {
			return false, false, nil
		}
		h := p.Held[at]
		p.Held = slices.Delete(p.Held, at, at+1)
		ed.Sections = putBack(ed.Sections, h)
		if h.WasLead {
			ed.Lead = id
		}
		return true, true, nil
	})
}

// SetWeight sets a feed's "Fewer like this" weight (0 removes it) and returns the weight it had.
func (s *Service) SetWeight(userID, feedID string, weight int, bump bool) (int, error) {
	before := 0
	_, err := s.prefsEdit(userID, func(p *Prefs) {
		before = p.Weights[feedID]
		if bump {
			weight = before + 1
		}
		if weight <= 0 {
			delete(p.Weights, feedID)
		} else {
			p.Weights[feedID] = min(WeightMax, weight)
		}
	})
	return before, err
}

// ResetWeights forgets every feed's weight.
func (s *Service) ResetWeights(userID string) error {
	_, err := s.prefsEdit(userID, func(p *Prefs) { p.Weights = map[string]int{} })
	return err
}

// SetOptions switches the evening and weekend editions; the period may change with them.
func (s *Service) SetOptions(userID string, o Options) error {
	_, err := s.prefsEdit(userID, func(p *Prefs) { p.Evening, p.Weekend = o.Evening, o.Weekend })
	return err
}

func (s *Service) prefsEdit(userID string, fn func(p *Prefs)) (Prefs, error) {
	defer s.lock(userID)()
	p, err := s.db.prefs(userID)
	if err != nil {
		return p, err
	}
	fn(&p)
	s.drop(userID)
	return p, s.db.savePrefs(userID, p)
}

// ---- the answer -------------------------------------------------------------

// EditionOut is an edition as the app reads it (lib/edition/types.ts EditionBinding, without the device's own fields).
type EditionOut struct {
	ID       string          `json:"id"`
	BoundAt  int64           `json:"boundAt"`
	Date     string          `json:"date"`
	Period   string          `json:"period"`
	Kind     string          `json:"kind"`
	Manual   bool            `json:"manual"`
	Since    int64           `json:"since,omitempty"`
	AddedAt  int64           `json:"addedAt,omitempty"`
	Seed     uint32          `json:"seed"`
	Held     []string        `json:"held"`
	Lead     string          `json:"lead,omitempty"`
	Sections []Section       `json:"sections"`
	Cards    map[string]Card `json:"cards"`
	AI       *AI             `json:"ai"`
}

// HeldOut is a story held for tomorrow, for the end page's boats.
type HeldOut struct {
	ID     string `json:"id"`
	FeedID string `json:"feedId"`
}

// Answer is GET /v1/today.
type Answer struct {
	Edition       *EditionOut `json:"edition"`
	NewCount      int         `json:"newCount"`
	NextBindAt    int64       `json:"nextBindAt"`
	Evening       bool        `json:"evening"`
	Weekend       bool        `json:"weekend"`
	FinishedFeeds []string    `json:"finishedFeeds"`
	WeightedFeeds int         `json:"weightedFeeds"`
	Held          []HeldOut   `json:"heldForTomorrow"`
	etag          string
}

func issueID(boundAt int64) string { return strconv.FormatInt(boundAt, 10) }

// out is an edition with the cards of its stories; stories without a card (gone, or hidden from Today since) leave
// its sections, and sections left empty go.
func (s *Service) out(ed *Edition) (*EditionOut, error) {
	cards, err := s.cards(ed.UserID, storyIDs(ed.Sections))
	if err != nil {
		return nil, err
	}
	sections := make([]Section, 0, len(ed.Sections))
	for _, sec := range ed.Sections {
		ids := slices.DeleteFunc(slices.Clone(sec.StoryIDs), func(id string) bool { _, ok := cards[id]; return !ok })
		if len(ids) > 0 {
			sec.StoryIDs = ids
			sections = append(sections, sec)
		}
	}
	return &EditionOut{ID: issueID(ed.BoundAt), BoundAt: ed.BoundAt, Date: ed.Date, Period: ed.Period, Kind: ed.Kind, Manual: ed.Manual,
		Since: ed.Since, AddedAt: ed.AddedAt, Seed: ed.Seed, Held: orEmptyStrings(ed.Held), Lead: ed.Lead, Sections: sections,
		Cards: cards, AI: ed.ai()}, nil
}

// Today is the answer for the person's current edition (bound first when due). It is reused while the edition is
// unchanged, for answerTTL; the count of new stories is asked every time.
func (s *Service) Today(userID, tz string) (*Answer, error) {
	ed, p, err := s.Current(userID, tz)
	if err != nil {
		return nil, err
	}
	since := ed.BoundAt
	if ed.AddedAt > 0 {
		since = ed.AddedAt
	}
	n, err := s.newCount(userID, since)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	b := s.answers[userID]
	s.mu.Unlock()
	key := prefsKey(p)
	if b == nil || b.boundAt != ed.BoundAt || b.version != ed.Version || b.prefs != key || s.Now().Sub(b.at) > answerTTL {
		a, err := s.answer(ed, p)
		if err != nil {
			return nil, err
		}
		b = &built{boundAt: ed.BoundAt, version: ed.Version, prefs: key, at: s.Now(), body: a}
		s.mu.Lock()
		s.answers[userID] = b
		s.mu.Unlock()
	}
	a := *b.body
	a.NewCount = n
	a.etag = etagOf(&a)
	return &a, nil
}

func (s *Service) answer(ed *Edition, p Prefs) (*Answer, error) {
	eo, err := s.out(ed)
	if err != nil {
		return nil, err
	}
	stats, err := s.stats(ed.UserID)
	if err != nil {
		return nil, err
	}
	a := &Answer{Edition: eo, Evening: p.Evening, Weekend: p.Weekend, WeightedFeeds: len(p.Weights), FinishedFeeds: []string{}, Held: []HeldOut{}}
	for id, st := range stats {
		if st.finished() {
			a.FinishedFeeds = append(a.FinishedFeeds, id)
		}
	}
	slices.Sort(a.FinishedFeeds)
	for _, h := range p.Held {
		a.Held = append(a.Held, HeldOut{ID: h.ID, FeedID: h.FeedID})
	}
	a.NextBindAt = NextBindAt(s.Now().In(zone(p.TZ)), p.options()).UnixMilli()
	return a, nil
}

// Issue is an earlier edition of the person's, nil when there is none by that id.
func (s *Service) Issue(userID string, boundAt int64) (*EditionOut, error) {
	ed, err := s.db.issue(userID, boundAt)
	if err != nil || ed == nil {
		return nil, err
	}
	return s.out(ed)
}

// Issues lists the person's earlier editions, newest first.
func (s *Service) Issues(userID string) ([]IssueInfo, error) { return s.db.issues(userID) }

func etagOf(a *Answer) string {
	b, _ := json.Marshal(a)
	sum := sha256.Sum256(b)
	return `"` + hex.EncodeToString(sum[:12]) + `"`
}

// ---- the schedule -----------------------------------------------------------

// Start runs the schedule: every few minutes it binds the editions that came due for everyone whose device reported a
// time zone, so an edition is ready (and its lines written) before the person opens Today.
func (s *Service) Start() {
	if s.stop != nil {
		return
	}
	s.stop, s.done = make(chan struct{}), make(chan struct{})
	go func() {
		defer close(s.done)
		t := time.NewTicker(tickEvery)
		defer t.Stop()
		for {
			select {
			case <-s.stop:
				return
			case <-t.C:
				s.Tick()
			}
		}
	}()
}

// Stop ends the schedule.
func (s *Service) Stop() {
	if s.stop == nil {
		return
	}
	close(s.stop)
	<-s.done
	s.stop = nil
}

// Tick binds every edition that is due now. One query finds them; each bind is the person's own pass.
func (s *Service) Tick() {
	defer func() {
		if r := recover(); r != nil {
			s.Log.Error("edition schedule panicked", "panic", r)
		}
	}()
	var rows []struct {
		UserID  string `db:"user_id"`
		TZ      string `db:"tz"`
		Evening bool   `db:"evening"`
		Weekend bool   `db:"weekend"`
		Period  string `db:"period"`
	}
	err := s.App.DB().NewQuery(`SELECT p.user_id, p.tz, p.evening, p.weekend,
		COALESCE((SELECT period FROM editions e WHERE e.user_id = p.user_id ORDER BY bound_at DESC LIMIT 1), '') AS period
		FROM edition_prefs p WHERE p.tz != ''`).All(&rows)
	if err != nil {
		s.Log.Warn("edition schedule failed", "error", err)
		return
	}
	now := s.Now()
	for _, r := range rows {
		per := CurrentPeriod(now.In(zone(r.TZ)), Options{Evening: r.Evening, Weekend: r.Weekend})
		if r.Period >= per.Key {
			continue
		}
		if _, _, err := s.Current(r.UserID, ""); err != nil {
			s.Log.Warn("edition bind failed", "user", r.UserID, "error", err)
		}
	}
}
