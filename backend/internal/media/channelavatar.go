// @file channelavatar.go
// @description GET /v1/youtube-avatar/{channelId}: the picture of a YouTube channel the user may not follow, for the tiles of a followed playlist (its videos come from other channels). Read from the channel page through the probes, kept in memory for a day, failing soft with an empty `avatar`.
package media

import (
	"context"
	"net/http"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/jessevl/frameer/go/apierr"

	"lighthouse/internal/feeds"
	"lighthouse/internal/outside"
)

// AvatarCacheTTL is how long a channel's picture is kept.
const AvatarCacheTTL = 24 * time.Hour

// ChannelAvatars looks up and caches channel pictures.
type ChannelAvatars struct {
	Probes Probes
	Now    func() time.Time
	cache  outside.Cache[string]
	once   sync.Once
}

// Avatar is the channel's picture address, or "" when it could not be read.
func (c *ChannelAvatars) Avatar(ctx context.Context, channelID string) string {
	if c == nil || c.Probes == nil || !feeds.IsChannelID(channelID) {
		return ""
	}
	c.once.Do(func() { c.cache.TTL, c.cache.Max, c.cache.Now = AvatarCacheTTL, 500, c.Now })
	art, _ := c.cache.Do(channelID, func() (string, error) {
		if info := c.Probes.Channel(ctx, feeds.ChannelFeedURL(channelID)); info != nil {
			return info.ArtworkURL, nil
		}
		return "", nil
	})
	return art
}

// GET /v1/youtube-avatar/:channelId -> { avatar }
func (r *Routes) channelAvatar(e *core.RequestEvent) error {
	id := e.Request.PathValue("channelId")
	if !feeds.IsChannelID(id) {
		return apierr.BadRequest(e, "channelId is not a channel id")
	}
	e.Response.Header().Set("Cache-Control", "private, max-age=3600")
	return e.JSON(http.StatusOK, map[string]string{"avatar": r.Avatars.Avatar(e.Request.Context(), id)})
}
