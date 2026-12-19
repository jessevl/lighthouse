// @file routes.go
// @description The /v1/settings routes: nested reads of the system and the user's own scope, bulk and single writes (system keys need an admin; these four come from Frameer's Go kit, `settings`), storage and library statistics (Settings' Feeds, Listen and Watch, Books and Storage pages), cache clear and the cleanup routes.
// Used by: internal/server (registers them on the /v1 group).
//
// Reads mask the secrets; writes of system keys need accounts.IsAdmin. The retention
// cleanup is the feed engine's: it is wired in through Routes.RunRetention (server.Setup passes feeds.Service.RunRetentionCleanup), and answers 503 if nothing is set. Cleanup older than N days deletes through internal/entrystore, as the retention does.
package settings

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"path/filepath"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/jessevl/frameer/go/apierr"
	kitsettings "github.com/jessevl/frameer/go/settings"

	"lighthouse/internal/accounts"
	"lighthouse/internal/entrystore"
	"lighthouse/internal/feedkit"
)

// Routes holds what the handlers need.
type Routes struct {
	Svc     *Service
	DataDir string
	// RunRetention runs the scheduler's retention cleanup (entries by age and count, sweep, vacuum); server.Setup
	// passes feeds.Service.RunRetentionCleanup. Nil answers 503.
	RunRetention func() error
}

const maxBody = 1 << 20

// Register adds the routes to the /v1 group. The group's middleware has signed the user in. The kit binds GET/PUT
// /settings and /settings/{key}: an admin reads the whole system scope (secrets masked), a member the module switches
// (MemberVisible); writes of system keys need an admin. /settings/stats is more specific than /settings/{key} in the mux.
func (r *Routes) Register(g *router.RouterGroup[*core.RequestEvent]) {
	(&kitsettings.Routes{Svc: r.Svc.Service, IsAdmin: accounts.IsAdmin, MemberVisible: MemberVisible}).Register(g)
	g.GET("/settings/stats", r.stats)
	g.POST("/settings/cache/clear", r.clearCache)
	g.POST("/settings/cleanup", r.cleanup)
	g.POST("/settings/cleanup/older-than", r.cleanupOlderThan)
}

func isAdmin(e *core.RequestEvent) bool { return accounts.IsAdmin(e.Auth) }

func (r *Routes) stats(e *core.RequestEvent) error {
	var pages, pageSize, entries, feeds int64
	db := e.App.DB()
	_ = db.NewQuery(`PRAGMA page_count`).Row(&pages)
	_ = db.NewQuery(`PRAGMA page_size`).Row(&pageSize)
	me := dbx.Params{"u": e.Auth.Id}
	_ = db.NewQuery(`SELECT COUNT(*) FROM entries WHERE user_id = {:u}`).Bind(me).Row(&entries)
	_ = db.NewQuery(`SELECT COUNT(*) FROM feeds WHERE user_id = {:u}`).Bind(me).Row(&feeds)
	covers, _ := CoverStats(r.DataDir)
	speech, _ := DirStats(filepath.Join(r.DataDir, "cache", "speech"))
	size := pages * pageSize
	if !isAdmin(e) {
		size = 0 // the file is the server's, not theirs
		speech = 0
	}
	return e.JSON(http.StatusOK, map[string]any{
		"database": map[string]any{"size_bytes": size, "entry_count": entries, "feed_count": feeds},
		"cache":    map[string]any{"covers_bytes": covers, "total_bytes": covers, "speech_bytes": speech},
		"library":  libraryStats(db, e.Auth.Id, time.Now().UTC()),
	})
}

// Library is what Settings' statistics show of a person's own library: what they follow by kind, their stories,
// episodes and videos, their books, and the stories their feeds brought on each of the last 14 days (oldest first;
// saved links and hidden stories are not counted).
type Library struct {
	Feeds     int64   `json:"feeds" db:"feeds"`
	Shows     int64   `json:"shows" db:"shows"`
	Channels  int64   `json:"channels" db:"channels"`
	Failing   int64   `json:"failing" db:"failing"`
	Stories   int64   `json:"stories"`
	Unread    int64   `json:"unread"`
	ReadLater int64   `json:"read_later"`
	Episodes  int64   `json:"episodes"`
	Videos    int64   `json:"videos"`
	UpNext    int64   `json:"up_next"`
	Books     int64   `json:"books" db:"books"`
	BookBytes int64   `json:"books_bytes" db:"books_bytes"`
	Finished  int64   `json:"books_finished"`
	Arrived   []int64 `json:"arrived"`
}

// libraryDays is how many days `arrived` covers.
const libraryDays = 14

// libraryStats counts the person's own library. Followed feeds leave out the Saved source and the quiet sources of
// videos opened from search; entries leave out removed ones (hidden stories and podcast items in article feeds).
func libraryStats(db dbx.Builder, uid string, now time.Time) Library {
	me := dbx.Params{"u": uid}
	var l Library
	_ = db.NewQuery(`SELECT
			COALESCE(SUM(kind = 'articles'), 0) AS feeds, COALESCE(SUM(kind = 'show'), 0) AS shows,
			COALESCE(SUM(kind = 'channel'), 0) AS channels, COALESCE(SUM(failing_since != ''), 0) AS failing
		FROM feeds WHERE user_id = {:u} AND source_type NOT IN ('saved', 'opened')`).Bind(me).One(&l)
	var byKind []struct {
		Kind    string `db:"kind"`
		N       int64  `db:"n"`
		Unread  int64  `db:"unread"`
		Starred int64  `db:"starred"`
	}
	_ = db.NewQuery(`SELECT f.kind AS kind, COUNT(*) AS n, COALESCE(SUM(e.status = 'unread'), 0) AS unread, COALESCE(SUM(e.starred), 0) AS starred
		FROM entries e JOIN feeds f ON f.id = e.feed_id
		WHERE e.user_id = {:u} AND e.status != 'removed' GROUP BY f.kind`).Bind(me).All(&byKind)
	for _, k := range byKind {
		switch k.Kind {
		case "show":
			l.Episodes = k.N
		case "channel":
			l.Videos = k.N
		default:
			l.Stories, l.Unread, l.ReadLater = l.Stories+k.N, l.Unread+k.Unread, l.ReadLater+k.Starred
		}
	}
	_ = db.NewQuery(`SELECT COUNT(*) FROM queue_items WHERE user_id = {:u} AND queue = 'up_next'`).Bind(me).Row(&l.UpNext)
	_ = db.NewQuery(`SELECT COUNT(*) AS books, COALESCE(SUM(file_size), 0) AS books_bytes FROM books WHERE user_id = {:u}`).Bind(me).One(&l)
	_ = db.NewQuery(`SELECT COUNT(*) FROM book_progress WHERE user_id = {:u} AND percentage >= 1`).Bind(me).Row(&l.Finished)

	l.Arrived = make([]int64, libraryDays)
	first := now.Truncate(24*time.Hour).AddDate(0, 0, -(libraryDays - 1))
	var days []struct {
		Day string `db:"day"`
		N   int64  `db:"n"`
	}
	_ = db.NewQuery(`SELECT substr(e.created_at, 1, 10) AS day, COUNT(*) AS n
		FROM entries e JOIN feeds f ON f.id = e.feed_id
		WHERE e.user_id = {:u} AND f.kind = 'articles' AND f.source_type NOT IN ('saved', 'opened') AND e.status != 'removed' AND e.created_at >= {:first}
		GROUP BY day`).Bind(dbx.Params{"u": uid, "first": first.Format(time.DateOnly)}).All(&days)
	for _, d := range days {
		at, err := time.Parse(time.DateOnly, d.Day)
		if err != nil {
			continue
		}
		if i := int(at.Sub(first).Hours() / 24); i >= 0 && i < libraryDays {
			l.Arrived[i] = d.N
		}
	}
	return l
}

func (r *Routes) clearCache(e *core.RequestEvent) error {
	if !isAdmin(e) {
		return apierr.Forbidden(e, "Admin access required")
	}
	deleted := ClearCovers(r.DataDir)
	e.App.Logger().Info("Cache cleared", "files_deleted", deleted)
	return e.JSON(http.StatusOK, map[string]any{"deleted": deleted})
}

func (r *Routes) cleanup(e *core.RequestEvent) error {
	if !isAdmin(e) {
		return apierr.Forbidden(e, "Admin access required")
	}
	if r.RunRetention == nil {
		return apierr.Write(e, http.StatusServiceUnavailable, "Cleanup is not available yet")
	}
	if err := r.RunRetention(); err != nil {
		return apierr.Internal(e, fmt.Errorf("retention cleanup: %w", err))
	}
	return e.JSON(http.StatusOK, map[string]any{"success": true})
}

// cleanupOlderThan deletes the signed-in person's own old articles, for anyone: a library is one person's.
func (r *Routes) cleanupOlderThan(e *core.RequestEvent) error {
	var body struct {
		Days float64 `json:"days"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, maxBody)).Decode(&body); err != nil || body.Days < 1 {
		return apierr.BadRequest(e, "days must be a positive integer")
	}
	days := math.Min(math.Round(body.Days), 36500)
	cutoff := feedkit.CutoffISO(time.Now(), int(days))
	starred := ""
	if r.Svc.Bool("retention.keep_starred", true) {
		starred = " AND starred = 0"
	}
	// The same helper as the scheduler's retention: entries with enclosures, progress and queue rows.
	deleted, err := entrystore.Delete(e.App, `user_id = {:u} AND published_at < {:cutoff}`+starred, dbx.Params{"cutoff": cutoff, "u": e.Auth.Id})
	if err != nil {
		return apierr.Internal(e, err)
	}
	e.App.Logger().Info("Manual cleanup: deleted old articles", "days", days, "deleted", deleted)
	return e.JSON(http.StatusOK, map[string]any{"deleted": deleted})
}
