// @file routes_transcript.go
// @description GET /v1/entries/:id/transcript: the episode's transcript as timed segments. The `podcast:transcript` link stored at ingest (media_meta.transcript_url) is fetched through netguard (name and every resolved address checked, 8 s, 4 MB cap), parsed by feedkit.ParseTranscript (VTT, SRT, JSON, HTML) and kept in memory for six hours (at most 200 transcripts; a transcript is too big to store in media_meta, which every entry list carries). An entry without a link, a failed fetch or an unreadable file answers `{"segments": []}`; another user's entry is a 404.
// Used by: RegisterRoutes.
package feeds

import (
	"context"
	"net/http"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/httperr"
	"lighthouse/internal/netguard"
)

const (
	transcriptTTL   = 6 * time.Hour
	transcriptMax   = 200
	transcriptBytes = 4 << 20
)

type cachedTranscript struct {
	at       time.Time
	segments []feedkit.Segment
}

var (
	transcriptMu    sync.Mutex
	transcriptCache = map[string]cachedTranscript{}
)

func cachedSegments(key string) ([]feedkit.Segment, bool) {
	transcriptMu.Lock()
	defer transcriptMu.Unlock()
	c, ok := transcriptCache[key]
	if !ok || time.Since(c.at) > transcriptTTL {
		delete(transcriptCache, key)
		return nil, false
	}
	return c.segments, true
}

func keepSegments(key string, segs []feedkit.Segment) {
	transcriptMu.Lock()
	defer transcriptMu.Unlock()
	if len(transcriptCache) >= transcriptMax {
		oldest, when := "", time.Now()
		for k, c := range transcriptCache {
			if c.at.Before(when) {
				oldest, when = k, c.at
			}
		}
		delete(transcriptCache, oldest)
	}
	transcriptCache[key] = cachedTranscript{at: time.Now(), segments: segs}
}

func (s *Service) transcript(e *core.RequestEvent) error {
	uid, id := userID(e), e.Request.PathValue("id")
	var raw string
	if err := s.App.DB().NewQuery(`SELECT media_meta FROM entries WHERE id = {:id} AND user_id = {:u}`).Bind(dbx.Params{"id": id, "u": uid}).Row(&raw); err != nil {
		return httperr.NotFound("Entry not found")
	}
	reply := func(segs []feedkit.Segment) error {
		e.Response.Header().Set("Cache-Control", "private, max-age=3600")
		return e.JSON(http.StatusOK, map[string]any{"segments": segs})
	}
	meta := parseJSONObject(raw)
	link, _ := meta["transcript_url"].(string)
	if link == "" {
		return reply([]feedkit.Segment{})
	}
	key := uid + ":" + id
	if segs, ok := cachedSegments(key); ok {
		return reply(segs)
	}
	if err := s.HTTP.ValidateFeedURL(link); err != nil {
		s.Log.Debug("Transcript fetch failed", "entry_id", id, "error", err)
		return reply([]feedkit.Segment{})
	}
	res, err := s.HTTP.SafeFetch(context.WithoutCancel(e.Request.Context()), link, netguard.Request{
		Headers: map[string]string{"User-Agent": netguard.BrowserUserAgent, "Accept": "text/vtt, application/x-subrip, application/json, text/html, */*"}, Timeout: 8 * time.Second,
	})
	if err != nil {
		s.Log.Debug("Transcript fetch failed", "entry_id", id, "error", err)
		return reply([]feedkit.Segment{})
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return reply([]feedkit.Segment{})
	}
	body, err := netguard.ReadCapped(res, transcriptBytes)
	if err != nil {
		return reply([]feedkit.Segment{})
	}
	kind, _ := meta["transcript_type"].(string)
	segs := feedkit.ParseTranscript(kind, body)
	keepSegments(key, segs)
	return reply(segs)
}
