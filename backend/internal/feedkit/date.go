// @file date.go
// @description Time formats: the JavaScript toISOString shape that entries' published_at carries, and the "YYYY-MM-DD HH:MM:SS" UTC text that SQLite's datetime('now') gave every other timestamp column (compared as strings, so the format is part of the data).
// Used by: internal/feeds, internal/settings.
//
// One format per column: entries.published_at is ISO text and is only ever compared with ISO text (CutoffISO, ToISO);
// every other timestamp column is SQL text and compared with SQLTime.
package feedkit

import "time"

// SQLLayout is SQLite's datetime() output, which created_at, changed_at, checked_at, next_check_at and the like keep.
const SQLLayout = "2006-01-02 15:04:05"

// ISOLayout is JavaScript's Date.prototype.toISOString.
const ISOLayout = "2006-01-02T15:04:05.000Z"

// ToISO formats t as toISOString does (UTC, milliseconds).
func ToISO(t time.Time) string { return t.UTC().Format(ISOLayout) }

// CutoffISO is the published_at bound for "older than days days": entries compare against it as text, so it is
// written in the shape published_at is stored in. A SQL-format cutoff ("2026-10-09 10:00:00") sorts below every
// ISO text of its own day ("2026-10-09T05:00:00.000Z", since "T" follows " "), which kept that day's old entries.
func CutoffISO(now time.Time, days int) string {
	return ToISO(now.Add(-time.Duration(days) * 24 * time.Hour))
}

// SQLTime formats t as SQLite's datetime() does.
func SQLTime(t time.Time) string { return t.UTC().Format(SQLLayout) }

// SQLNow is the current time as SQLTime.
func SQLNow() string { return SQLTime(time.Now()) }

// ParseDate parses an ISO 8601 or RFC 3339 date (with or without time zone and fractions) and a bare date; ok is
// false for empty or unparseable text.
func ParseDate(s string) (time.Time, bool) {
	if s == "" {
		return time.Time{}, false
	}
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05", "2006-01-02 15:04:05", "2006-01-02", time.RFC1123Z, time.RFC1123} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC(), true
		}
	}
	return time.Time{}, false
}
