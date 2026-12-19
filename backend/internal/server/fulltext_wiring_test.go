// @file fulltext_wiring_test.go
// @description Checks that Setup gives the feed engine the real full-text extractor instead of the no-op default.
// Used by: go test.
package server_test

import (
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/tests"

	"lighthouse/internal/feeds"
	"lighthouse/internal/fulltext"
	"lighthouse/internal/server"
	"lighthouse/internal/testutil"
)

func TestSetupWiresTheFullTextExtractor(t *testing.T) {
	cfg := cfgFrom(t, map[string]string{})
	var svc *feeds.Service
	testutil.NewServer(t, func(app *tests.TestApp) { svc = server.Setup(app, cfg, "1.2.3-test") })
	if _, ok := svc.Extractor.(*fulltext.Extractor); !ok {
		t.Errorf("Extractor is %T", svc.Extractor)
	}
}
