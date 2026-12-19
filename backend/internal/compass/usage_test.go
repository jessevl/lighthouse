// @file usage_test.go
// @description Tests Settings › Compass, AI use (GET /v1/ai/usage): an admin gets Compass's own count of Lighthouse's
// use as Compass sends it, asked at `now` priority with Lighthouse's token; a member is refused; no Compass and a
// Compass without the endpoint are 404; a failing Compass is 502.
package compass_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"lighthouse/internal/testutil"
)

const usageBody = `{"app":"lighthouse","windows":{"24h":{"total":{"requests":12,"ok":11,"errors":1,"compute_s":40.5,"latency":{"count":12,"p50_ms":900,"p95_ms":4100}},"functions":{"text/summary":{"requests":10,"compute_s":35}}},"7d":{"total":{"requests":80}}}}`

func TestUsageIsAnAdminsAndComesFromCompass(t *testing.T) {
	off := setup(t, false)
	if rec := off.srv.Get("/v1/ai/usage", off.token); rec.Code != http.StatusNotFound {
		t.Fatalf("without Compass: %d %s", rec.Code, rec.Body)
	}

	e := setup(t, true)
	member := testutil.CreateUser(t, e.srv.App, "m@example.test", "password123")
	if rec := e.srv.Get("/v1/ai/usage", "Bearer "+testutil.Token(t, member)); rec.Code != http.StatusForbidden {
		t.Fatalf("a member read the usage: %d", rec.Code)
	}

	// An older Compass has no usage endpoint.
	if rec := e.srv.Get("/v1/ai/usage", e.token); rec.Code != http.StatusNotFound {
		t.Fatalf("old Compass: %d %s", rec.Code, rec.Body)
	}

	e.fake.Usage = usageBody
	rec := e.srv.Get("/v1/ai/usage", e.token)
	if rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("usage: %d %v %s", rec.Code, rec.Header(), rec.Body)
	}
	var out struct {
		App     string
		Windows map[string]struct {
			Total struct{ Requests int }
		}
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || out.App != "lighthouse" || out.Windows["24h"].Total.Requests != 12 {
		t.Fatalf("passed on: %v %s", err, rec.Body)
	}
	if e.fake.Count("/v1/usage") != 2 {
		t.Fatalf("Compass asked %d times", e.fake.Count("/v1/usage"))
	}

	e.fake.UsageStatus = http.StatusInternalServerError
	if rec := e.srv.Get("/v1/ai/usage", e.token); rec.Code != http.StatusBadGateway {
		t.Fatalf("failing Compass: %d", rec.Code)
	}
}
