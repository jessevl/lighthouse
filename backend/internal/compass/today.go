// @file today.go
// @description Today's machine text and "While you were away". The server binds the edition (internal/edition)
// and wakes the worker, which writes the newest edition's editor's note before the person opens Today, and stores it
// with the edition (the app reads it in its next Today answer and keeps it offline). The server ranks what the model
// sees (Top stories first, then the leads of the other sections) and the model only phrases: every sentence of the
// note cites story numbers, and the numbers become story ids here, never links written by the model.
// The digest is on demand (`now`, streamed) across the stories that arrived while the person was away.
// Used by: worker.go, routes.go (digest).
package compass

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/feedkit"
)

// Section is one of an edition's sections.
type Section struct {
	ID       string
	Kind     string
	Title    string
	StoryIDs []string
}

// Line is one line (or one sentence) of machine text and the stories it cites. Para is the paragraph of the editor's
// note it belongs to, from 0.
type Line struct {
	Text string   `json:"text"`
	IDs  []string `json:"ids"`
	Para int      `json:"para,omitempty"`
}

// TodayText is what is stored for an edition: the editor's note, its sentences in reading order.
type TodayText struct {
	Note  []Line `json:"note"`
	Done  bool   `json:"done"`
	Model string `json:"model"`
}

// Edition is a bound edition that still wants lines.
type Edition struct {
	UserID   string
	BoundAt  int64
	Date     string
	Sections []Section
	Text     TodayText
}

// Editions is where the bound editions are kept (internal/edition).
type Editions interface {
	// PendingLines is the newest edition whose lines are not all written, nil when there is none.
	PendingLines() (*Edition, error)
	// SaveLines stores an edition's lines (done when nothing more will be written).
	SaveLines(userID string, boundAt int64, t TodayText) error
}

// maxCoverStories is how many stories the note is chosen from; it mentions about five.
const maxCoverStories = 16

// coverStories ranks the stories the cover may cite: Top stories in their order (at most ten), then the first two of
// each other section, without repeats.
func coverStories(sections []Section) []string {
	var out []string
	seen := map[string]bool{}
	add := func(id string) {
		if !seen[id] && len(out) < maxCoverStories {
			seen[id] = true
			out = append(out, id)
		}
	}
	for _, s := range sections {
		if s.Kind == "top" {
			for _, id := range s.StoryIDs[:min(len(s.StoryIDs), 10)] {
				add(id)
			}
		}
	}
	for _, s := range sections {
		if s.Kind == "top" || s.Kind == "new" || s.Kind == "later" {
			continue
		}
		for _, id := range s.StoryIDs[:min(len(s.StoryIDs), 2)] {
			add(id)
		}
	}
	return out
}

// todayStep writes the editor's note of the newest edition still without one. A person who hides Today's AI text
// gets none: their edition is marked done without a Compass call.
func (w *worker) todayStep(ctx context.Context) (bool, error) {
	s := w.s
	if s.Editions == nil {
		return false, nil
	}
	ed, err := s.Editions.PendingLines()
	if err != nil || ed == nil {
		return false, err
	}
	cur := ed.Text
	cur.Done = true
	if slices.Contains(s.Hidden(ed.UserID), "today") {
		return true, s.Editions.SaveLines(ed.UserID, ed.BoundAt, cur)
	}
	note, m, err := s.composeCover(ctx, ed.UserID, ed.Date, ed.Sections, Later)
	if err != nil && !w.giveUp(fmt.Sprintf("today:%s:%d:cover", ed.UserID, ed.BoundAt), err) {
		return false, err
	}
	cur.Note = note
	if m != "" {
		cur.Model = m
	}
	return true, s.Editions.SaveLines(ed.UserID, ed.BoundAt, cur)
}

// citedLines turns the digest's lines (story numbers from 1) into lines with story ids; a number that is not one of the
// stories is dropped, and so is a line left without a story.
func citedLines(raw json.RawMessage, ids []string) []Line {
	var out struct {
		Lines []struct {
			Text    string `json:"text"`
			Stories []int  `json:"stories"`
		} `json:"lines"`
	}
	if json.Unmarshal(raw, &out) != nil {
		return nil
	}
	lines := []Line{}
	for _, l := range out.Lines {
		text := strings.TrimSpace(l.Text)
		if text == "" {
			continue
		}
		cited := citedIDs(l.Stories, ids)
		if len(cited) == 0 {
			continue
		}
		lines = append(lines, Line{Text: text, IDs: cited})
	}
	return lines
}

// noteLines turns the editor's note (paragraphs of sentences citing story numbers from 1) into sentences with story
// ids and their paragraph; a number that is not one of the stories is dropped, and so is a sentence left without one.
func noteLines(raw json.RawMessage, ids []string) []Line {
	var out struct {
		Paragraphs [][]struct {
			Text    string `json:"text"`
			Stories []int  `json:"stories"`
		} `json:"paragraphs"`
	}
	if json.Unmarshal(raw, &out) != nil {
		return []Line{}
	}
	lines := []Line{}
	para := 0
	for _, p := range out.Paragraphs {
		kept := 0
		for _, l := range p {
			text := strings.TrimSpace(l.Text)
			cited := citedIDs(l.Stories, ids)
			if text == "" || len(cited) == 0 {
				continue
			}
			lines = append(lines, Line{Text: text, IDs: cited, Para: para})
			kept++
		}
		if kept > 0 {
			para++
		}
	}
	return lines
}

// citedIDs maps story numbers (from 1) to ids, without unknown numbers or repeats.
func citedIDs(ns []int, ids []string) []string {
	var cited []string
	for _, n := range ns {
		if n >= 1 && n <= len(ids) && !slices.Contains(cited, ids[n-1]) {
			cited = append(cited, ids[n-1])
		}
	}
	return cited
}

// composeCover asks for the editor's note over the edition's ranked stories (three at least).
func (s *Service) composeCover(ctx context.Context, userID, date string, sections []Section, priority string) ([]Line, string, error) {
	all, err := s.stories(userID, coverStories(sections))
	if err != nil {
		return []Line{}, "", err
	}
	// One report per news: the model cannot tell an English and a Dutch report of one event apart, and would write
	// about it twice.
	var sts []story
	seen := map[string]bool{}
	for _, st := range all {
		if st.Grp != "" && seen[st.Grp] {
			continue
		}
		seen[st.Grp] = true
		sts = append(sts, st)
	}
	if len(sts) < 3 {
		return []Line{}, "", nil
	}
	in := make([]map[string]any, len(sts))
	ids := make([]string, len(sts))
	for i, st := range sts {
		more, err := s.reports(userID, st)
		if err != nil {
			return []Line{}, "", err
		}
		in[i] = map[string]any{"n": i + 1, "title": st.Title, "dek": st.Dek, "source": st.Source, "facts": slices.Concat(st.Facts, more), "told": st.Told}
		ids[i] = st.ID
	}
	res, err := s.Client.Text(ctx, "cover", map[string]any{"date": date, "stories": in}, priority)
	if err != nil {
		return []Line{}, "", err
	}
	return noteLines(res.Output, ids), res.Model, nil
}

// Digest limits.
const (
	maxDigestStories = 40
	maxDigestPerFeed = 4
	maxAwayDays      = 14
)

// digestStories ranks the stories since `since` for the digest: news told by several sources first, then stories with a
// summary, then the newest; one story per group, at most four per feed.
func (s *Service) digestStories(userID string, since time.Time) ([]string, error) {
	if floor := s.Now().Add(-maxAwayDays * 24 * time.Hour); since.Before(floor) {
		since = floor
	}
	var rows []struct {
		ID      string `db:"id"`
		FeedID  string `db:"feed_id"`
		Grp     string `db:"grp"`
		Summary string `db:"summary_key"`
		Pub     string `db:"published_at"`
	}
	err := s.App.DB().NewQuery(`SELECT e.id, e.feed_id, COALESCE(a.grp, '') AS grp, COALESCE(a.summary_key, '') AS summary_key, e.published_at
		FROM entries e JOIN feeds f ON f.id = e.feed_id LEFT JOIN entry_ai a ON a.entry_id = e.id
		WHERE e.user_id = {:u} AND f.kind = 'articles' AND e.status != 'removed' AND f.source_type != 'saved'
		  AND e.published_at > {:since}
		ORDER BY e.published_at DESC LIMIT 800`).Bind(dbx.Params{"u": userID, "since": feedkit.ToISO(since)}).All(&rows)
	if err != nil {
		return nil, err
	}
	groupSize := map[string]int{}
	for _, r := range rows {
		if r.Grp != "" {
			groupSize[r.Grp]++
		}
	}
	type ranked struct {
		id, feed, grp string
		score         int
		pub           string
	}
	list := make([]ranked, 0, len(rows))
	for _, r := range rows {
		score := 0
		if r.Grp != "" {
			score += 10 * groupSize[r.Grp]
		}
		if r.Summary != "" {
			score += 5
		}
		list = append(list, ranked{r.ID, r.FeedID, r.Grp, score, r.Pub})
	}
	sort.SliceStable(list, func(i, j int) bool {
		if list[i].score != list[j].score {
			return list[i].score > list[j].score
		}
		return list[i].pub > list[j].pub
	})
	perFeed := map[string]int{}
	seenGrp := map[string]bool{}
	var out []string
	for _, r := range list {
		if len(out) >= maxDigestStories {
			break
		}
		if r.grp != "" && seenGrp[r.grp] {
			continue
		}
		if perFeed[r.feed] >= maxDigestPerFeed {
			continue
		}
		perFeed[r.feed]++
		if r.grp != "" {
			seenGrp[r.grp] = true
		}
		out = append(out, r.id)
	}
	return out, nil
}

// DigestKey is where a person's digest since a day is kept.
func DigestKey(userID string, since time.Time) string {
	return "digest:" + Hash(userID, since.UTC().Format("2006-01-02"))
}

// digestInput builds the digest task's input and the story ids its numbers stand for.
func (s *Service) digestInput(userID string, since time.Time) (map[string]any, []string, error) {
	ids, err := s.digestStories(userID, since)
	if err != nil {
		return nil, nil, err
	}
	sts, err := s.stories(userID, ids)
	if err != nil {
		return nil, nil, err
	}
	in := make([]map[string]any, len(sts))
	out := make([]string, len(sts))
	for i, st := range sts {
		date := st.Published
		if t, ok := feedkit.ParseDate(st.Published); ok {
			date = t.Format("2006-01-02")
		}
		in[i] = map[string]any{"n": i + 1, "title": st.Title, "dek": st.Dek, "source": st.Source, "date": date}
		out[i] = st.ID
	}
	return map[string]any{"from": since.Format("2006-01-02"), "to": s.Now().Format("2006-01-02"), "stories": in}, out, nil
}
