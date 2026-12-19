// @file schedule.go
// @description When an edition is bound, in the person's own time zone: the morning at 06:00, optionally an evening
// edition at 17:00, and optionally The Weekend on Saturdays in place of the morning. Before 06:00 the period is still
// the last one of the previous day. Built from calendar dates in the zone, so a change of clocks cannot skip or repeat a
// period. Pure.
// Used by: service.go.
package edition

import "time"

const (
	// BindHour is the hour (local) the morning edition is bound.
	BindHour = 6
	// EveningHour is the hour (local) the evening edition is bound, when it is on.
	EveningHour = 17
)

// Options are the optional editions a person switched on (Settings, Reading).
type Options struct {
	Evening bool
	Weekend bool
}

// Period is the period a moment falls in: its key (`YYYY-MM-DD` or `YYYY-MM-DD@evening`; keys sort in the order the
// periods come), the kind of edition due and the day it belongs to.
type Period struct {
	Key  string
	Kind string
	Date string
}

const dayLayout = "2006-01-02"

// CurrentPeriod is the period `now` (in the person's zone) is in. From 06:00 to 17:00 it is the morning (the weekend on
// a Saturday when that is on); from 17:00, with the evening edition on, it is the evening; before 06:00 it is the last
// period of the previous day.
func CurrentPeriod(now time.Time, o Options) Period {
	early := now.Hour() < BindHour
	day := now
	if early {
		day = time.Date(now.Year(), now.Month(), now.Day()-1, 12, 0, 0, 0, now.Location())
	}
	date := day.Format(dayLayout)
	if o.Evening && (early || now.Hour() >= EveningHour) {
		return Period{Key: date + "@evening", Kind: KindEvening, Date: date}
	}
	kind := KindMorning
	if o.Weekend && day.Weekday() == time.Saturday {
		kind = KindWeekend
	}
	return Period{Key: date, Kind: kind, Date: date}
}

// NextBindAt is the next time an edition comes due after `now`.
func NextBindAt(now time.Time, o Options) time.Time {
	at := func(day, hour int) time.Time {
		return time.Date(now.Year(), now.Month(), now.Day()+day, hour, 0, 0, 0, now.Location())
	}
	candidates := []time.Time{at(0, BindHour)}
	if o.Evening {
		candidates = append(candidates, at(0, EveningHour))
	}
	candidates = append(candidates, at(1, BindHour))
	for _, t := range candidates {
		if t.After(now) {
			return t
		}
	}
	return at(1, BindHour)
}

// seedOf is FNV-1a (32 bit) of the date: the seed the device draws an edition's layout choices from.
func seedOf(date string) uint32 {
	h := uint32(0x811c9dc5)
	for i := 0; i < len(date); i++ {
		h ^= uint32(date[i])
		h *= 0x01000193
	}
	return h
}
