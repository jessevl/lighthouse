// @file feedmedia.go
// @description Per-feed listening and watching rules (feed_media): their values and validation, and reading and writing the row. A row is created lazily; reads fall back to the defaults. POST /v1/feeds validates and stores them here; the routes that edit them are in internal/media.
// Used by: the feed routes, internal/media.
package feeds

import (
	"fmt"
	"math"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/httperr"
)

// The values the rules accept.
var (
	Arrivals      = []string{"up_next", "new", "library"}
	PlayOrders    = []string{"newest", "oldest"}
	KeepDownloads = []string{"none", "latest2", "queue"}
	Starts        = []string{"none", "latest", "oldest"}
)

// FeedMediaRules is a feed's listening and watching rules.
type FeedMediaRules struct {
	Arrival       string
	PlayOrder     string
	Speed         float64
	SkipIntro     int
	SkipOutro     int
	KeepDownloads string
	SkipSponsors  bool
	AllowShorts   bool
	Position      int
	// TrimSilence and VoiceBoost are 'on', 'off' or '' (follow the user's default).
	TrimSilence string
	VoiceBoost  string
}

// Switches are the values of the sound options.
var Switches = []string{"", "on", "off"}

// DefaultRules are the rules of a feed without a feed_media row.
var DefaultRules = FeedMediaRules{
	Arrival: "new", PlayOrder: "newest", Speed: 1, KeepDownloads: "latest2", SkipSponsors: true,
}

// RulesPatch is a validated partial update: a nil field is left alone.
type RulesPatch struct {
	Arrival       *string
	PlayOrder     *string
	Speed         *float64
	SkipIntro     *int
	SkipOutro     *int
	KeepDownloads *string
	SkipSponsors  *bool
	AllowShorts   *bool
	Position      *int
	TrimSilence   *string
	VoiceBoost    *string
}

func oneOf(name string, list []string, v any) (string, error) {
	s, ok := v.(string)
	if !ok || !contains(list, s) {
		return "", httperr.BadRequest(fmt.Sprintf("%s must be one of %s", name, joinList(list)))
	}
	return s, nil
}

func joinList(list []string) string {
	out := ""
	for i, s := range list {
		if i > 0 {
			out += ", "
		}
		out += s
	}
	return out
}

func number(name string, v any, min, max float64, integer bool) (float64, error) {
	f, ok := v.(float64)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) || f < min || f > max || (integer && f != math.Trunc(f)) {
		kind := "a number"
		if integer {
			kind = "an integer"
		}
		return 0, httperr.BadRequest(fmt.Sprintf("%s must be %s from %v to %v", name, kind, min, max))
	}
	return f, nil
}

func boolValue(name string, v any) (bool, error) {
	b, ok := v.(bool)
	if !ok {
		return false, httperr.BadRequest(name + " must be true or false")
	}
	return b, nil
}

// ValidateRulesPatch validates a decoded JSON object; unknown keys are ignored, a bad value is a 400.
func ValidateRulesPatch(raw any) (RulesPatch, error) {
	var p RulesPatch
	b, ok := raw.(map[string]any)
	if !ok {
		return p, httperr.BadRequest("A JSON object is required")
	}
	var err error
	if v, ok := b["arrival"]; ok {
		var s string
		if s, err = oneOf("arrival", Arrivals, v); err != nil {
			return p, err
		}
		p.Arrival = &s
	}
	if v, ok := b["play_order"]; ok {
		var s string
		if s, err = oneOf("play_order", PlayOrders, v); err != nil {
			return p, err
		}
		p.PlayOrder = &s
	}
	if v, ok := b["speed"]; ok {
		var f float64
		if f, err = number("speed", v, 0.5, 3, false); err != nil {
			return p, err
		}
		p.Speed = &f
	}
	if v, ok := b["skip_intro"]; ok {
		f, err := number("skip_intro", v, 0, 600, true)
		if err != nil {
			return p, err
		}
		n := int(f)
		p.SkipIntro = &n
	}
	if v, ok := b["skip_outro"]; ok {
		f, err := number("skip_outro", v, 0, 600, true)
		if err != nil {
			return p, err
		}
		n := int(f)
		p.SkipOutro = &n
	}
	if v, ok := b["keep_downloads"]; ok {
		var s string
		if s, err = oneOf("keep_downloads", KeepDownloads, v); err != nil {
			return p, err
		}
		p.KeepDownloads = &s
	}
	if v, ok := b["skip_sponsors"]; ok {
		var x bool
		if x, err = boolValue("skip_sponsors", v); err != nil {
			return p, err
		}
		p.SkipSponsors = &x
	}
	if v, ok := b["allow_shorts"]; ok {
		var x bool
		if x, err = boolValue("allow_shorts", v); err != nil {
			return p, err
		}
		p.AllowShorts = &x
	}
	if v, ok := b["trim_silence"]; ok {
		var x string
		if x, err = oneOf("trim_silence", Switches, v); err != nil {
			return p, err
		}
		p.TrimSilence = &x
	}
	if v, ok := b["voice_boost"]; ok {
		var x string
		if x, err = oneOf("voice_boost", Switches, v); err != nil {
			return p, err
		}
		p.VoiceBoost = &x
	}
	if v, ok := b["position"]; ok {
		f, err := number("position", v, -1_000_000, 1_000_000, true)
		if err != nil {
			return p, err
		}
		n := int(f)
		p.Position = &n
	}
	return p, nil
}

// ValidateStart validates the first-fetch choice.
func ValidateStart(v any) (string, error) { return oneOf("start", Starts, v) }

// ReadRules reads a feed's rules, the defaults when it has no row.
func ReadRules(app core.App, feedID string) FeedMediaRules {
	var rows []dbx.NullStringMap
	if err := app.DB().NewQuery(`SELECT * FROM feed_media WHERE feed_id = {:f}`).Bind(dbx.Params{"f": feedID}).All(&rows); err != nil || len(rows) == 0 {
		return DefaultRules
	}
	r := rows[0]
	return FeedMediaRules{
		Arrival: str(r, "arrival"), PlayOrder: str(r, "play_order"), Speed: num(r, "speed"),
		SkipIntro: integer(r, "skip_intro"), SkipOutro: integer(r, "skip_outro"), KeepDownloads: str(r, "keep_downloads"),
		SkipSponsors: boolean(r, "skip_sponsors"), AllowShorts: boolean(r, "allow_shorts"), Position: integer(r, "position"),
		TrimSilence: str(r, "trim_silence"), VoiceBoost: str(r, "voice_boost"),
	}
}

// WriteRules upserts the validated rules and, when start is not empty, the first-fetch choice.
func WriteRules(app core.App, feedID string, patch RulesPatch, start string) error {
	next := ReadRules(app, feedID)
	if patch.Arrival != nil {
		next.Arrival = *patch.Arrival
	}
	if patch.PlayOrder != nil {
		next.PlayOrder = *patch.PlayOrder
	}
	if patch.Speed != nil {
		next.Speed = *patch.Speed
	}
	if patch.SkipIntro != nil {
		next.SkipIntro = *patch.SkipIntro
	}
	if patch.SkipOutro != nil {
		next.SkipOutro = *patch.SkipOutro
	}
	if patch.KeepDownloads != nil {
		next.KeepDownloads = *patch.KeepDownloads
	}
	if patch.SkipSponsors != nil {
		next.SkipSponsors = *patch.SkipSponsors
	}
	if patch.AllowShorts != nil {
		next.AllowShorts = *patch.AllowShorts
	}
	if patch.Position != nil {
		next.Position = *patch.Position
	}
	if patch.TrimSilence != nil {
		next.TrimSilence = *patch.TrimSilence
	}
	if patch.VoiceBoost != nil {
		next.VoiceBoost = *patch.VoiceBoost
	}
	rec, err := app.FindFirstRecordByData("feed_media", "feed_id", feedID)
	if err != nil {
		col, err := app.FindCollectionByNameOrId("feed_media")
		if err != nil {
			return err
		}
		rec = core.NewRecord(col)
		rec.Set("feed_id", feedID)
		rec.Set("start", "none")
	}
	if start != "" {
		rec.Set("start", start)
	}
	rec.Set("arrival", next.Arrival)
	rec.Set("play_order", next.PlayOrder)
	rec.Set("speed", next.Speed)
	rec.Set("skip_intro", next.SkipIntro)
	rec.Set("skip_outro", next.SkipOutro)
	rec.Set("keep_downloads", next.KeepDownloads)
	rec.Set("skip_sponsors", next.SkipSponsors)
	rec.Set("allow_shorts", next.AllowShorts)
	rec.Set("position", next.Position)
	rec.Set("trim_silence", next.TrimSilence)
	rec.Set("voice_boost", next.VoiceBoost)
	return app.Save(rec)
}
