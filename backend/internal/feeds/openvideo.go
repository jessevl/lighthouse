// @file openvideo.go
// @description Watching a video found by search without following anything. POST /v1/youtube/open stores the video as an entry of a quiet source for its channel (source_type "opened": a disabled channel-kind feed on the channel's own feed address, library state, never refreshed, hidden from the pane and the channel list), so progress, resume across devices, Watch later and History work as for any video. Following the channel later (POST /v1/feeds with that address) turns the quiet source into the followed channel and keeps the videos already opened; the video keeps the hash its feed entry would have, so it is not stored twice.
// Used by: RegisterRoutes.
package feeds

import (
	"net/http"
	"regexp"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/httperr"
)

// OpenedSource is the source_type of the quiet feed behind videos opened from search.
const OpenedSource = "opened"

var openVideoIDRe = regexp.MustCompile(`^[\w-]{11}$`)

// openedFeed finds or makes the quiet source of a channel; it returns the feed id.
func (s *Service) openedFeed(uid, channelID, title, artwork string) (string, error) {
	feedURL := ChannelFeedURL(channelID)
	var id string
	if err := s.App.DB().NewQuery(`SELECT id FROM feeds WHERE user_id = {:u} AND feed_url = {:f}`).Bind(dbx.Params{"u": uid, "f": feedURL}).Row(&id); err == nil && id != "" {
		return id, nil
	}
	folder, err := DefaultFolderID(s.App, uid)
	if err != nil {
		return "", err
	}
	col, err := s.App.FindCollectionByNameOrId("feeds")
	if err != nil {
		return "", err
	}
	rec := core.NewRecord(col)
	rec.Set("user_id", uid)
	rec.Set("category_id", folder)
	rec.Set("source_type", OpenedSource)
	rec.Set("source_config", types.JSONRaw([]byte("{}")))
	rec.Set("feed_url", feedURL)
	rec.Set("site_url", "https://www.youtube.com/channel/"+channelID)
	rec.Set("title", title)
	rec.Set("kind", "channel")
	rec.Set("disabled", true)
	rec.Set("content_fetch_policy", "rss_only")
	rec.Set("content_source", "site")
	if strings.HasPrefix(artwork, "https://") && len(artwork) < 600 {
		rec.Set("artwork_url", artwork)
	}
	rec.Set("created_at", feedkit.SQLNow())
	if err := s.App.Save(rec); err != nil {
		return "", err
	}
	return rec.Id, nil
}

func (s *Service) openVideo(e *core.RequestEvent) error {
	uid := userID(e)
	var body struct {
		VideoID      string `json:"video_id"`
		Title        string `json:"title"`
		ChannelID    string `json:"channel_id"`
		ChannelTitle string `json:"channel_title"`
		Avatar       string `json:"avatar"`
		Thumbnail    string `json:"thumbnail"`
		Duration     int    `json:"duration"`
	}
	if err := readJSON(e, &body, 0); err != nil {
		return err
	}
	if !openVideoIDRe.MatchString(body.VideoID) {
		return httperr.BadRequest("video_id is not a video id")
	}
	if !IsChannelID(body.ChannelID) {
		return httperr.BadRequest("channel_id is not a channel id")
	}
	title := strings.TrimSpace(body.Title)
	if title == "" || len(title) > 500 {
		return httperr.BadRequest("title is required")
	}
	chTitle := strings.TrimSpace(body.ChannelTitle)
	if chTitle == "" {
		chTitle = body.ChannelID
	}
	if len(chTitle) > 200 {
		chTitle = chTitle[:200]
	}
	feedID, err := s.openedFeed(uid, body.ChannelID, chTitle, body.Avatar)
	if err != nil {
		return err
	}
	link := "https://www.youtube.com/watch?v=" + body.VideoID
	hash := feedkit.ContentHash(link)
	var id string
	if err := s.App.DB().NewQuery(`SELECT id FROM entries WHERE feed_id = {:f} AND hash = {:h}`).Bind(dbx.Params{"f": feedID, "h": hash}).Row(&id); err != nil || id == "" {
		col, err := s.App.FindCollectionByNameOrId("entries")
		if err != nil {
			return err
		}
		image := "https://i.ytimg.com/vi/" + body.VideoID + "/hqdefault.jpg"
		if strings.HasPrefix(body.Thumbnail, "https://i.ytimg.com/") && len(body.Thumbnail) < 600 {
			image = body.Thumbnail
		}
		now := time.Now()
		rec := core.NewRecord(col)
		rec.Set("user_id", uid)
		rec.Set("feed_id", feedID)
		rec.Set("hash", hash)
		rec.Set("title", title)
		rec.Set("url", link)
		rec.Set("author", chTitle)
		rec.Set("content", "")
		rec.Set("image_url", image)
		rec.Set("published_at", feedkit.ToISO(now))
		rec.Set("status", "unread")
		rec.Set("media_state", "library")
		rec.Set("duration", max(0, body.Duration))
		rec.Set("tags", types.JSONRaw([]byte("[]")))
		rec.Set("media_meta", types.JSONRaw([]byte(`{"video_id":"`+body.VideoID+`"}`)))
		rec.Set("created_at", feedkit.SQLTime(now))
		rec.Set("changed_at", feedkit.SQLTime(now))
		if err := s.App.Save(rec); err != nil {
			return err
		}
		id = rec.Id
	}
	row, err := s.ownEntryRow(uid, id)
	if err != nil {
		return err
	}
	encl, err := enclosuresFor(s.App, []string{id})
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, formatEntry(row, encl[id]))
}

// adoptOpenedFeed turns the quiet source of a channel into a followed feed when the user follows its address: it is
// enabled and due now, and the call returns its id; "" when there is no quiet source.
func (s *Service) adoptOpenedFeed(uid, feedURL string) (string, error) {
	var id string
	if err := s.App.DB().NewQuery(`SELECT id FROM feeds WHERE user_id = {:u} AND feed_url = {:f} AND source_type = {:t}`).Bind(dbx.Params{"u": uid, "f": feedURL, "t": OpenedSource}).Row(&id); err != nil || id == "" {
		return "", nil
	}
	if _, err := exec(s.App, `UPDATE feeds SET source_type = 'rss', disabled = 0, next_check_at = '', checked_at = '' WHERE id = {:id}`, dbx.Params{"id": id}); err != nil {
		return "", err
	}
	return id, nil
}
