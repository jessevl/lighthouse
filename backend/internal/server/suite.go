// @file suite.go
// @description GET /api/suite/apps: the suite apps Yard installed next to this one, for the rail's app switcher. The list is LIGHTHOUSE_SUITE_APPS, "Name=https://address" pairs separated by commas; malformed pairs and addresses that are not http(s) are skipped, and an unset variable answers {"apps":[]}. Signed-in people only (the same rule as /v1).
// Used by: server.Setup.
package server

import (
	"net/http"
	"net/url"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
)

type suiteApp struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	URL  string `json:"url"`
}

// parseSuiteApps reads the variable. The id is the lowercased name.
func parseSuiteApps(raw string) []suiteApp {
	apps := []suiteApp{}
	for _, pair := range strings.Split(raw, ",") {
		name, addr, ok := strings.Cut(pair, "=")
		name, addr = strings.TrimSpace(name), strings.TrimSpace(addr)
		if !ok || name == "" || addr == "" {
			continue
		}
		u, err := url.Parse(addr)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			continue
		}
		apps = append(apps, suiteApp{ID: strings.ToLower(name), Name: name, URL: addr})
	}
	return apps
}

func registerSuiteApps(r *router.Router[*core.RequestEvent], raw string) {
	apps := parseSuiteApps(raw)
	r.GET("/api/suite/apps", func(e *core.RequestEvent) error {
		return e.JSON(http.StatusOK, map[string]any{"apps": apps})
	}).BindFunc(requireUser)
}
