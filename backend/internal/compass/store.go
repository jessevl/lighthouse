// @file store.go
// @description Reading and writing the Compass tables: machine text by key (`ai_texts`) and the
// per-story row (`entry_ai`: summary key and state, vector, group). Vectors are stored as little-endian float16 (384
// dimensions: 768 bytes) with the model that made them; cosine is the dot product of the normalised vectors.
// Used by: the worker and the routes in this package.
package compass

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"math"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feedkit"
)

// Summary states of an entry_ai row.
const (
	stateDone   = "done"   // summary_key names a stored summary
	stateShort  = "short"  // under 400 words even with the full article
	stateFailed = "failed" // Compass refused it (bad input, unsupported); not tried again
)

// MinSummaryWords is the length from which a story gets a summary.
const MinSummaryWords = 400

func (s *Service) exec(sql string, params dbx.Params) error {
	_, err := s.App.NonconcurrentDB().NewQuery(sql).Bind(params).Execute()
	return err
}

// text reads a stored machine text.
func (s *Service) text(key string) (json.RawMessage, string, bool) {
	var row struct {
		Output string `db:"output"`
		Model  string `db:"model"`
	}
	if err := s.App.DB().NewQuery(`SELECT output, model FROM ai_texts WHERE key = {:k}`).Bind(dbx.Params{"k": key}).One(&row); err != nil {
		return nil, "", false
	}
	return json.RawMessage(row.Output), row.Model, true
}

// putText stores (or replaces) a machine text.
func (s *Service) putText(key, task string, output any, model string) error {
	b, err := json.Marshal(output)
	if err != nil {
		return err
	}
	return s.exec(`INSERT INTO ai_texts (key, task, output, model, created_at) VALUES ({:k}, {:t}, {:o}, {:m}, {:at})
		ON CONFLICT(key) DO UPDATE SET output = excluded.output, model = excluded.model`,
		dbx.Params{"k": key, "t": task, "o": string(b), "m": model, "at": s.Now().UnixMilli()})
}

// ensureRow makes the entry's entry_ai row.
func ensureRow(app core.App, entryID, userID, feedID, publishedAt string) error {
	ms := int64(0)
	if t, ok := feedkit.ParseDate(publishedAt); ok {
		ms = t.UnixMilli()
	}
	_, err := app.NonconcurrentDB().NewQuery(`INSERT INTO entry_ai (entry_id, user_id, feed_id, published_ms) VALUES ({:e}, {:u}, {:f}, {:p})
		ON CONFLICT(entry_id) DO NOTHING`).Bind(dbx.Params{"e": entryID, "u": userID, "f": feedID, "p": ms}).Execute()
	return err
}

// setSummary records an entry's summary key and state.
func (s *Service) setSummary(entryID, key, state string) error {
	return s.exec(`UPDATE entry_ai SET summary_key = {:k}, summary_state = {:s} WHERE entry_id = {:e}`, dbx.Params{"k": key, "s": state, "e": entryID})
}

// packVec stores a normalised vector as float16.
func packVec(v []float32) []byte {
	b := make([]byte, 2*len(v))
	for i, f := range v {
		binary.LittleEndian.PutUint16(b[2*i:], f32to16(f))
	}
	return b
}

// unpackVec reads a stored vector.
func unpackVec(b []byte) []float32 {
	v := make([]float32, len(b)/2)
	for i := range v {
		v[i] = f16to32(binary.LittleEndian.Uint16(b[2*i:]))
	}
	return v
}

func dot(a, b []float32) float64 {
	if len(a) != len(b) {
		return 0
	}
	var sum float64
	for i := range a {
		sum += float64(a[i]) * float64(b[i])
	}
	return sum
}

// f32to16 converts to IEEE half precision (round to nearest; values of a normalised vector are far from the limits).
func f32to16(f float32) uint16 {
	bits := math.Float32bits(f)
	sign := uint16(bits>>16) & 0x8000
	exp := int((bits>>23)&0xff) - 127 + 15
	mant := bits & 0x7fffff
	switch {
	case exp <= 0:
		if exp < -10 {
			return sign
		}
		mant |= 0x800000
		shift := uint(14 - exp)
		return sign | uint16((mant+(1<<(shift-1)))>>shift)
	case exp >= 31:
		return sign | 0x7c00
	}
	h := sign | uint16(exp<<10) | uint16(mant>>13)
	if mant&0x1000 != 0 {
		h++
	}
	return h
}

func f16to32(h uint16) float32 {
	sign := uint32(h&0x8000) << 16
	exp := uint32(h>>10) & 0x1f
	mant := uint32(h & 0x3ff)
	switch {
	case exp == 0:
		if mant == 0 {
			return math.Float32frombits(sign)
		}
		f := float32(mant) / 1024 / 16384
		if sign != 0 {
			return -f
		}
		return f
	case exp == 31:
		return math.Float32frombits(sign | 0x7f800000 | mant<<13)
	}
	return math.Float32frombits(sign | (exp+127-15)<<23 | mant<<13)
}

// story is what the composing tasks are told about a story.
type story struct {
	ID        string
	Title     string
	Dek       string
	Source    string
	Published string
	Lang      string
	// Facts are the summary's points, else the words after the opening; Told is how many feeds told the story (its
	// group's feeds, at least 1). Both are material for the editor's note, which adds other feeds' openings (reports).
	Facts []string
	Told  int
	Grp   string // the story's group of reports of the same news ("" alone)
}

// stories loads the person's stories by id (unknown and foreign ids are left out), in the order asked.
func (s *Service) stories(userID string, ids []string) ([]story, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	params := dbx.Params{"u": userID}
	marks := make([]string, len(ids))
	for i, id := range ids {
		k := fmt.Sprintf("i%d", i)
		marks[i] = "{:" + k + "}"
		params[k] = id
	}
	var rows []struct {
		ID        string `db:"id"`
		Title     string `db:"title"`
		Content   string `db:"content"`
		Feed      string `db:"feed_title"`
		Published string `db:"published_at"`
		Output    string `db:"output"`
		Told      int    `db:"told"`
		Grp       string `db:"grp"`
	}
	err := s.App.DB().NewQuery(`SELECT e.id, e.title, substr(e.content, 1, 6000) AS content, f.title AS feed_title, e.published_at,
		COALESCE(t.output, '') AS output, COALESCE(a.grp, '') AS grp,
		CASE WHEN COALESCE(a.grp, '') = '' THEN 1 ELSE (SELECT COUNT(DISTINCT e2.feed_id) FROM entry_ai a2
			JOIN entries e2 ON e2.id = a2.entry_id WHERE a2.grp = a.grp AND e2.user_id = e.user_id) END AS told
		FROM entries e JOIN feeds f ON f.id = e.feed_id
		LEFT JOIN entry_ai a ON a.entry_id = e.id LEFT JOIN ai_texts t ON t.key = a.summary_key AND a.summary_key != ''
		WHERE e.user_id = {:u} AND e.id IN (` + strings.Join(marks, ",") + `)`).Bind(params).All(&rows)
	if err != nil {
		return nil, err
	}
	byID := map[string]story{}
	for _, r := range rows {
		st := story{ID: r.ID, Title: strings.TrimSpace(r.Title), Source: r.Feed, Published: r.Published, Told: max(r.Told, 1), Grp: r.Grp}
		var sum struct {
			Dek, Lang string
			Points    []string
		}
		if r.Output != "" && json.Unmarshal([]byte(r.Output), &sum) == nil && sum.Dek != "" {
			st.Dek, st.Lang, st.Facts = sum.Dek, sum.Lang, sum.Points
		} else {
			words := strings.Fields(PlainText(r.Content))
			st.Dek = FirstWords(strings.Join(words, " "), 40)
			if len(words) > 40 {
				st.Facts = []string{FirstWords(strings.Join(words[40:], " "), 60)}
			}
		}
		byID[r.ID] = st
	}
	out := make([]story, 0, len(ids))
	for _, id := range ids {
		if st, ok := byID[id]; ok {
			out = append(out, st)
		}
	}
	return out, nil
}

// maxReports is how many other feeds' reports of the same news go with a story to the editor's note.
const maxReports = 2

// reports are the openings of other feeds' reports of a story's news, newest first, one per feed, each after its feed's
// name. One feed's report can be about a detail; together they say what happened.
func (s *Service) reports(userID string, st story) ([]string, error) {
	if st.Grp == "" {
		return nil, nil
	}
	var ids []struct {
		ID string `db:"id"`
	}
	err := s.App.DB().NewQuery(`SELECT e.id FROM entry_ai a JOIN entries e ON e.id = a.entry_id
		WHERE a.user_id = {:u} AND a.grp = {:g} AND a.grp != '' AND e.id != {:id} AND e.status != 'removed'
		ORDER BY e.published_at DESC LIMIT 10`).Bind(dbx.Params{"g": st.Grp, "u": userID, "id": st.ID}).All(&ids)
	if err != nil {
		return nil, err
	}
	list := make([]string, len(ids))
	for i, r := range ids {
		list[i] = r.ID
	}
	others, err := s.stories(userID, list)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{st.Source: true}
	var out []string
	for _, o := range others {
		if len(out) == maxReports {
			break
		}
		if seen[o.Source] || o.Dek == "" {
			continue
		}
		seen[o.Source] = true
		out = append(out, o.Source+": "+o.Dek)
	}
	return out, nil
}
