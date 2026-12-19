// @file mutes.go
// @description Mute words and rules across feeds: the pure matcher (a word, a phrase or a /regex/, against the title or
// the title and text), the ingest hook that stores a matching new story as removed (Hide) or read (Mark read), and the
// /v1/mute-rules routes. Saving a rule also applies it to what is already unread in its scope and answers with the
// ids it changed, so the client can offer Undo through the ordinary bulk status route. Only article feeds are
// muted (a rule of scope channels, or of one channel, leaves out matching videos by title: media_state skipped), and a story in Read later (starred) is never touched. A hidden story is stored with status "removed": the
// same hash keeps it from coming back, and no list, count or Today edition reads it.
// Used by: UpsertEntries, RegisterRoutes.
package feeds

import (
	"net/http"
	"regexp"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/httperr"
)

// MuteRule is one stored rule.
type MuteRule struct {
	ID       string
	Pattern  string // a word or phrase, or /regex/
	Scope    string // all, folder or feed
	ScopeID  string
	Match    string // title or text (title and text)
	Action   string // hide or read
	compiled *regexp.Regexp
}

var tagPattern = regexp.MustCompile(`<[^>]*>`)

// CompileMutePattern turns a rule's pattern into a case-insensitive expression. /x/ is a regular expression; anything
// else is a word or phrase matched whole (so "ai" does not match "said").
func CompileMutePattern(p string) (*regexp.Regexp, error) {
	p = strings.TrimSpace(p)
	if p == "" {
		return nil, httperr.BadRequest("pattern is required")
	}
	if len(p) > 2 && strings.HasPrefix(p, "/") && strings.HasSuffix(p, "/") {
		re, err := regexp.Compile("(?i)" + p[1:len(p)-1])
		if err != nil {
			return nil, httperr.BadRequest("That regular expression is not valid")
		}
		return re, nil
	}
	return regexp.Compile(`(?i)(^|[^\p{L}\p{N}])` + regexp.QuoteMeta(p) + `([^\p{L}\p{N}]|$)`)
}

// Matches says whether the rule applies to a story's title and (for match "text") its body.
func (r *MuteRule) Matches(title, body string) bool {
	if r.compiled == nil {
		re, err := CompileMutePattern(r.Pattern)
		if err != nil {
			return false
		}
		r.compiled = re
	}
	if r.compiled.MatchString(title) {
		return true
	}
	return r.Match == "text" && body != "" && r.compiled.MatchString(tagPattern.ReplaceAllString(body, " "))
}

// InScope says whether the rule covers a feed (by id and folder id).
func (r *MuteRule) InScope(feedID, categoryID string) bool {
	switch r.Scope {
	case "feed":
		return r.ScopeID == feedID
	case "folder":
		return r.ScopeID == categoryID
	case "channels":
		return false // video rules: see VideoMuted
	}
	return true
}

// VideoMuted says whether a channel's new video is muted: a rule of the channel (scope feed) or of all channels
// (scope channels) matches its title. Rules of articles (scope all or folder) never touch videos.
func VideoMuted(rules []*MuteRule, feedID, title string) bool {
	for _, r := range rules {
		if (r.Scope == "channels" || (r.Scope == "feed" && r.ScopeID == feedID)) && r.Matches(title, "") {
			return true
		}
	}
	return false
}

// MuteStatus gives the status the first matching rule sets ("removed" or "read"), or "" when none matches. Hide wins.
func MuteStatus(rules []*MuteRule, feedID, categoryID, title, body string) string {
	out := ""
	for _, r := range rules {
		if !r.InScope(feedID, categoryID) || !r.Matches(title, body) {
			continue
		}
		if r.Action != "read" {
			return "removed"
		}
		out = "read"
	}
	return out
}

func muteFromRow(m dbx.NullStringMap) *MuteRule {
	return &MuteRule{ID: str(m, "id"), Pattern: str(m, "pattern"), Scope: or(str(m, "scope"), "all"), ScopeID: str(m, "scope_id"),
		Match: or(str(m, "match"), "title"), Action: or(str(m, "action"), "hide")}
}

func formatMute(r *MuteRule) map[string]any {
	return map[string]any{"id": r.ID, "pattern": r.Pattern, "scope": r.Scope, "scope_id": r.ScopeID, "match": r.Match, "action": r.Action}
}

func (s *Service) muteRules(uid string) ([]*MuteRule, error) {
	var rows []dbx.NullStringMap
	if err := s.App.DB().NewQuery(`SELECT * FROM mute_rules WHERE user_id = {:u} ORDER BY created_at ASC, id ASC`).Bind(dbx.Params{"u": uid}).All(&rows); err != nil {
		return nil, err
	}
	out := make([]*MuteRule, len(rows))
	for i, r := range rows {
		out[i] = muteFromRow(r)
	}
	return out, nil
}

func (s *Service) listMuteRules(e *core.RequestEvent) error {
	rules, err := s.muteRules(userID(e))
	if err != nil {
		return err
	}
	out := make([]map[string]any, len(rules))
	for i, r := range rules {
		out[i] = formatMute(r)
	}
	return e.JSON(http.StatusOK, out)
}

func (s *Service) createMuteRule(e *core.RequestEvent) error {
	uid := userID(e)
	var body struct {
		Pattern string `json:"pattern"`
		Scope   string `json:"scope"`
		ScopeID string `json:"scope_id"`
		Match   string `json:"match"`
		Action  string `json:"action"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	rule := &MuteRule{Pattern: strings.TrimSpace(body.Pattern), Scope: or(body.Scope, "all"), ScopeID: body.ScopeID,
		Match: or(body.Match, "title"), Action: or(body.Action, "hide")}
	if len(rule.Pattern) > 500 {
		return httperr.BadRequest("pattern is too long")
	}
	if _, err := CompileMutePattern(rule.Pattern); err != nil {
		return err
	}
	if rule.Scope != "all" && rule.Scope != "folder" && rule.Scope != "feed" && rule.Scope != "channels" {
		return httperr.BadRequest("scope must be all, folder, feed or channels")
	}
	if rule.Match != "title" && rule.Match != "text" {
		return httperr.BadRequest("match must be title or text")
	}
	if rule.Action != "hide" && rule.Action != "read" {
		return httperr.BadRequest("action must be hide or read")
	}
	switch rule.Scope {
	case "folder":
		if _, err := s.ownCategory(uid, rule.ScopeID); err != nil {
			return err
		}
	case "feed":
		var id string
		if err := s.App.DB().NewQuery(`SELECT id FROM feeds WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": rule.ScopeID, "u": uid}).Row(&id); err != nil {
			return httperr.NotFound("Feed not found")
		}
	default:
		rule.ScopeID = ""
	}
	if rule.Scope == "channels" && rule.Match != "title" {
		return httperr.BadRequest("a rule for channels matches the title")
	}
	col, err := s.App.FindCollectionByNameOrId("mute_rules")
	if err != nil {
		return err
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", uid)
	rec.Set("pattern", rule.Pattern)
	rec.Set("scope", rule.Scope)
	rec.Set("scope_id", rule.ScopeID)
	rec.Set("match", rule.Match)
	rec.Set("action", rule.Action)
	rec.Set("created_at", feedkit.SQLNow())
	if err := s.App.Save(rec); err != nil {
		return err
	}
	rule.ID = rec.Id
	ids, err := s.applyMuteToUnread(uid, rule)
	if err == nil && (rule.Scope == "channels" || (rule.Scope == "feed" && s.isChannel(rule.ScopeID))) {
		ids, err = s.applyMuteToNewVideos(uid, rule)
	}
	if err != nil {
		return err
	}
	return e.JSON(http.StatusCreated, map[string]any{"rule": formatMute(rule), "count": len(ids), "entry_ids": ids})
}

// applyMuteToUnread changes the unread, not-saved stories of article feeds in the rule's scope that it matches, and
// returns their ids.
func (s *Service) applyMuteToUnread(uid string, rule *MuteRule) ([]string, error) {
	args := dbx.Params{"u": uid}
	where := `e.user_id = {:u} AND e.status = 'unread' AND e.starred = 0 AND f.kind = 'articles'`
	switch rule.Scope {
	case "feed":
		where += ` AND e.feed_id = {:s}`
		args["s"] = rule.ScopeID
	case "folder":
		where += ` AND f.category_id = {:s}`
		args["s"] = rule.ScopeID
	}
	cols := "e.id, e.title"
	if rule.Match == "text" {
		cols += ", e.content"
	}
	var rows []dbx.NullStringMap
	if err := s.App.DB().NewQuery(`SELECT ` + cols + ` FROM entries e JOIN feeds f ON e.feed_id = f.id WHERE ` + where).Bind(args).All(&rows); err != nil {
		return nil, err
	}
	ids := []string{}
	for _, r := range rows {
		if rule.Matches(str(r, "title"), str(r, "content")) {
			ids = append(ids, str(r, "id"))
		}
	}
	status := "removed"
	if rule.Action == "read" {
		status = "read"
	}
	now := feedkit.SQLNow()
	err := s.App.RunInTransaction(func(tx core.App) error {
		for _, chunk := range chunks(ids, 400) {
			p := dbx.Params{"st": status, "now": now, "u": uid}
			if _, err := exec(tx, `UPDATE entries SET status = {:st}, changed_at = {:now} WHERE id IN (`+inList("i", chunk, p)+`) AND user_id = {:u}`, p); err != nil {
				return err
			}
		}
		return nil
	})
	return ids, err
}

func (s *Service) isChannel(feedID string) bool {
	var k string
	return s.App.DB().NewQuery(`SELECT kind FROM feeds WHERE id = {:id}`).Bind(dbx.Params{"id": feedID}).Row(&k) == nil && k == "channel"
}

// applyMuteToNewVideos leaves out the videos waiting in New that a video rule matches (media_state skipped, the same as
// Skip on a tile) and returns their ids; Undo puts them back with the media-state route.
func (s *Service) applyMuteToNewVideos(uid string, rule *MuteRule) ([]string, error) {
	args := dbx.Params{"u": uid}
	where := `e.user_id = {:u} AND e.media_state = 'new' AND f.kind = 'channel'`
	if rule.Scope == "feed" {
		where += ` AND e.feed_id = {:s}`
		args["s"] = rule.ScopeID
	}
	var rows []dbx.NullStringMap
	if err := s.App.DB().NewQuery(`SELECT e.id, e.title FROM entries e JOIN feeds f ON e.feed_id = f.id WHERE ` + where).Bind(args).All(&rows); err != nil {
		return nil, err
	}
	ids := []string{}
	for _, r := range rows {
		if rule.Matches(str(r, "title"), "") {
			ids = append(ids, str(r, "id"))
		}
	}
	now := feedkit.SQLNow()
	err := s.App.RunInTransaction(func(tx core.App) error {
		for _, chunk := range chunks(ids, 400) {
			p := dbx.Params{"now": now, "u": uid}
			if _, err := exec(tx, `UPDATE entries SET media_state = 'skipped', changed_at = {:now} WHERE id IN (`+inList("i", chunk, p)+`) AND user_id = {:u}`, p); err != nil {
				return err
			}
		}
		return nil
	})
	return ids, err
}

func (s *Service) deleteMuteRule(e *core.RequestEvent) error {
	n, err := exec(s.App, `DELETE FROM mute_rules WHERE id = {:id} AND user_id = {:u}`, dbx.Params{"id": e.Request.PathValue("id"), "u": userID(e)})
	if err != nil {
		return err
	}
	if n == 0 {
		return httperr.NotFound("Rule not found")
	}
	return e.NoContent(http.StatusNoContent)
}
