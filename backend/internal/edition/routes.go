// @file routes.go
// @description The /v1/today routes (docs/api/today.md): the current edition (bound first when due) with an ETag a
// device re-checks with, Add them, a new edition now, the reader's hand (lead, hold and its Undo, fewer like this and
// its Undo, reset), the optional editions, and the earlier issues. Every route is the signed-in person's own.
// Used by: internal/server (registration).
package edition

import (
	"encoding/json"
	"net/http"
	"strconv"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"

	"lighthouse/internal/httperr"
)

const maxBody = 4 << 10

// Register adds the routes to the /v1 group.
func (s *Service) Register(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/today", api(s.getToday))
	g.POST("/today/add", api(s.postAdd))
	g.POST("/today/bind", api(s.postBind))
	g.POST("/today/lead", api(s.storyEdit(s.LeadWith)))
	g.POST("/today/hold", api(s.storyEdit(s.Hold)))
	g.POST("/today/unhold", api(s.storyEdit(s.Unhold)))
	g.PUT("/today/weights", api(s.putWeight))
	g.DELETE("/today/weights", api(s.deleteWeights))
	g.PUT("/today/options", api(s.putOptions))
	g.GET("/today/issues", api(s.getIssues))
	g.GET("/today/issues/{id}", api(s.getIssue))
}

func api(fn func(e *core.RequestEvent) error) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		err := fn(e)
		if err == nil {
			return nil
		}
		if he, ok := httperr.As(err); ok {
			return e.JSON(he.Status, map[string]string{"error_message": he.Message})
		}
		return err
	}
}

func readJSON(e *core.RequestEvent, v any) error {
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, maxBody)).Decode(v); err != nil {
		return httperr.BadRequest("Request body must be a JSON object")
	}
	return nil
}

// answer200 sends Today's answer, or 304 when the device has it already.
func (s *Service) answer200(e *core.RequestEvent, tz string) error {
	a, err := s.Today(e.Auth.Id, tz)
	if err != nil {
		return err
	}
	h := e.Response.Header()
	h.Set("ETag", a.etag)
	h.Set("Cache-Control", "private, no-cache")
	if e.Request.Header.Get("If-None-Match") == a.etag {
		return e.NoContent(http.StatusNotModified)
	}
	return e.JSON(http.StatusOK, a)
}

// getToday: GET /v1/today?tz=Europe/Amsterdam. The time zone is the device's; it decides when editions bind.
func (s *Service) getToday(e *core.RequestEvent) error {
	return s.answer200(e, e.Request.URL.Query().Get("tz"))
}

func (s *Service) postAdd(e *core.RequestEvent) error {
	if _, err := s.AddNew(e.Auth.Id); err != nil {
		return err
	}
	return s.answer200(e, "")
}

func (s *Service) postBind(e *core.RequestEvent) error {
	if _, err := s.BindNow(e.Auth.Id); err != nil {
		return err
	}
	return s.answer200(e, "")
}

func (s *Service) storyEdit(fn func(userID, id string) (*Edition, error)) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		var body struct {
			ID string `json:"id"`
		}
		if err := readJSON(e, &body); err != nil {
			return err
		}
		if body.ID == "" || len(body.ID) > 64 {
			return httperr.BadRequest("id is required")
		}
		if _, err := fn(e.Auth.Id, body.ID); err != nil {
			return err
		}
		return s.answer200(e, "")
	}
}

// putWeight: {"feed_id", "weight"} sets a feed's weight (Undo); {"feed_id", "bump": true} adds one ("Fewer like
// this"). Answers the weight it had.
func (s *Service) putWeight(e *core.RequestEvent) error {
	var body struct {
		FeedID string `json:"feed_id"`
		Weight int    `json:"weight"`
		Bump   bool   `json:"bump"`
	}
	if err := readJSON(e, &body); err != nil {
		return err
	}
	if body.FeedID == "" || len(body.FeedID) > 64 || body.Weight < 0 || body.Weight > WeightMax {
		return httperr.BadRequest("feed_id and a weight of 0 to 3 are required")
	}
	var n int
	if err := s.App.DB().NewQuery(`SELECT COUNT(*) FROM feeds WHERE id = {:f} AND user_id = {:u}`).
		Bind(map[string]any{"f": body.FeedID, "u": e.Auth.Id}).Row(&n); err != nil {
		return err
	}
	if n == 0 {
		return httperr.NotFound("Feed not found")
	}
	before, err := s.SetWeight(e.Auth.Id, body.FeedID, body.Weight, body.Bump)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]int{"before": before})
}

func (s *Service) deleteWeights(e *core.RequestEvent) error {
	if err := s.ResetWeights(e.Auth.Id); err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}

func (s *Service) putOptions(e *core.RequestEvent) error {
	var body struct {
		Evening *bool `json:"evening"`
		Weekend *bool `json:"weekend"`
	}
	if err := readJSON(e, &body); err != nil {
		return err
	}
	if body.Evening == nil || body.Weekend == nil {
		return httperr.BadRequest("evening and weekend are required")
	}
	if err := s.SetOptions(e.Auth.Id, Options{Evening: *body.Evening, Weekend: *body.Weekend}); err != nil {
		return err
	}
	return s.answer200(e, "")
}

func (s *Service) getIssues(e *core.RequestEvent) error {
	list, err := s.Issues(e.Auth.Id)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, map[string]any{"issues": list})
}

func (s *Service) getIssue(e *core.RequestEvent) error {
	at, err := strconv.ParseInt(e.Request.PathValue("id"), 10, 64)
	if err != nil {
		return httperr.NotFound("Issue not found")
	}
	ed, err := s.Issue(e.Auth.Id, at)
	if err != nil {
		return err
	}
	if ed == nil {
		return httperr.NotFound("Issue not found")
	}
	return e.JSON(http.StatusOK, map[string]any{"edition": ed})
}
