// @file routes_usage.go
// @description Settings › Compass, AI use, for admins: GET /v1/ai/usage passes on Compass's own count of what
// Lighthouse asked of it (`GET /v1/usage` with Lighthouse's token: requests, failures, latency, compute and tokens per
// function, for the last 24 hours and 7 days; counts and timings only, never any input), as Compass sends it. Without
// Compass, or with a Compass too old to count (404), it answers 404 so the page says so; any other failure is 502.
// Used by: routes.go (registration).
package compass

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/accounts"
	"lighthouse/internal/httperr"
)

// Usage reads this app's own usage from Compass, as Compass sends it (docs/api/ai.md, "AI use").
func (c *Client) Usage(ctx context.Context) (json.RawMessage, error) {
	res, err := c.request(ctx, http.MethodGet, "/v1/usage", Now, nil)
	if err != nil {
		return nil, err
	}
	var out json.RawMessage
	if err := decode(res, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Service) usage(e *core.RequestEvent) error {
	if !accounts.IsAdmin(e.Auth) {
		return httperr.New(http.StatusForbidden, "Admin access required")
	}
	e.Response.Header().Set("Cache-Control", "no-store")
	ctx, cancel := context.WithTimeout(e.Request.Context(), 5*time.Second)
	defer cancel()
	body, err := s.Client.Usage(ctx)
	if errors.Is(err, ErrOff) {
		return httperr.NotFound("Compass is not set up")
	}
	if err != nil {
		var ce *Error
		if errors.As(err, &ce) && ce.Status == http.StatusNotFound {
			return httperr.NotFound("This Compass does not count its use")
		}
		return httperr.New(http.StatusBadGateway, "Compass did not say how much it was used")
	}
	return e.JSON(http.StatusOK, body)
}
