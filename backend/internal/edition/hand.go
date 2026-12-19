// @file hand.go
// @description The reader's hand on the front page: the ranking of Top stories (newer first, a bonus for feeds
// the person finishes, minus the feed's weight), the per-feed weights of "Fewer like this", the stories held for
// tomorrow, and the edits "Lead with this", "Hold for tomorrow" and its Undo make to an edition's sections. Pure.
// Used by: select.go, service.go.
package edition

import "slices"

const (
	// heldLimit is how many held stories are kept.
	heldLimit = 50
	// WeightMax is the heaviest a feed's weight gets.
	WeightMax = 3
	// rateMinStarted is the fewest stories started before a feed's finish rate counts.
	rateMinStarted = 3
	// finishRate: a feed finished at this rate or better is "a feed you finish".
	finishedRate = 0.6
	// startedAt and finishedAt are the reading fractions a story counts as started and finished at (lib/story-progress).
	startedAt  = 0.05
	finishedAt = 0.95
	// rateBonusHours is the age one full finish rate is worth; weightCostHours what one step of weight costs.
	rateBonusHours  = 8
	weightCostHours = 6
	hourMs          = 3_600_000
)

// FeedStat counts a feed's stories started and finished.
type FeedStat struct {
	Started  int `db:"started"`
	Finished int `db:"finished"`
}

// rate is the finish rate, or -1 before enough stories were started.
func (s FeedStat) rate() float64 {
	if s.Started < rateMinStarted {
		return -1
	}
	return float64(s.Finished) / float64(s.Started)
}

// finished reports whether the person finishes most of what the feed runs.
func (s FeedStat) finished() bool { return s.rate() >= finishedRate }

// topScore is the Top stories score: newer is higher, a feed you finish earns a bonus, a feed's weight costs.
func topScore(publishedMs int64, feedID string, nowMs int64, stats map[string]FeedStat, weights map[string]int) float64 {
	age := max(0, float64(nowMs-publishedMs)/hourMs)
	rate := max(0, stats[feedID].rate())
	return -age + rate*rateBonusHours - float64(weights[feedID])*weightCostHours
}

// feedCap is the most stories a feed with this weight may put in one edition.
func feedCap(weight int) int { return max(1, 4-weight) }

// Held is a story held for tomorrow, with where it was, so Undo puts it back.
type Held struct {
	ID      string  `json:"id"`
	FeedID  string  `json:"feedId"`
	HeldAt  int64   `json:"heldAt"`
	Section Section `json:"section"`
	Index   int     `json:"index"`
	WasLead bool    `json:"wasLead"`
}

// without drops ids from the sections; sections left empty go.
func without(sections []Section, id string) []Section {
	out := make([]Section, 0, len(sections))
	for _, s := range sections {
		ids := slices.DeleteFunc(slices.Clone(s.StoryIDs), func(x string) bool { return x == id })
		if len(ids) > 0 {
			s.StoryIDs = ids
			out = append(out, s)
		}
	}
	return out
}

// sectionOf is the index of the section holding a story and its place in it, or -1.
func sectionOf(sections []Section, id string) (int, int) {
	for i, s := range sections {
		if j := slices.Index(s.StoryIDs, id); j >= 0 {
			return i, j
		}
	}
	return -1, -1
}

// leadWith puts the story at the front of Top stories (made when there is none); Top stories stays first. False when
// the story is not in the edition.
func leadWith(sections []Section, id string) ([]Section, bool) {
	if i, _ := sectionOf(sections, id); i < 0 {
		return sections, false
	}
	rest := without(sections, id)
	out := make([]Section, 0, len(rest)+1)
	top := slices.IndexFunc(rest, func(s Section) bool { return s.Kind == SectionTop })
	if top >= 0 {
		t := rest[top]
		t.StoryIDs = append([]string{id}, t.StoryIDs...)
		out = append(out, t)
		out = append(out, rest[:top]...)
		out = append(out, rest[top+1:]...)
	} else {
		out = append(out, Section{ID: "top", Kind: SectionTop, Title: "Top stories", StoryIDs: []string{id}})
		out = append(out, rest...)
	}
	return out, true
}

// holdOut takes a story out of the edition and says where it was; false when it is not in it.
func holdOut(sections []Section, id, lead string, now int64) ([]Section, Held, bool) {
	i, j := sectionOf(sections, id)
	if i < 0 {
		return sections, Held{}, false
	}
	from := sections[i]
	from.StoryIDs = nil
	return without(sections, id), Held{ID: id, HeldAt: now, Section: from, Index: j, WasLead: lead == id}, true
}

// putBack puts a held story back where it was (Undo); a section that went with it is made again.
func putBack(sections []Section, h Held) []Section {
	if i, _ := sectionOf(sections, h.ID); i >= 0 {
		return sections
	}
	out := slices.Clone(sections)
	if at := slices.IndexFunc(out, func(s Section) bool { return s.ID == h.Section.ID }); at >= 0 {
		ids := slices.Clone(out[at].StoryIDs)
		out[at].StoryIDs = slices.Insert(ids, min(max(h.Index, 0), len(ids)), h.ID)
		return out
	}
	s := h.Section
	s.StoryIDs = []string{h.ID}
	if s.Kind == SectionTop {
		return append([]Section{s}, out...)
	}
	return append(out, s)
}

// addHeld adds a hold (newest last, at most 50: the oldest go).
func addHeld(list []Held, h Held) []Held {
	out := slices.DeleteFunc(slices.Clone(list), func(x Held) bool { return x.ID == h.ID })
	out = append(out, h)
	if len(out) > heldLimit {
		out = out[len(out)-heldLimit:]
	}
	return out
}
