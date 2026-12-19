// @file ingest.go
// @description Ingester: the Listen and Watch rules of ingestion behind feeds.MediaIngester. PrepareFetch detects the kind (a plain feed that turns out to be a show or channel is backfilled), stores channel artwork and probes the new entries of a channel (Shorts become removed, live streams and premieres get media_meta.live, the watch page's length becomes the duration); PlanArrivals applies the arrival rule; AfterInsert appends queue arrivals in the feed's play order and spends the first-fetch choice; FillStored completes a stored entry's duration and media_meta; Reprobe looks at held entries again; Sweep moves New entries older than 14 days to the library, one media_sweeps row per user.
// Used by: internal/server (assigned to feeds.Service.Media).
//
// Call order for one refresh is documented in docs/architecture.md, "Full text and media". The app argument is the
// insert transaction's app where one is open, so everything here writes through app.NonconcurrentDB.
package media

import (
	"context"
	"encoding/json"
	"log/slog"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/feeds"
	"lighthouse/internal/netguard"
)

// Limits of the ingester.
const (
	SweepDays         = 14
	MaxProbesPerFetch = 10
	// HeldGiveUpDays: a held entry still held this long after it arrived is given up on.
	HeldGiveUpDays = 14
	dayMs          = int64(24 * time.Hour / time.Millisecond)
)

// Ingester implements feeds.MediaIngester.
type Ingester struct {
	Probes Probes
	Log    *slog.Logger
	// Now is the clock (tests); nil means time.Now.
	Now func() time.Time

	// WarmArt, when set, builds the cached sized copies of a picture (kind "feed" or "entry") in the background, so
	// the first open of New does not wait for a fetch and a resize per tile. Set by the server (artwork.Routes.Warm).
	WarmArt func(ctx context.Context, userID, kind, id string, widths ...int)

	// channelTried are the channels whose page was asked for its avatar in this process, so a failing page is not
	// asked on every refresh.
	channelTried sync.Map
}

var _ feeds.MediaIngester = (*Ingester)(nil)

// New returns an Ingester with the real YouTube probes on client; host is the YouTube origin ("" for the real one).
func New(client *netguard.Client, host string, log *slog.Logger) *Ingester {
	return &Ingester{Probes: &YouTubeProbes{HTTP: client, Host: host}, Log: log}
}

func (g *Ingester) now() time.Time {
	if g.Now != nil {
		return g.Now()
	}
	return time.Now()
}

func (g *Ingester) logger() *slog.Logger {
	if g.Log != nil {
		return g.Log
	}
	return slog.Default()
}

func exec(app core.App, sql string, p dbx.Params) error {
	_, err := app.NonconcurrentDB().NewQuery(sql).Bind(p).Execute()
	return err
}

func rowOf(app core.App, sql string, p dbx.Params) (dbx.NullStringMap, bool, error) {
	var rows []dbx.NullStringMap
	if err := app.DB().NewQuery(sql).Bind(p).All(&rows); err != nil || len(rows) == 0 {
		return nil, false, err
	}
	return rows[0], true, nil
}

// feedKind reads the stored kind; the feed struct's when the row is gone.
func feedKind(app core.App, feed *feeds.Feed) string {
	if r, ok, _ := rowOf(app, `SELECT kind FROM feeds WHERE id = {:id}`, dbx.Params{"id": feed.ID}); ok && r["kind"].String != "" {
		return r["kind"].String
	}
	return feed.Kind
}

// IsFirstFetch says whether this is the first fetch of the feed: it has never been checked, or its first-fetch choice
// is still unspent.
func IsFirstFetch(app core.App, feedID string) bool {
	r, ok, _ := rowOf(app, `SELECT f.checked_at AS checked_at, fm.start AS start FROM feeds f LEFT JOIN feed_media fm ON fm.feed_id = f.id WHERE f.id = {:id}`, dbx.Params{"id": feedID})
	if !ok {
		return false
	}
	start := r["start"].String
	return r["checked_at"].String == "" || (start != "" && start != "none")
}

func startOf(app core.App, feedID string) string {
	if r, ok, _ := rowOf(app, `SELECT start FROM feed_media WHERE feed_id = {:id}`, dbx.Params{"id": feedID}); ok && r["start"].String != "" {
		return r["start"].String
	}
	return "none"
}

func publishedMs(s string) int64 {
	t, ok := feedkit.ParseDate(s)
	if !ok {
		return 0
	}
	return t.UnixMilli()
}

// --- Per-fetch preparation ------------------------------------------------------------------------------------------

// PrepareFetch runs before the entries are stored on every refresh. See the file header.
func (g *Ingester) PrepareFetch(ctx context.Context, app core.App, feed *feeds.Feed, result *feeds.FetchResult) ([]feeds.NewEntry, error) {
	row, ok, err := rowOf(app, `SELECT kind, artwork_url FROM feeds WHERE id = {:id}`, dbx.Params{"id": feed.ID})
	if err != nil {
		return nil, err
	}
	if !ok {
		return result.Entries, nil
	}
	storedKind, storedArt := row["kind"].String, row["artwork_url"].String

	if result.ArtworkURL != "" && result.ArtworkURL != storedArt {
		if err := exec(app, `UPDATE feeds SET artwork_url = {:a} WHERE id = {:id}`, dbx.Params{"a": result.ArtworkURL, "id": feed.ID}); err != nil {
			return nil, err
		}
	}

	kind := feeds.DetectKind(feed.FeedURL, storedKind, result.Entries)
	feed.Kind = kind
	if kind != storedKind {
		if err := exec(app, `UPDATE feeds SET kind = {:k} WHERE id = {:id}`, dbx.Params{"k": kind, "id": feed.ID}); err != nil {
			return nil, err
		}
		if err := BackfillMediaState(app, feed.ID, g.now()); err != nil {
			return nil, err
		}
		g.logger().Info("Feed kind detected", "feed_id", feed.ID, "kind", kind)
	}
	if kind == "channel" && result.ArtworkURL == "" && storedArt == "" && g.Probes != nil {
		if _, tried := g.channelTried.LoadOrStore(feed.ID, true); !tried {
			if info := g.Probes.Channel(ctx, feed.FeedURL); info != nil && info.ArtworkURL != "" {
				if err := exec(app, `UPDATE feeds SET artwork_url = {:a} WHERE id = {:id}`, dbx.Params{"a": info.ArtworkURL, "id": feed.ID}); err != nil {
					return nil, err
				}
				if info.Description != "" {
					if err := exec(app, `UPDATE feeds SET description = {:d} WHERE id = {:id} AND description = ''`, dbx.Params{"d": info.Description, "id": feed.ID}); err != nil {
						return nil, err
					}
				}
			}
		}
	}
	if kind != "channel" || len(result.Entries) == 0 {
		return result.Entries, nil
	}
	if feeds.IsPlaylistFeedURL(feed.FeedURL) {
		for i := range result.Entries {
			if result.Entries[i].MediaMeta == nil {
				result.Entries[i].MediaMeta = &feeds.MediaMeta{}
			}
			result.Entries[i].MediaMeta.Pos = i + 1
		}
	}

	known, err := knownHashes(app, feed.ID, result.Entries)
	if err != nil {
		return nil, err
	}
	rules := feeds.ReadRules(app, feed.ID)
	return ProbeChannelEntries(ctx, result.Entries, known, ProbeOpts{AllowShorts: rules.AllowShorts, IsFirstFetch: IsFirstFetch(app, feed.ID)}, g.Probes), nil
}

func knownHashes(app core.App, feedID string, entries []feeds.NewEntry) (map[string]bool, error) {
	hashes := make([]string, len(entries))
	for i, e := range entries {
		hashes[i] = e.Hash
	}
	known := map[string]bool{}
	for _, chunk := range chunks(hashes, 400) {
		p := dbx.Params{"f": feedID}
		var found []string
		if err := app.DB().NewQuery(`SELECT hash FROM entries WHERE feed_id = {:f} AND hash IN (` + inList("h", chunk, p) + `)`).Bind(p).Column(&found); err != nil {
			return nil, err
		}
		for _, h := range found {
			known[h] = true
		}
	}
	return known, nil
}

// BackfillMediaState gives every entry of a feed that just became a show or channel a media_state and an arrival
// time. It only touches rows with no media_state. Entries the feed's
// article days stored as removed (podcast episodes are hidden from article feeds) come back first: in a show they
// are the episodes.
func BackfillMediaState(app core.App, feedID string, now time.Time) error {
	p := dbx.Params{"f": feedID, "since": feedkit.ToISO(now.Add(-14 * 24 * time.Hour))}
	const where = ` WHERE feed_id = {:f} AND media_state = ''`
	steps := []string{
		`UPDATE entries SET status = 'unread'` + where + ` AND status = 'removed'`,
		`UPDATE entries SET media_state = 'played'` + where + ` AND (status = 'read' OR EXISTS (SELECT 1 FROM enclosures en WHERE en.entry_id = entries.id AND en.media_progression >= 0.95))`,
		`UPDATE entries SET media_state = 'new'` + where + ` AND status = 'unread' AND published_at >= {:since}`,
		`UPDATE entries SET media_state = 'library'` + where,
		// created_at is "YYYY-MM-DD HH:MM:SS" in UTC.
		`UPDATE entries SET arrived_at = CAST(strftime('%s', created_at) AS INTEGER) * 1000 WHERE arrived_at = 0 AND feed_id = {:f}`,
	}
	for _, s := range steps {
		if err := exec(app, s, p); err != nil {
			return err
		}
	}
	return nil
}

// ProbeOpts are the settings of one probe pass.
type ProbeOpts struct {
	AllowShorts  bool
	IsFirstFetch bool
	// Cap is the most entries probed (MaxProbesPerFetch when 0); ignored on the first fetch.
	Cap int
}

// ProbeChannelEntries probes the new entries of a channel (newest first, at most Cap, one at a time; the HTTP layer
// paces them) and records the result on each: a Short the channel does not allow becomes removed with left_out short,
// a live stream or premiere gets media_meta.live, and the watch page's length becomes the duration. Failures are soft:
// the entry stays an ordinary video. It returns the entries to store. Entries beyond the cap are left out and probed
// on a later refresh, except on the first fetch, where the whole feed is probed so no Short slips into the backlog.
// A cancelled context leaves the rest for the next refresh.
func ProbeChannelEntries(ctx context.Context, entries []feeds.NewEntry, known map[string]bool, o ProbeOpts, probes Probes) []feeds.NewEntry {
	limit := o.Cap
	if limit <= 0 {
		limit = MaxProbesPerFetch
	}
	var fresh []int
	for i, e := range entries {
		if !known[e.Hash] && e.MediaMeta != nil && e.MediaMeta.VideoID != "" {
			fresh = append(fresh, i)
		}
	}
	sort.SliceStable(fresh, func(a, b int) bool {
		return publishedMs(entries[fresh[a]].PublishedAt) > publishedMs(entries[fresh[b]].PublishedAt)
	})
	probed := 0
	deferred := map[int]bool{}
	for _, i := range fresh {
		e := &entries[i]
		// Out of time: leave the rest for the next refresh.
		if ctx.Err() != nil || (!o.IsFirstFetch && probed >= limit) {
			deferred[i] = true
			continue
		}
		probed++
		id := e.MediaMeta.VideoID
		if !o.AllowShorts {
			if short, ok := probes.Short(ctx, id); ok && short {
				e.Removed = true
				m := *e.MediaMeta
				m.Short, m.LeftOut = true, "short"
				e.MediaMeta = &m
				continue
			}
		}
		info := probes.Watch(ctx, id)
		if info == nil {
			continue
		}
		if info.Duration > 0 {
			e.Duration = info.Duration
		}
		if info.Live != "" {
			m := *e.MediaMeta
			m.Live = info.Live
			e.MediaMeta = &m
		}
	}
	out := make([]feeds.NewEntry, 0, len(entries))
	for i, e := range entries {
		if !deferred[i] {
			out = append(out, e)
		}
	}
	return out
}

// --- Arrival --------------------------------------------------------------------------------------------------------

// PlanArrivals implements feeds.MediaIngester: the arrival rule for each fresh entry, keyed by hash.
func (g *Ingester) PlanArrivals(app core.App, feed *feeds.Feed, fresh []feeds.NewEntry) (map[string]feeds.Arrival, error) {
	kind := feedKind(app, feed)
	if kind != "show" && kind != "channel" {
		return nil, nil
	}
	rules := feeds.ReadRules(app, feed.ID)
	items := make([]ArrivalItem, len(fresh))
	for i, e := range fresh {
		items[i] = ArrivalItem{Published: publishedMs(e.PublishedAt), Held: e.MediaMeta != nil && e.MediaMeta.Live != "", Removed: e.Removed}
	}
	plans := PlanArrivals(items, ArrivalOpts{Arrival: rules.Arrival, IsFirstFetch: IsFirstFetch(app, feed.ID), Start: startOf(app, feed.ID), Kind: kind, NowMs: time.Now().UnixMilli()})
	out := make(map[string]feeds.Arrival, len(fresh))
	for i, e := range fresh {
		out[e.Hash] = feeds.Arrival{State: plans[i].State, Queue: plans[i].Queue}
	}
	return out, nil
}

// AfterInsert implements feeds.MediaIngester: arrivals for Up next or Watch later go on the end in the feed's play
// order, and the first-fetch choice is spent once a new feed has stored its first entries.
func (g *Ingester) AfterInsert(app core.App, feed *feeds.Feed, stored []feeds.StoredEntry) error {
	kind := feedKind(app, feed)
	rules := feeds.ReadRules(app, feed.ID)
	var queued []feeds.StoredEntry
	for _, s := range stored {
		if s.Arrival.Queue != "" {
			queued = append(queued, s)
		}
	}
	sort.SliceStable(queued, func(i, j int) bool {
		if rules.PlayOrder == "oldest" {
			return queued[i].PublishedAt.Before(queued[j].PublishedAt)
		}
		return queued[i].PublishedAt.After(queued[j].PublishedAt)
	})
	itemKind := "video"
	if kind == "show" {
		itemKind = "episode"
	}
	for _, s := range queued {
		if err := AddEntryToQueue(app, feed.UserID, QueueFor(kind), itemKind, s.ID, "last"); err != nil {
			return err
		}
	}
	g.warmArt(feed, kind, stored)
	if len(stored) > 0 && IsFirstFetch(app, feed.ID) {
		return exec(app, `UPDATE feed_media SET start = 'none' WHERE feed_id = {:f}`, dbx.Params{"f": feed.ID})
	}
	return nil
}

// warmArt builds the sized pictures a new entry's first view asks for (a video's tile; the feed's own artwork the first
// time it has entries) in one background goroutine, so a refresh does not wait for it.
func (g *Ingester) warmArt(feed *feeds.Feed, kind string, stored []feeds.StoredEntry) {
	if g.WarmArt == nil || len(stored) == 0 || (kind != "show" && kind != "channel") {
		return
	}
	ids := make([]string, 0, len(stored))
	for _, s := range stored {
		ids = append(ids, s.ID)
	}
	user, feedID := feed.UserID, feed.ID
	go func() {
		// Best effort: the app may be shutting down under it (its database gone), which must not take the process down.
		defer func() { _ = recover() }()
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		g.WarmArt(ctx, user, "feed", feedID, 64, 128, 256)
		if kind != "channel" {
			return
		}
		for _, id := range ids {
			if ctx.Err() != nil {
				return
			}
			g.WarmArt(ctx, user, "entry", id, 512)
		}
	}()
}

// FillStored implements feeds.MediaIngester: duration and media_meta on a stored show or channel entry that predates
// them.
func (g *Ingester) FillStored(app core.App, entryID string, existingDuration int, existingMeta string, entry feeds.NewEntry) error {
	meta := strings.TrimSpace(existingMeta)
	wantDuration := existingDuration == 0 && entry.Duration > 0
	wantMeta := (meta == "" || meta == "{}" || meta == "null") && !entry.MediaMeta.IsEmpty()
	// A video stored before the feed's channel id was read gets it now (a playlist's tiles name the real channel).
	wantChannel := !wantMeta && entry.MediaMeta != nil && entry.MediaMeta.ChannelID != "" && !strings.Contains(meta, `"channel_id"`)
	if !wantDuration && !wantMeta && !wantChannel {
		return nil
	}
	duration, metaOut := existingDuration, existingMeta
	if wantChannel {
		stored := map[string]any{}
		if meta != "" && meta != "null" {
			_ = json.Unmarshal([]byte(meta), &stored)
		}
		stored["channel_id"] = entry.MediaMeta.ChannelID
		b, _ := json.Marshal(stored)
		metaOut = string(b)
	}
	if wantDuration {
		duration = entry.Duration
	}
	if wantMeta {
		b, _ := json.Marshal(entry.MediaMeta)
		metaOut = string(b)
	}
	if metaOut == "" {
		metaOut = "{}"
	}
	return exec(app, `UPDATE entries SET duration = {:d}, media_meta = {:m} WHERE id = {:id}`, dbx.Params{"d": duration, "m": metaOut, "id": entryID})
}

// --- Held entries ---------------------------------------------------------------------------------------------------

// Reprobe implements feeds.MediaIngester: held entries (live streams, premieres) are probed again on each refresh;
// once one is an ordinary video with a length, the arrival rule applies. At most MaxProbesPerFetch per refresh.
func (g *Ingester) Reprobe(ctx context.Context, app core.App, feed *feeds.Feed) error {
	_, err := g.ReprobeHeld(ctx, app, feed, MaxProbesPerFetch)
	return err
}

// ReprobeHeld is Reprobe with a cap; it returns how many entries were released.
func (g *Ingester) ReprobeHeld(ctx context.Context, app core.App, feed *feeds.Feed, limit int) (int, error) {
	var rows []dbx.NullStringMap
	err := app.DB().NewQuery(`SELECT id, media_meta, arrived_at FROM entries WHERE feed_id = {:f} AND user_id = {:u} AND media_state = 'held'
		ORDER BY COALESCE(json_extract(media_meta, '$.probed_at'), 0) ASC, rowid ASC LIMIT {:n}`).
		Bind(dbx.Params{"f": feed.ID, "u": feed.UserID, "n": limit}).All(&rows)
	if err != nil || len(rows) == 0 {
		return 0, err
	}
	rules := feeds.ReadRules(app, feed.ID)
	kind := "channel"
	if feed.Kind == "show" {
		kind = "show"
	}
	nowMs := g.now().UnixMilli()
	released := 0
	for _, row := range rows {
		if ctx.Err() != nil {
			break
		}
		id := row["id"].String
		var meta feeds.MediaMeta
		_ = json.Unmarshal([]byte(row["media_meta"].String), &meta)
		arrived := int64(0)
		if f, ok := parseInt(row["arrived_at"].String); ok {
			arrived = f
		}
		giveUp := func() error {
			m := meta
			m.LeftOut = "live"
			b, _ := json.Marshal(m)
			return exec(app, `UPDATE entries SET status = 'removed', media_state = 'skipped', media_meta = {:m}, changed_at = {:now} WHERE id = {:id}`,
				dbx.Params{"m": string(b), "now": feedkit.SQLTime(g.now()), "id": id})
		}
		tooOld := arrived > 0 && nowMs-arrived > HeldGiveUpDays*dayMs
		if meta.VideoID == "" {
			if tooOld {
				if err := giveUp(); err != nil {
					return released, err
				}
			}
			continue
		}
		info := g.Probes.Watch(ctx, meta.VideoID)
		if (info != nil && info.Unavailable) || tooOld {
			if err := giveUp(); err != nil {
				return released, err
			}
			continue
		}
		if info == nil {
			m := meta
			m.ProbedAt = nowMs
			b, _ := json.Marshal(m)
			if err := exec(app, `UPDATE entries SET media_meta = {:m} WHERE id = {:id}`, dbx.Params{"m": string(b), "id": id}); err != nil {
				return released, err
			}
			continue
		}
		if info.Live != "" || info.Duration <= 0 {
			m := meta
			m.Live, m.ProbedAt = info.Live, nowMs
			b, _ := json.Marshal(m)
			if err := exec(app, `UPDATE entries SET media_meta = {:m} WHERE id = {:id}`, dbx.Params{"m": string(b), "id": id}); err != nil {
				return released, err
			}
			continue
		}
		rest := meta
		rest.Live, rest.ProbedAt = "", 0
		plan := PlanArrivals([]ArrivalItem{{}}, ArrivalOpts{Arrival: rules.Arrival, Start: "none", Kind: kind})[0]
		b, _ := json.Marshal(rest)
		itemKind := "video"
		if kind == "show" {
			itemKind = "episode"
		}
		err := app.RunInTransaction(func(tx core.App) error {
			if err := exec(tx, `UPDATE entries SET media_state = {:s}, duration = {:d}, media_meta = {:m}, arrived_at = {:a}, changed_at = {:now} WHERE id = {:id}`,
				dbx.Params{"s": plan.State, "d": info.Duration, "m": string(b), "a": nowMs, "now": feedkit.SQLTime(g.now()), "id": id}); err != nil {
				return err
			}
			if plan.Queue != "" {
				return AddEntryToQueue(tx, feed.UserID, plan.Queue, itemKind, id, "last")
			}
			return nil
		})
		if err != nil {
			return released, err
		}
		released++
	}
	return released, nil
}

// --- The 14-day sweep -----------------------------------------------------------------------------------------------

// SweepCandidate is an entry the sweep looks at.
type SweepCandidate struct {
	ID         string
	UserID     string
	MediaState string
	ArrivedAt  int64
	// Published is milliseconds since the epoch (0 when unknown); Channel says the entry is a video.
	Published int64
	Channel   bool
}

// UserEntries are one user's entry ids.
type UserEntries struct {
	UserID string
	IDs    []string
}

// SelectSweep picks the entries still New 14 days after they arrived, and a video that was published more than 14 days
// before it arrived (New is for what is new: whichever way an old video got in, the next sweep moves it out), grouped by
// user in the order first seen.
func SelectSweep(rows []SweepCandidate, nowMs int64) []UserEntries {
	cutoff := nowMs - SweepDays*dayMs
	var out []UserEntries
	at := map[string]int{}
	for _, r := range rows {
		if r.MediaState != "new" || r.ArrivedAt <= 0 {
			continue
		}
		oldVideo := r.Channel && r.Published > 0 && r.ArrivedAt-r.Published > SweepDays*dayMs
		if r.ArrivedAt >= cutoff && !oldVideo {
			continue
		}
		i, ok := at[r.UserID]
		if !ok {
			i = len(out)
			at[r.UserID] = i
			out = append(out, UserEntries{UserID: r.UserID})
		}
		out[i].IDs = append(out[i].IDs, r.ID)
	}
	return out
}

// Sweep implements feeds.MediaIngester: it moves stale New entries to the library and writes one media_sweeps row per
// user, for Undo. It returns how many were moved.
func (g *Ingester) Sweep(app core.App, now time.Time) (int, error) {
	var rows []dbx.NullStringMap
	err := app.DB().NewQuery(`SELECT e.id, e.user_id, e.media_state, e.arrived_at, e.published_at, f.kind FROM entries e JOIN feeds f ON f.id = e.feed_id
		WHERE e.media_state = 'new' AND f.kind IN ('show','channel') AND e.arrived_at > 0 ORDER BY e.rowid`).All(&rows)
	if err != nil {
		return 0, err
	}
	cands := make([]SweepCandidate, len(rows))
	for i, r := range rows {
		a, _ := parseInt(r["arrived_at"].String)
		cands[i] = SweepCandidate{ID: r["id"].String, UserID: r["user_id"].String, MediaState: r["media_state"].String, ArrivedAt: a, Published: publishedMs(r["published_at"].String), Channel: r["kind"].String == "channel"}
	}
	groups := SelectSweep(cands, now.UnixMilli())
	if len(groups) == 0 {
		return 0, nil
	}
	total := 0
	err = app.RunInTransaction(func(tx core.App) error {
		col, err := tx.FindCollectionByNameOrId("media_sweeps")
		if err != nil {
			return err
		}
		for _, grp := range groups {
			for _, chunk := range chunks(grp.IDs, 400) {
				p := dbx.Params{"u": grp.UserID, "now": feedkit.SQLTime(now)}
				if err := exec(tx, `UPDATE entries SET media_state = 'library', changed_at = {:now} WHERE user_id = {:u} AND id IN (`+inList("i", chunk, p)+`)`, p); err != nil {
					return err
				}
			}
			ids, _ := json.Marshal(grp.IDs)
			rec := core.NewRecord(col)
			rec.Set("user_id", grp.UserID)
			rec.Set("at", now.UnixMilli())
			rec.Set("entry_ids", types.JSONRaw(ids))
			rec.Set("undone", false)
			if err := tx.Save(rec); err != nil {
				return err
			}
			total += len(grp.IDs)
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return total, nil
}

func parseInt(s string) (int64, bool) {
	f, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil {
		return 0, false
	}
	return int64(f), true
}

func parseFloat(s string) (float64, bool) {
	f, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	return f, err == nil
}

func nowMillis() int64 { return time.Now().UnixMilli() }
