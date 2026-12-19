// @file worker.go
// @description The background Compass work, one request at a time with `X-Priority: later`: Today's lines for the
// edition the server just bound (first, a person is about to look), the voice of stories in Up next, text embeddings and the
// groups of stories that tell the same news, and the summaries of long reads (fetching the full article first when the
// feed gave a preview). It wakes after a refresh stored new stories, when asked, and every few minutes. Compass busy or
// loading (a Retry-After) ends the pass and the worker rests that long; any other failure rests only the step that met
// it, longer each time it fails again (passEvery doubled, at most maxRest), and the other steps go on. An item Compass
// fails on itself (a 5xx after its own retry) is given up after maxTries, so one story cannot stall a step.
// Used by: Service (Start, Stop, Wake).
package compass

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/feedkit"
)

// Tunables of the background work.
const (
	passEvery     = 3 * time.Minute
	summaryWindow = 3 * 24 * time.Hour // summaries and embeddings for stories this recent
	embedBatch    = 32
	relatedWindow = 48 * time.Hour
	maxSpeechMB   = 512
	maxRest       = time.Hour // the longest a failing step rests
	maxTries      = 3         // Compass failures on one item before it is given up
)

type worker struct {
	s       *Service
	wakeCh  chan struct{}
	cancel  context.CancelFunc
	done    chan struct{}
	restTil time.Time // Compass asked to wait (Retry-After)
	// Per step: how often it failed in a row, and until when it rests.
	fails map[string]int
	rest  map[string]time.Time

	mu    sync.Mutex
	tries map[string]int // per item: Compass failures so far
}

func newWorker(s *Service) *worker {
	return &worker{s: s, wakeCh: make(chan struct{}, 1), fails: map[string]int{}, rest: map[string]time.Time{}, tries: map[string]int{}}
}

func (w *worker) start() {
	ctx, cancel := context.WithCancel(context.Background())
	w.cancel = cancel
	w.done = make(chan struct{})
	go func() {
		defer close(w.done)
		t := time.NewTicker(passEvery)
		defer t.Stop()
		// A first pass shortly after start.
		first := time.NewTimer(20 * time.Second)
		defer first.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			case <-first.C:
			case <-w.wakeCh:
			}
			w.pass(ctx)
		}
	}()
}

func (w *worker) stop() {
	if w.cancel == nil {
		return
	}
	w.cancel()
	<-w.done
}

func (w *worker) wake() {
	select {
	case w.wakeCh <- struct{}{}:
	default:
	}
}

// pass does work until there is none left, Compass asks to wait, or every step with work has failed.
func (w *worker) pass(ctx context.Context) {
	defer func() {
		if r := recover(); r != nil {
			w.s.Log.Error("compass worker panicked", "panic", r)
		}
	}()
	if !w.s.Configured() || time.Now().Before(w.restTil) {
		return
	}
	can, caps := w.s.Can(ctx)
	if caps == nil {
		return
	}
	for ctx.Err() == nil {
		did, err := w.step(ctx, can, caps)
		if err != nil {
			var ce *Error
			if errors.As(err, &ce) && ce.RetryAfter > 0 {
				w.restTil = time.Now().Add(ce.RetryAfter)
			}
			w.s.Log.Debug("compass pass ended", "error", err)
			return
		}
		if !did {
			return
		}
	}
}

type stepFn func(context.Context) (bool, error)

// step does one piece of work: true when it did something (and the pass goes on). A step that fails without a
// Retry-After rests (see restStep) and the next step is tried; a Retry-After, or the pass's end, ends it.
func (w *worker) step(ctx context.Context, can map[string]bool, caps *Caps) (bool, error) {
	steps := []struct {
		name string
		run  stepFn
	}{
		{"today", w.todayStep},
		{"voice", func(ctx context.Context) (bool, error) { return w.s.speechStep(ctx, caps) }},
		{"related", w.s.embedStep},
		{"summary", w.s.summaryStep},
	}
	now := time.Now()
	for _, st := range steps {
		if !can[st.name] || now.Before(w.rest[st.name]) {
			continue
		}
		did, err := st.run(ctx)
		if err != nil {
			var ce *Error
			if ctx.Err() != nil || (errors.As(err, &ce) && ce.RetryAfter > 0) {
				return false, err
			}
			w.restStep(st.name, err)
			continue
		}
		delete(w.fails, st.name)
		if did {
			return true, nil
		}
	}
	return false, nil
}

// restStep rests a step that failed: passEvery after the first failure in a row, doubling up to maxRest.
func (w *worker) restStep(name string, err error) {
	n := w.fails[name] + 1
	w.fails[name] = n
	d := maxRest
	if n <= 6 && passEvery<<(n-1) < maxRest {
		d = passEvery << (n - 1)
	}
	w.rest[name] = time.Now().Add(d)
	w.s.Log.Debug("compass step rests", "step", name, "for", d, "error", err)
}

// permanent reports whether Compass refused the input itself (not worth asking again).
func permanent(err error) bool {
	var ce *Error
	return errors.As(err, &ce) && (ce.Status == 400 || ce.Status == 413 || ce.Status == 422)
}

// itemFailure reports whether Compass failed on this input itself: a 5xx other than busy or loading (a model_error is
// sent only after Compass's own retry). A network failure or a 503 says nothing about the item.
func itemFailure(err error) bool {
	var ce *Error
	return errors.As(err, &ce) && ce.Status >= 500 && ce.Status != 503
}

// giveUp reports whether the work on item is over after err: Compass refused the input, or failed on it maxTries
// times. The other failures leave it for a later pass. A given-up item stays known (gaveUp) until the worker restarts.
func (w *worker) giveUp(item string, err error) bool {
	if !permanent(err) && !itemFailure(err) {
		return false
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if len(w.tries) > 10000 {
		w.tries = map[string]int{} // a bound on what a long run remembers
	}
	if permanent(err) {
		w.tries[item] = maxTries
	} else {
		w.tries[item]++
	}
	return w.tries[item] >= maxTries
}

// triedBefore reports whether Compass has failed on item before and it is not given up yet.
func (w *worker) triedBefore(item string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.tries[item] > 0 && w.tries[item] < maxTries
}

// gaveUp reports whether item was given up.
func (w *worker) gaveUp(item string) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.tries[item] >= maxTries
}

// forget drops what the worker knows of item's failures (it went through).
func (w *worker) forget(item string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	delete(w.tries, item)
}

// summaryStep summarises the newest long read that has none. Stories that are short, or whose summary is already
// stored for the same text, take no Compass call and the step goes on to the next.
func (s *Service) summaryStep(ctx context.Context) (bool, error) {
	since := feedkit.ToISO(s.Now().Add(-summaryWindow))
	var rows []struct {
		ID        string `db:"id"`
		UserID    string `db:"user_id"`
		FeedID    string `db:"feed_id"`
		Title     string `db:"title"`
		Content   string `db:"content"`
		Fetched   bool   `db:"content_fetched"`
		Published string `db:"published_at"`
		Source    string `db:"source_type"`
	}
	err := s.App.DB().NewQuery(`SELECT e.id, e.user_id, e.feed_id, e.title, e.content, e.content_fetched, e.published_at, f.source_type
		FROM entries e JOIN feeds f ON f.id = e.feed_id LEFT JOIN entry_ai a ON a.entry_id = e.id
		WHERE f.kind = 'articles' AND e.status = 'unread' AND e.published_at > {:since}
		  AND (a.entry_id IS NULL OR a.summary_state = '')
		ORDER BY e.published_at DESC LIMIT 30`).Bind(dbx.Params{"since": since}).All(&rows)
	if err != nil {
		return false, err
	}
	progressed := false
	for _, r := range rows {
		if ctx.Err() != nil {
			return false, ctx.Err()
		}
		progressed = true
		if err := ensureRow(s.App, r.ID, r.UserID, r.FeedID, r.Published); err != nil {
			return false, err
		}
		text := PlainText(r.Content)
		if Words(text) < MinSummaryWords && !r.Fetched && (r.Source == "" || r.Source == "rss" || r.Source == "saved") && s.Feeds != nil {
			// The feed gave a preview: read the article (as opening it would) and summarise that.
			if full, err := s.Feeds.FullText(ctx, r.UserID, r.ID); err == nil {
				text = PlainText(full)
			}
		}
		if Words(text) < MinSummaryWords {
			if err := s.setSummary(r.ID, "", stateShort); err != nil {
				return false, err
			}
			continue
		}
		key := SummaryKey(r.Title, text)
		if _, _, ok := s.text(key); ok {
			if err := s.setSummary(r.ID, key, stateDone); err != nil {
				return false, err
			}
			continue
		}
		res, err := s.Client.Text(ctx, "summary", map[string]any{"title": r.Title, "text": FirstWords(text, SummaryInputWords)}, Later)
		if err != nil {
			if s.worker.giveUp("summary:"+r.ID, err) {
				return true, s.setSummary(r.ID, "", stateFailed)
			}
			return false, err
		}
		var out struct {
			Lang   string   `json:"lang"`
			Dek    string   `json:"dek"`
			Points []string `json:"points"`
			Topics []string `json:"topics"`
		}
		if json.Unmarshal(res.Output, &out) != nil || out.Dek == "" {
			return true, s.setSummary(r.ID, "", stateFailed)
		}
		if err := s.putText(key, "summary", out, res.Model); err != nil {
			return false, err
		}
		// Another person's copy of the story finds it by its key and takes it without a call.
		if err := s.setSummary(r.ID, key, stateDone); err != nil {
			return false, err
		}
		return true, nil
	}
	return progressed, nil
}

// embedStep embeds a batch of recent stories (title and lead) and puts each in a group with the most similar story of
// another feed published within 48 hours, when the similarity reaches the threshold.
func (s *Service) embedStep(ctx context.Context) (bool, error) {
	since := feedkit.ToISO(s.Now().Add(-summaryWindow))
	var rows []struct {
		ID        string `db:"id"`
		UserID    string `db:"user_id"`
		FeedID    string `db:"feed_id"`
		Title     string `db:"title"`
		Content   string `db:"content"`
		Published string `db:"published_at"`
	}
	err := s.App.DB().NewQuery(`SELECT e.id, e.user_id, e.feed_id, e.title, substr(e.content, 1, 4000) AS content, e.published_at
		FROM entries e JOIN feeds f ON f.id = e.feed_id LEFT JOIN entry_ai a ON a.entry_id = e.id
		WHERE f.kind = 'articles' AND e.status != 'removed' AND f.source_type != 'saved' AND e.published_at > {:since}
		  AND (a.entry_id IS NULL OR a.vec IS NULL)
		ORDER BY e.published_at DESC LIMIT {:n}`).Bind(dbx.Params{"since": since, "n": embedBatch}).All(&rows)
	if err != nil || len(rows) == 0 {
		return false, err
	}
	// After a batch failed, its stories go one at a time until the one Compass fails on is found and given up.
	for _, r := range rows {
		if s.worker.triedBefore("embed:" + r.ID) {
			rows = rows[:0]
			rows = append(rows, r)
			break
		}
	}
	texts := make([]string, len(rows))
	for i, r := range rows {
		texts[i] = PassageOf(r.Title, PlainText(r.Content))
	}
	model, vecs, err := s.Client.Embed(ctx, texts, Later)
	if err != nil {
		if len(rows) > 1 && itemFailure(err) {
			for _, r := range rows {
				s.worker.giveUp("embed:"+r.ID, err)
			}
			return false, err
		}
		if len(rows) == 1 && s.worker.giveUp("embed:"+rows[0].ID, err) {
			// No vector: an empty one under a model no pool reads, so the story is not asked for again.
			r := rows[0]
			if err := ensureRow(s.App, r.ID, r.UserID, r.FeedID, r.Published); err != nil {
				return false, err
			}
			return true, s.exec(`UPDATE entry_ai SET vec = X'', vec_model = 'failed' WHERE entry_id = {:e}`, dbx.Params{"e": r.ID})
		}
		return false, err
	}
	for i, r := range rows {
		s.worker.forget("embed:" + r.ID)
		if err := ensureRow(s.App, r.ID, r.UserID, r.FeedID, r.Published); err != nil {
			return false, err
		}
		if err := s.exec(`UPDATE entry_ai SET vec = {:v}, vec_model = {:m} WHERE entry_id = {:e}`,
			dbx.Params{"v": packVec(vecs[i]), "m": model, "e": r.ID}); err != nil {
			return false, err
		}
	}
	for _, r := range rows {
		if err := s.group(r.ID, r.UserID); err != nil {
			return false, err
		}
	}
	return true, nil
}

// PassageOf is what a story is embedded from: its title and the first 60 words of its text.
func PassageOf(title, text string) string {
	return title + ". " + FirstWords(text, 60)
}

type vecRow struct {
	ID     string `db:"entry_id"`
	FeedID string `db:"feed_id"`
	Ms     int64  `db:"published_ms"`
	Vec    []byte `db:"vec"`
	Model  string `db:"vec_model"`
	Grp    string `db:"grp"`
}

// hubK is how many nearest stories make a story's neighbourhood.
const hubK = 5

// hub is a story's mean cosine to its hubK nearest stories published within the window either side of it: how much
// it resembles everything (a general story, a hub) rather than one other story. extra adds cosines the pool lacks.
func hub(v []float32, ms int64, pool []vecRow, vecs [][]float32, skip string, win int64, extra ...float64) float64 {
	top := make([]float64, 0, hubK+1)
	add := func(c float64) {
		if len(top) < hubK {
			top = append(top, c)
			sort.Slice(top, func(i, j int) bool { return top[i] > top[j] })
			return
		}
		if c > top[hubK-1] {
			top[hubK-1] = c
			sort.Slice(top, func(i, j int) bool { return top[i] > top[j] })
		}
	}
	for _, c := range extra {
		add(c)
	}
	for i, p := range pool {
		if p.ID == skip || p.Ms < ms-win || p.Ms > ms+win {
			continue
		}
		add(dot(v, vecs[i]))
	}
	if len(top) == 0 {
		return 0
	}
	var sum float64
	for _, c := range top {
		sum += c
	}
	return sum / float64(len(top))
}

// group joins a story to the group of the story from another feed (within 48 hours either side) that stands out most
// from both their neighbourhoods (DefaultRelatedThreshold), when it stands out enough.
func (s *Service) group(entryID, userID string) error {
	var me vecRow
	if err := s.App.DB().NewQuery(`SELECT entry_id, feed_id, published_ms, vec, vec_model, grp FROM entry_ai WHERE entry_id = {:e}`).
		Bind(dbx.Params{"e": entryID}).One(&me); err != nil || me.Vec == nil || me.Grp != "" {
		return nil
	}
	// Every story of the person within twice the window: a candidate's own neighbourhood reaches that far.
	var pool []vecRow
	win := relatedWindow.Milliseconds()
	err := s.App.DB().NewQuery(`SELECT entry_id, feed_id, published_ms, vec, vec_model, grp FROM entry_ai
		WHERE user_id = {:u} AND entry_id != {:e} AND vec IS NOT NULL AND vec_model = {:m}
		  AND published_ms BETWEEN {:lo} AND {:hi}`).
		Bind(dbx.Params{"u": userID, "e": entryID, "m": me.Model, "lo": me.Ms - 2*win, "hi": me.Ms + 2*win}).All(&pool)
	if err != nil {
		return err
	}
	sort.Slice(pool, func(i, j int) bool { return pool[i].ID < pool[j].ID })
	mine := unpackVec(me.Vec)
	vecs := make([][]float32, len(pool))
	for i, p := range pool {
		vecs[i] = unpackVec(p.Vec)
	}
	threshold := s.RelatedThreshold()
	hubMe := hub(mine, me.Ms, pool, vecs, "", win)
	best, bestScore := -1, threshold
	for i, n := range pool {
		if n.FeedID == me.FeedID || n.Ms < me.Ms-win || n.Ms > me.Ms+win {
			continue
		}
		c := dot(mine, vecs[i])
		if c < relatedFloor {
			continue
		}
		if score := 2*c - hubMe - hub(vecs[i], n.Ms, pool, vecs, n.ID, win, c); score >= bestScore {
			best, bestScore = i, score
		}
	}
	if best < 0 {
		return nil
	}
	near := pool
	other := near[best]
	grp := other.Grp
	if grp == "" {
		grp = other.ID
		if err := s.exec(`UPDATE entry_ai SET grp = {:g} WHERE entry_id = {:e}`, dbx.Params{"g": grp, "e": other.ID}); err != nil {
			return err
		}
	}
	// A group holds one story per feed: a second story of a feed already in it stays apart.
	var taken int
	_ = s.App.DB().NewQuery(`SELECT COUNT(*) FROM entry_ai WHERE user_id = {:u} AND grp = {:g} AND feed_id = {:f}`).
		Bind(dbx.Params{"u": userID, "g": grp, "f": me.FeedID}).Row(&taken)
	if taken > 0 {
		return nil
	}
	return s.exec(`UPDATE entry_ai SET grp = {:g} WHERE entry_id = {:e}`, dbx.Params{"g": grp, "e": entryID})
}

// speechStep speaks one passage of a story in someone's Up next that is not in the cache yet.
func (s *Service) speechStep(ctx context.Context, caps *Caps) (bool, error) {
	var rows []struct {
		EntryID string `db:"entry_id"`
		UserID  string `db:"user_id"`
	}
	if err := s.App.DB().NewQuery(`SELECT q.entry_id, q.user_id FROM queue_items q JOIN entries e ON e.id = q.entry_id
		WHERE q.queue = 'up_next' AND q.kind = 'story' AND q.entry_id != '' ORDER BY q.position LIMIT 20`).All(&rows); err != nil {
		return false, err
	}
	for _, r := range rows {
		voice := s.VoiceFor(r.UserID, caps)
		if voice == "" {
			return false, nil
		}
		passages, lang, err := s.passages(ctx, r.UserID, r.EntryID, false)
		if err != nil || (lang != "" && lang != "en") {
			continue
		}
		for _, p := range passages {
			if _, err := os.Stat(s.speechFile(voice, p)); err == nil {
				continue
			}
			item := "voice:" + s.speechFile(voice, p)
			if s.worker.gaveUp(item) {
				break
			}
			if err := s.speakToCache(ctx, voice, p, Later, nil); err != nil {
				if s.worker.giveUp(item, err) {
					break // not English after all, too long, or Compass keeps failing on it: leave this story
				}
				return false, err
			}
			return true, nil
		}
	}
	s.trimSpeech()
	return false, nil
}

// trimSpeech keeps the spoken passages under maxSpeechMB, oldest first out.
func (s *Service) trimSpeech() {
	entries, err := os.ReadDir(s.speechDir())
	if err != nil {
		return
	}
	type f struct {
		path string
		size int64
		mod  time.Time
	}
	var files []f
	var total int64
	for _, e := range entries {
		info, err := e.Info()
		if err != nil || e.IsDir() {
			continue
		}
		files = append(files, f{filepath.Join(s.speechDir(), e.Name()), info.Size(), info.ModTime()})
		total += info.Size()
	}
	if total <= maxSpeechMB<<20 {
		return
	}
	sort.Slice(files, func(i, j int) bool { return files[i].mod.Before(files[j].mod) })
	for _, x := range files {
		if total <= maxSpeechMB<<20*9/10 {
			return
		}
		if os.Remove(x.path) == nil {
			total -= x.size
		}
	}
}

// Cleanup drops the rows of entries that are gone (an account removed through the cascades) and machine text no
// story or edition uses any more: summaries nobody points at, Today's lines, digests and translations after 14 days.
func (s *Service) Cleanup() error {
	if err := s.exec(`DELETE FROM entry_ai WHERE entry_id NOT IN (SELECT id FROM entries)`, nil); err != nil {
		return err
	}
	if err := s.exec(`DELETE FROM ai_texts WHERE task = 'summary' AND key NOT IN (SELECT summary_key FROM entry_ai WHERE summary_key != '')`, nil); err != nil {
		return err
	}
	cutoff := s.Now().Add(-14 * 24 * time.Hour).UnixMilli()
	return s.exec(`DELETE FROM ai_texts WHERE task != 'summary' AND created_at < {:c}`, dbx.Params{"c": cutoff})
}
