// @file settings.go
// @description Read access to the settings collection for the ingest code, with a default for each. The store itself (writing, seeding, masking, routes) is internal/settings.
// Used by: scheduler, upsert, entry filter, feed routes.
//
// A missing row, a JSON null or a value of the wrong type
// gives the caller's default.
package feeds

import "lighthouse/internal/settings"

// Settings reads one setting by key, JSON-decoded; ok is false when there is no row.
type Settings interface {
	Get(key string) (value any, ok bool)
}

// SystemSettings reads the system scope of the settings store (internal/settings). The store caches and keeps its cache
// in step with writes, so the scheduler and the routes read through it on every call. A JSON null counts as missing.
type SystemSettings struct{ Store *settings.Service }

// Get implements Settings.
func (s SystemSettings) Get(key string) (any, bool) {
	v, ok := s.Store.Get(key, settings.SystemScope)
	if !ok || v == nil {
		return nil, false
	}
	return v, true
}

// UserSettings is the other half of the store: a person's own scope (their reading preferences). SystemSettings has
// it; a test double without it reads the system scope only.
type UserSettings interface {
	GetUser(userID, key string) (value any, ok bool)
}

// GetUser implements UserSettings.
func (s SystemSettings) GetUser(userID, key string) (any, bool) {
	v, ok := s.Store.Get(key, settings.UserScope(userID))
	if !ok || v == nil {
		return nil, false
	}
	return v, true
}

// userSetting reads a person's own value of key; a store that has no per-person scope, or no row for them, falls back
// to the system scope (a value set for the whole server, and test doubles).
func userSetting(s Settings, userID, key string) (any, bool) {
	if u, ok := s.(UserSettings); ok && userID != "" {
		if v, ok := u.GetUser(userID, key); ok {
			return v, true
		}
	}
	return s.Get(key)
}

func settingInt(s Settings, key string, def int) int {
	if v, ok := s.Get(key); ok {
		if f, ok := v.(float64); ok {
			return int(f)
		}
	}
	return def
}

func settingBool(s Settings, key string, def bool) bool {
	if v, ok := s.Get(key); ok {
		if b, ok := v.(bool); ok {
			return b
		}
	}
	return def
}
