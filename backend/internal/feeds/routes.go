// @file routes.go
// @description The /v1 routes of feeds, folders, entries, icons, OPML, search and resolve: registration, the handler wrapper that turns httperr errors into {error_message} bodies, and JSON body reading. The handlers are in routes_*.go.
// Used by: internal/server (RegisterRoutes on the /v1 group, after the signed-in-user middleware).
//
// Every handler reads the user from e.Auth (the group's middleware admits only users records) and scopes each query
// by it; a row of another user is a 404. Ids are strings, and a body that does
// not decode is a 400.
package feeds

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"

	"lighthouse/internal/httperr"
)

// RegisterRoutes adds the feed routes to the /v1 group.
func (s *Service) RegisterRoutes(g *router.RouterGroup[*core.RequestEvent]) {
	// Folders
	g.GET("/categories", api(s.listCategories))
	g.POST("/categories", api(s.createCategory))
	g.PUT("/categories/order", api(s.orderCategories))
	g.PUT("/categories/{id}", api(s.updateCategory))
	g.DELETE("/categories/{id}", api(s.deleteCategory))
	g.PUT("/categories/{id}/mark-all-as-read", api(s.markCategoryRead))
	g.GET("/categories/{id}/entries", api(s.categoryEntries))

	// Feeds. The literal paths (counters, refresh, content-fetch-policy) win over {id} in Go's router.
	g.GET("/feeds", api(s.listFeeds))
	g.GET("/feeds/counters", api(s.feedCounters))
	g.PUT("/feeds/refresh", api(s.refreshAll))
	g.PUT("/feeds/content-fetch-policy", api(s.setFetchPolicy))
	g.POST("/discover", api(s.discover))
	g.POST("/feeds", api(s.createFeed))
	g.GET("/feeds/{id}", api(s.getFeed))
	g.PUT("/feeds/{id}", api(s.updateFeed))
	g.DELETE("/feeds/{id}", api(s.deleteFeed))
	g.PUT("/feeds/{id}/refresh", api(s.refreshFeed))
	g.PUT("/feeds/{id}/mark-all-as-read", api(s.markFeedRead))
	g.GET("/feeds/{id}/icon", api(s.feedIcon))
	g.GET("/feeds/{id}/stats", api(s.feedStats))
	g.GET("/feeds/{id}/entries", api(s.feedEntries))
	g.GET("/icons/{id}", api(s.getIcon))

	// Entries
	g.GET("/entries", api(s.listEntries))
	g.GET("/entries/progress", api(s.listProgress))
	g.PUT("/entries/{id}/progress", api(s.putProgress))
	g.GET("/entries/{id}", api(s.getEntry))
	g.PUT("/entries", api(s.bulkStatus))
	g.PUT("/entries/{id}/bookmark", api(s.bookmark))
	g.POST("/save", api(s.saveLink))
	g.POST("/youtube/open", api(s.openVideo))
	g.GET("/entries/{id}/fetch-content", api(s.fetchContent))
	g.GET("/entries/{id}/chapters", api(s.chapters))
	g.GET("/entries/{id}/transcript", api(s.transcript))
	g.GET("/entries/{id}/highlights", api(s.listEntryHighlights))
	g.POST("/entries/{id}/highlights", api(s.addEntryHighlight))
	g.PUT("/entries/{id}/highlights/{hid}", api(s.updateEntryHighlight))
	g.DELETE("/entries/{id}/highlights/{hid}", api(s.deleteEntryHighlight))
	g.GET("/highlights", api(s.listAllHighlights))

	// Mute rules
	g.GET("/mute-rules", api(s.listMuteRules))
	g.POST("/mute-rules", api(s.createMuteRule))
	g.DELETE("/mute-rules/{id}", api(s.deleteMuteRule))

	// Saved views
	g.GET("/views", api(s.listViews))
	g.POST("/views", api(s.createView))
	g.PUT("/views/order", api(s.orderViews))
	g.PUT("/views/{id}", api(s.updateView))
	g.DELETE("/views/{id}", api(s.deleteView))

	// OPML, search and the Add sheet
	g.GET("/export", api(s.exportOPML))
	g.POST("/import", api(s.importOPML))
	g.GET("/search/youtube", api(s.searchYouTube))
	g.GET("/search/reddit", api(s.searchReddit))
	g.POST("/resolve", api(s.resolve))
	g.GET("/podcasts/search", api(s.podcastSearch))
	g.GET("/podcasts/top", api(s.podcastTop))
}

type handlerFunc func(e *core.RequestEvent) error

// api wraps a handler: an httperr error becomes {error_message} with its status; anything else is left to the
// group's middleware (a logged 500).
func api(fn handlerFunc) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		err := fn(e)
		if err == nil {
			return nil
		}
		if he, ok := httperr.As(err); ok {
			return jsonError(e, he.Status, he.Message)
		}
		return err
	}
}

func jsonError(e *core.RequestEvent, status int, message string) error {
	return e.JSON(status, map[string]string{"error_message": message})
}

func userID(e *core.RequestEvent) string { return e.Auth.Id }

const maxBody = 1 << 20

// readJSON decodes the request body into v; a missing or malformed body is a 400.
func readJSON(e *core.RequestEvent, v any, limit int64) error {
	if limit <= 0 {
		limit = maxBody
	}
	dec := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, limit))
	if err := dec.Decode(v); err != nil {
		if errors.Is(err, io.EOF) {
			return httperr.BadRequest("A JSON body is required")
		}
		return httperr.BadRequest("Invalid JSON body")
	}
	return nil
}

// stringID reads an id from a decoded JSON value: a string, or a number written as text (older clients).
func stringID(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case float64:
		return jsonNumberString(t)
	}
	return ""
}

func jsonNumberString(f float64) string {
	b, _ := json.Marshal(f)
	return string(b)
}
