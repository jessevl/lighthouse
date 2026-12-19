// @file compass.go
// @description The editions as Compass's worker sees them (compass.Editions): the newest edition whose lines are not
// all written, through the partial index on `ai_done`, and the lines stored back into it with a new version, so a
// device's next re-check gets them.
// Used by: internal/server (wiring: compass.Service.Editions).
package edition

import (
	"database/sql"
	"encoding/json"
	"errors"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/compass"
)

var _ compass.Editions = (*Service)(nil)

// PendingLines is the newest edition still without all its lines, nil when there is none.
func (s *Service) PendingLines() (*compass.Edition, error) {
	var r row
	err := s.App.DB().NewQuery(`SELECT ` + editionCols + ` FROM editions WHERE ai_done = 0 ORDER BY bound_at DESC LIMIT 1`).One(&r)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	ed := r.edition()
	out := &compass.Edition{UserID: ed.UserID, BoundAt: ed.BoundAt, Date: ed.Date}
	for _, sec := range ed.Sections {
		out.Sections = append(out.Sections, compass.Section{ID: sec.ID, Kind: sec.Kind, Title: sec.Title, StoryIDs: sec.StoryIDs})
	}
	if ed.AIRaw != "" {
		_ = json.Unmarshal([]byte(ed.AIRaw), &out.Text)
	}
	return out, nil
}

// SaveLines stores an edition's lines and bumps its version.
func (s *Service) SaveLines(userID string, boundAt int64, t compass.TodayText) error {
	b, err := json.Marshal(t)
	if err != nil {
		return err
	}
	_, err = s.App.DB().NewQuery(`UPDATE editions SET ai = {:ai}, ai_done = {:d}, version = version + 1 WHERE user_id = {:u} AND bound_at = {:b}`).
		Bind(dbx.Params{"ai": string(b), "d": t.Done, "u": userID, "b": boundAt}).Execute()
	return err
}
