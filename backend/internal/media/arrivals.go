// @file arrivals.go
// @description The arrival rule of new entries of a show or channel, as a pure function: which media_state each gets and whether it joins a queue. A removed Short is skipped, a live stream or premiere is held; otherwise the feed's rule (up_next, new, library) applies, except on a feed's first fetch, where the backlog goes to the library, start latest queues the newest, start oldest queues the oldest, and the newest also arrives as New under the rule new; a channel's video older than 14 days never arrives as New.
// Used by: Ingester.PlanArrivals and the held re-probe.
package media

// ArrivalItem is one new entry as the rule sees it.
type ArrivalItem struct {
	// Published is milliseconds since the epoch.
	Published int64
	Held      bool
	Removed   bool
}

// ArrivalOpts are the feed's side of the decision.
type ArrivalOpts struct {
	Arrival      string // up_next, new or library
	IsFirstFetch bool
	Start        string // none, latest or oldest
	Kind         string // show or channel
	// NowMs is the clock (0 turns the age rule off). A channel's video published more than SweepDays ago never arrives as
	// New: New is for what is new, so an old video (the newest of a channel followed late, or a probe that finally released
	// one) goes to the library instead of flooding the tray.
	NowMs int64
}

// ArrivalPlan is the decision for one entry; Queue is "" for none.
type ArrivalPlan struct {
	State string
	Queue string
}

// QueueFor is the queue a kind's arrivals join: Up next for shows, Watch later for channels.
func QueueFor(kind string) string {
	if kind == "show" {
		return "up_next"
	}
	return "watch_later"
}

// PlanArrivals decides media_state (and queueing) for the new entries of one fetch; the result lines up with items.
func PlanArrivals(items []ArrivalItem, o ArrivalOpts) []ArrivalPlan {
	queue := QueueFor(o.Kind)
	byRule := func() ArrivalPlan {
		switch o.Arrival {
		case "up_next":
			return ArrivalPlan{State: "queued", Queue: queue}
		case "library":
			return ArrivalPlan{State: "library"}
		}
		return ArrivalPlan{State: "new"}
	}
	plans := make([]ArrivalPlan, len(items))
	for i, it := range items {
		switch {
		case it.Removed:
			plans[i] = ArrivalPlan{State: "skipped"}
		case it.Held:
			plans[i] = ArrivalPlan{State: "held"}
		case o.IsFirstFetch:
			plans[i] = ArrivalPlan{State: "library"}
		default:
			plans[i] = byRule()
		}
	}
	defer func() {
		if o.Kind != "channel" || o.NowMs <= 0 {
			return
		}
		for i, it := range items {
			if plans[i].State == "new" && it.Published > 0 && o.NowMs-it.Published > SweepDays*dayMs {
				plans[i] = ArrivalPlan{State: "library"}
			}
		}
	}()
	if !o.IsFirstFetch {
		return plans
	}
	newest, oldest := -1, -1
	for i, it := range items {
		if it.Removed || it.Held {
			continue
		}
		if newest < 0 || it.Published > items[newest].Published {
			newest = i
		}
		if oldest < 0 || it.Published < items[oldest].Published {
			oldest = i
		}
	}
	if newest >= 0 {
		if o.Start == "latest" {
			plans[newest] = ArrivalPlan{State: "queued", Queue: queue}
		} else if o.Arrival == "new" {
			plans[newest] = ArrivalPlan{State: "new"}
		}
	}
	if oldest >= 0 && o.Start == "oldest" {
		plans[oldest] = ArrivalPlan{State: "queued", Queue: queue}
	}
	return plans
}
