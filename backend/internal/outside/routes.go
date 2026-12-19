// @file routes.go
// @description GET /v1/comments/hn/{id} and GET /v1/comments/reddit/{subreddit}/{postId}: the discussion of a story, fetched by the server from Hacker News (Algolia) and Reddit.
// Used by: internal/server (registers them on the /v1 group).
//
// Both need a signed-in user like every /v1 route; the path parts are validated before they reach an outside URL, and
// the host is fixed, so a caller cannot make the server fetch anything else. Not found upstream is 404, any other
// upstream failure is 502 (the app shows "Failed to load comments" and tries again when the story is reopened).
package outside

import (
	"errors"
	"net/http"
	"regexp"
	"strconv"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/jessevl/frameer/go/apierr"
)

var (
	subredditRe = regexp.MustCompile(`^[A-Za-z0-9_]{1,50}$`)
	redditIDRe  = regexp.MustCompile(`^[A-Za-z0-9]{1,16}$`)
)

// Routes serves the comment routes.
type Routes struct {
	Comments   *Comments
	Dictionary *Dictionary
}

// Register adds the routes to the /v1 group.
func (r *Routes) Register(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/comments/hn/{id}", r.hn)
	g.GET("/comments/reddit/{subreddit}/{postId}", r.reddit)
	if r.Dictionary != nil {
		g.GET("/dictionary/{lang}/{word}", r.define)
	}
}

func fail(e *core.RequestEvent, err error, what string) error {
	if errors.Is(err, ErrNotFound) {
		return apierr.NotFound(e, "Thread not found")
	}
	e.App.Logger().Warn("outside request failed", "service", what, "error", err)
	return apierr.Write(e, http.StatusBadGateway, what+" is not reachable right now")
}

func (r *Routes) hn(e *core.RequestEvent) error {
	id, err := strconv.ParseInt(e.Request.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return apierr.BadRequest(e, "Invalid item id")
	}
	t, err := r.Comments.HN(e.Request.Context(), id)
	if err != nil {
		return fail(e, err, "Hacker News")
	}
	return e.JSON(http.StatusOK, t)
}

func (r *Routes) reddit(e *core.RequestEvent) error {
	sub, post := e.Request.PathValue("subreddit"), e.Request.PathValue("postId")
	if !subredditRe.MatchString(sub) || !redditIDRe.MatchString(post) {
		return apierr.BadRequest(e, "Invalid subreddit or post id")
	}
	t, err := r.Comments.Reddit(e.Request.Context(), sub, post)
	if err != nil {
		return fail(e, err, "Reddit")
	}
	return e.JSON(http.StatusOK, t)
}

// define answers GET /v1/dictionary/:lang/:word: 404 when Wiktionary has no entry (the app says "No entry for ..."), 502 when it cannot be reached.
func (r *Routes) define(e *core.RequestEvent) error {
	lang, word := NormalizeLang(e.Request.PathValue("lang")), CleanWord(e.Request.PathValue("word"))
	if lang == "" || word == "" {
		return apierr.BadRequest(e, "Invalid language or word")
	}
	entry, err := r.Dictionary.Lookup(e.Request.Context(), lang, word)
	if errors.Is(err, ErrNotFound) {
		return apierr.NotFound(e, "No entry for "+word)
	}
	if err != nil {
		e.App.Logger().Warn("outside request failed", "service", "Wiktionary", "error", err)
		return apierr.Write(e, http.StatusBadGateway, "Wiktionary is not reachable right now")
	}
	return e.JSON(http.StatusOK, entry)
}
