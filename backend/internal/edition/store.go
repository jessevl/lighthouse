// @file store.go
// @description Where editions live: a person's newest row in `editions` is the current edition, the
// earlier ones are the Issues menu (14 kept); `edition_prefs` holds the person's time zone, the optional editions,
// the weights of "Fewer like this" and the stories held for tomorrow. Every query is by the primary key or the
// person's index; parameters are bound.
// Used by: service.go, compass.go.
package edition

import (
	"database/sql"
	"encoding/json"
	"errors"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// keepIssues is how many editions are kept per person: the current one and 14 earlier issues.
const keepIssues = 15

// AILine is one sentence of the editor's note, the stories it cites and its paragraph (from 0).
type AILine struct {
	Text string   `json:"text"`
	IDs  []string `json:"ids"`
	Para int      `json:"para"`
}

// AI is what Compass wrote for an edition: the editor's note on the cover.
type AI struct {
	Note  []AILine `json:"note"`
	Model string   `json:"model"`
	Done  bool     `json:"done"`
}

// Edition is a bound edition.
type Edition struct {
	UserID   string
	BoundAt  int64
	Period   string
	Date     string
	Kind     string
	Manual   bool
	Since    int64
	AddedAt  int64
	Seed     uint32
	Sections []Section
	// Held is the stories held from the edition before that lead this one.
	Held    []string
	Lead    string
	AIRaw   string
	AIDone  bool
	Version int
}

type row struct {
	UserID   string `db:"user_id"`
	BoundAt  int64  `db:"bound_at"`
	Period   string `db:"period"`
	Date     string `db:"date"`
	Kind     string `db:"kind"`
	Manual   bool   `db:"manual"`
	Since    int64  `db:"since"`
	AddedAt  int64  `db:"added_at"`
	Seed     int64  `db:"seed"`
	Sections string `db:"sections"`
	Held     string `db:"held"`
	Lead     string `db:"lead"`
	AI       string `db:"ai"`
	AIDone   bool   `db:"ai_done"`
	Version  int    `db:"version"`
}

func (r row) edition() *Edition {
	e := &Edition{UserID: r.UserID, BoundAt: r.BoundAt, Period: r.Period, Date: r.Date, Kind: r.Kind, Manual: r.Manual,
		Since: r.Since, AddedAt: r.AddedAt, Seed: uint32(r.Seed), Lead: r.Lead, AIRaw: r.AI, AIDone: r.AIDone, Version: r.Version}
	_ = json.Unmarshal([]byte(r.Sections), &e.Sections)
	_ = json.Unmarshal([]byte(r.Held), &e.Held)
	return e
}

// ai decodes the stored lines; nil when Compass wrote nothing yet.
func (e *Edition) ai() *AI {
	if e.AIRaw == "" {
		return nil
	}
	var a AI
	if json.Unmarshal([]byte(e.AIRaw), &a) != nil {
		return nil
	}
	if a.Note == nil {
		a.Note = []AILine{}
	}
	return &a
}

type store struct{ app core.App }

const editionCols = `user_id, bound_at, period, date, kind, manual, since, added_at, seed, sections, held, lead, ai, ai_done, version`

// current is the person's newest edition, nil when there is none.
func (s store) current(userID string) (*Edition, error) {
	var r row
	err := s.app.DB().NewQuery(`SELECT ` + editionCols + ` FROM editions WHERE user_id = {:u} ORDER BY bound_at DESC LIMIT 1`).
		Bind(dbx.Params{"u": userID}).One(&r)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return r.edition(), nil
}

// issue is one edition by its bind time, nil when it is not the person's.
func (s store) issue(userID string, boundAt int64) (*Edition, error) {
	var r row
	err := s.app.DB().NewQuery(`SELECT ` + editionCols + ` FROM editions WHERE user_id = {:u} AND bound_at = {:b}`).
		Bind(dbx.Params{"u": userID, "b": boundAt}).One(&r)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return r.edition(), nil
}

// IssueInfo is an entry of the Issues menu.
type IssueInfo struct {
	ID      string `json:"id"`
	BoundAt int64  `json:"boundAt"`
	Date    string `json:"date"`
	Kind    string `json:"kind"`
	Manual  bool   `json:"manual"`
	Stories int    `json:"stories"`
}

// issues lists the person's earlier editions, newest first (the current one left out).
func (s store) issues(userID string) ([]IssueInfo, error) {
	var rows []row
	err := s.app.DB().NewQuery(`SELECT ` + editionCols + ` FROM editions WHERE user_id = {:u} ORDER BY bound_at DESC LIMIT {:n} OFFSET 1`).
		Bind(dbx.Params{"u": userID, "n": keepIssues}).All(&rows)
	if err != nil {
		return nil, err
	}
	out := make([]IssueInfo, 0, len(rows))
	for _, r := range rows {
		e := r.edition()
		out = append(out, IssueInfo{ID: issueID(e.BoundAt), BoundAt: e.BoundAt, Date: e.Date, Kind: e.Kind, Manual: e.Manual, Stories: len(storyIDs(e.Sections))})
	}
	return out, nil
}

// insert stores a new edition; only the newest edition gets Compass's lines, and the oldest beyond 15 go.
func (s store) insert(e *Edition) error {
	sections, _ := json.Marshal(orEmpty(e.Sections))
	held, _ := json.Marshal(orEmptyStrings(e.Held))
	return s.app.RunInTransaction(func(tx core.App) error {
		if _, err := tx.DB().NewQuery(`INSERT INTO editions (` + editionCols + `) VALUES ({:u}, {:b}, {:p}, {:d}, {:k}, {:m}, {:s}, 0, {:seed}, {:sec}, {:h}, '', '', 0, 1)`).
			Bind(dbx.Params{"u": e.UserID, "b": e.BoundAt, "p": e.Period, "d": e.Date, "k": e.Kind, "m": e.Manual, "s": e.Since,
				"seed": int64(e.Seed), "sec": string(sections), "h": string(held)}).Execute(); err != nil {
			return err
		}
		if _, err := tx.DB().NewQuery(`UPDATE editions SET ai_done = 1 WHERE user_id = {:u} AND bound_at < {:b} AND ai_done = 0`).
			Bind(dbx.Params{"u": e.UserID, "b": e.BoundAt}).Execute(); err != nil {
			return err
		}
		_, err := tx.DB().NewQuery(`DELETE FROM editions WHERE user_id = {:u} AND bound_at NOT IN
			(SELECT bound_at FROM editions WHERE user_id = {:u} ORDER BY bound_at DESC LIMIT {:n})`).
			Bind(dbx.Params{"u": e.UserID, "n": keepIssues}).Execute()
		return err
	})
}

// update writes an edition's sections, lead, period and Add them time, and bumps its version.
func (s store) update(e *Edition) error {
	sections, _ := json.Marshal(orEmpty(e.Sections))
	e.Version++
	_, err := s.app.DB().NewQuery(`UPDATE editions SET sections = {:sec}, lead = {:l}, period = {:p}, added_at = {:a}, version = {:v}
		WHERE user_id = {:u} AND bound_at = {:b}`).
		Bind(dbx.Params{"sec": string(sections), "l": e.Lead, "p": e.Period, "a": e.AddedAt, "v": e.Version, "u": e.UserID, "b": e.BoundAt}).Execute()
	return err
}

// Prefs are a person's Today preferences.
type Prefs struct {
	TZ      string         `db:"tz"`
	Evening bool           `db:"evening"`
	Weekend bool           `db:"weekend"`
	Weights map[string]int `db:"-"`
	Held    []Held         `db:"-"`
}

func (p Prefs) options() Options { return Options{Evening: p.Evening, Weekend: p.Weekend} }

func (s store) prefs(userID string) (Prefs, error) {
	var r struct {
		TZ      string `db:"tz"`
		Evening bool   `db:"evening"`
		Weekend bool   `db:"weekend"`
		Weights string `db:"weights"`
		Held    string `db:"held"`
	}
	err := s.app.DB().NewQuery(`SELECT tz, evening, weekend, weights, held FROM edition_prefs WHERE user_id = {:u}`).
		Bind(dbx.Params{"u": userID}).One(&r)
	p := Prefs{Weights: map[string]int{}}
	if errors.Is(err, sql.ErrNoRows) {
		return p, nil
	}
	if err != nil {
		return p, err
	}
	p.TZ, p.Evening, p.Weekend = r.TZ, r.Evening, r.Weekend
	_ = json.Unmarshal([]byte(r.Weights), &p.Weights)
	_ = json.Unmarshal([]byte(r.Held), &p.Held)
	if p.Weights == nil {
		p.Weights = map[string]int{}
	}
	return p, nil
}

func (s store) savePrefs(userID string, p Prefs) error {
	weights, _ := json.Marshal(p.Weights)
	if p.Weights == nil {
		weights = []byte("{}")
	}
	held, _ := json.Marshal(p.Held)
	if p.Held == nil {
		held = []byte("[]")
	}
	_, err := s.app.DB().NewQuery(`INSERT INTO edition_prefs (user_id, tz, evening, weekend, weights, held)
		VALUES ({:u}, {:tz}, {:e}, {:w}, {:wt}, {:h})
		ON CONFLICT (user_id) DO UPDATE SET tz = excluded.tz, evening = excluded.evening, weekend = excluded.weekend,
		  weights = excluded.weights, held = excluded.held`).
		Bind(dbx.Params{"u": userID, "tz": p.TZ, "e": p.Evening, "w": p.Weekend, "wt": string(weights), "h": string(held)}).Execute()
	return err
}

// forget removes a person's editions and preferences.
func (s store) forget(userID string) error {
	for _, q := range []string{`DELETE FROM editions WHERE user_id = {:u}`, `DELETE FROM edition_prefs WHERE user_id = {:u}`} {
		if _, err := s.app.DB().NewQuery(q).Bind(dbx.Params{"u": userID}).Execute(); err != nil {
			return err
		}
	}
	return nil
}

func orEmpty(s []Section) []Section {
	if s == nil {
		return []Section{}
	}
	return s
}

func orEmptyStrings(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
