// @file routes.go
// @description GET /v1/tv/channels, the TV lineup, and GET /v1/tv/guide, its programme guide (service.go, guide.go),
// for the Watch section's TV view. The same for every user; nothing is stored per user. Answers are made once per
// rebuild, gzipped and tagged (serve.go).
// Used by: internal/server.
package tv

import (
	"context"
	"errors"
	"net/http"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/jessevl/frameer/go/apierr"
)

// firstWait is how long a request waits for the very first lineup before it answers 503.
const firstWait = 90 * time.Second

// Register adds the route to /v1.
func (s *Service) Register(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/tv/channels", s.channels)
	g.GET("/tv/guide", s.guideRoute)
}

func (s *Service) channels(e *core.RequestEvent) error {
	ctx, cancel := context.WithTimeout(e.Request.Context(), firstWait)
	defer cancel()
	listing, err := s.Listing(ctx)
	if err != nil {
		if errors.Is(err, ErrUnavailable) || errors.Is(err, context.DeadlineExceeded) {
			return e.JSON(http.StatusServiceUnavailable, map[string]string{"error_message": "The channel list could not be fetched right now"})
		}
		return apierr.Internal(e, err)
	}
	out, err := s.listingOut.get(listing)
	if err != nil {
		return apierr.Internal(e, err)
	}
	return out.send(e)
}

func (s *Service) guideRoute(e *core.RequestEvent) error {
	ctx, cancel := context.WithTimeout(e.Request.Context(), firstWait)
	defer cancel()
	guide, err := s.Guide(ctx)
	if err != nil {
		if errors.Is(err, ErrUnavailable) || errors.Is(err, context.DeadlineExceeded) {
			return e.JSON(http.StatusServiceUnavailable, map[string]string{"error_message": "The programme guide could not be fetched right now"})
		}
		return apierr.Internal(e, err)
	}
	out, err := s.guideOut.get(guide)
	if err != nil {
		return apierr.Internal(e, err)
	}
	return out.send(e)
}
