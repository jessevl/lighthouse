// @file service.go
// @description The settings store from Frameer's Go kit (`settings`) bound to Lighthouse: values live in the `settings` collection, one row per (scope, key) with a JSON value, behind an in-memory cache. Scope is "system" or "user:<userId>". Secrets (the NRC password, the Compass token) are sealed at rest and masked in every read the API returns; the defaults below are seeded once. Lighthouse adds ModuleEnabled and MemberVisible.
// Used by: internal/server (health, routes), internal/books (module switch), internal/feeds via feeds.SystemSettings (scheduler, retention and crawler numbers), internal/compass.
//
// (scope, key) is unique, so a person's key and the server's can share a name. A secret that fails to decrypt reads as empty and is logged, it is never
// returned as the value; keys and values are bounded.
package settings

import (
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/jessevl/frameer/go/secretbox"
	kitsettings "github.com/jessevl/frameer/go/settings"
)

// secrets seals and opens the stored secrets with SECRET_KEY. The label derives the key: it must never change, or every
// sealed value becomes unreadable (secrets_test.go opens a value sealed in the past).
var secrets = secretbox.New("lighthouse settings secret v1")

// Mask is what a secret reads as in the API when it is set.
const Mask = kitsettings.Mask

// SystemScope is the scope of server-wide settings; UserScope builds a user's.
const SystemScope = kitsettings.SystemScope

func UserScope(userID string) string { return kitsettings.UserScope(userID) }

// ErrInvalid marks a key or value the store refuses; the message is safe to show.
var ErrInvalid = kitsettings.ErrInvalid

// secretKeys are sealed at rest and masked in reads.
var secretKeys = []string{"modules.nrc.password", "compass.token"}

// Service reads and writes settings. Create it with New and call Seed once at start.
type Service struct{ *kitsettings.Service }

// New returns a Service and keeps its cache in step with changes made behind its back (the dashboard, other code).
func New(app core.App, secretKey string) *Service {
	return &Service{kitsettings.New(app, secretKey, kitsettings.Options{Box: secrets, Secrets: secretKeys, Defaults: defaults})}
}

// ModuleEnabled reports whether modules.<name>.enabled is exactly true. A missing row is off; Seed makes Books on.
func (s *Service) ModuleEnabled(name string) bool { return s.Bool("modules."+name+".enabled", false) }

// MemberVisible reports whether a system key is shown to a member: the module switches (their pages hide when a module
// is off) but nothing that is the server's own, such as the NRC sign-in, the schedule, storage limits or the crawler.
func MemberVisible(key string) bool {
	if key == "modules.nrc.enabled" {
		return true
	}
	return strings.HasPrefix(key, "modules.") && !strings.HasPrefix(key, "modules.nrc.")
}

// defaults are seeded once and never overwrite a stored choice.
var defaults = map[string]any{
	"modules.nrc.enabled":           false,
	"modules.nrc.email":             "",
	"modules.nrc.password":          "",
	"modules.books.enabled":         true,
	"modules.archive_today.enabled": false,

	"scheduler.interval_minutes":     60,
	"scheduler.concurrency":          4,
	"scheduler.active_feed_interval": 15,
	"scheduler.slow_feed_interval":   360,
	"scheduler.error_max_backoff":    1440,

	"cache.max_age_days": 90,
	"cache.max_size_mb":  500,

	"content.reading_time_wpm": 265,

	"retention.max_age_days":           180,
	"retention.max_entries_per_feed":   500,
	"retention.keep_starred":           true,
	"retention.cleanup_interval_hours": 24,

	"database.vacuum_on_cleanup": true,

	"crawler.max_concurrent":        3,
	"crawler.request_delay_ms":      500,
	"crawler.max_content_length_kb": 512,
}
