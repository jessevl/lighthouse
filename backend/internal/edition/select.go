// @file select.go
// @description Choosing the stories of an edition : the same article
// from two feeds once, Top stories across folders, one section per folder in pane order, Long reads and a Briefing,
// with their caps; the evening edition over what came after the morning's; The Weekend with Read later. Also "Since
// this morning" (appendNew). Pure: the stories come in from one query (service.go).
// Used by: service.go.
package edition

import (
	"sort"
)

// Kinds of edition and of section.
const (
	KindMorning = "morning"
	KindEvening = "evening"
	KindWeekend = "weekend"

	SectionTop      = "top"
	SectionFolder   = "folder"
	SectionLong     = "long"
	SectionBriefing = "briefing"
	SectionNew      = "new"
	SectionLater    = "later"
)

// Caps per section.
const (
	capTotal         = 60
	capTop           = 5
	capTopPerFeed    = 2
	capFolder        = 12
	capLong          = 4
	capBriefing      = 9
	capSince         = 30
	capLater         = 12
	capWeekendLong   = 8
	capWeekendFolder = 6
	// A folder left with fewer stories than this folds into the Briefing.
	foldBelow = 3
	weekMs    = 7 * 24 * 3_600_000
	otherID   = "folder:other"
)

// Story is a candidate story, as the bind query reads it.
type Story struct {
	ID          string
	FeedID      string
	FeedTitle   string
	FolderID    string
	FolderTitle string
	Title       string
	URL         string
	Content     string
	ImageURL    string
	Published   string
	PublishedMs int64
	// When the story was stored (fetched), epoch ms in whole seconds.
	StoredMs int64
	Minutes  int
	Status   string
	Tags     []string

	pic      *string
	isStrong *bool
}

func (s *Story) picture() string {
	if s.pic == nil {
		p := pictureOf(s.ImageURL, s.Content, s.URL)
		s.pic = &p
	}
	return *s.pic
}

func (s *Story) strong() bool {
	if s.isStrong == nil {
		b := strongPicture(s.ImageURL, s.Content, s.picture())
		s.isStrong = &b
	}
	return *s.isStrong
}

// Folder is a folder shown in Today, in pane order.
type Folder struct {
	ID    string
	Title string
}

// Section is one section of an edition: its story ids in reading order.
type Section struct {
	ID       string   `json:"id"`
	Kind     string   `json:"kind"`
	Title    string   `json:"title"`
	FolderID *string  `json:"folderId"`
	StoryIDs []string `json:"storyIds"`
}

// SelectInput is what a bind chooses from.
type SelectInput struct {
	// Unread article stories of visible feeds and folders, any order.
	Stories []*Story
	// The Weekend: the starred (Read later) stories.
	Starred []*Story
	Folders []Folder
	NowMs   int64
	Kind    string
	// Evening: the morning edition's bind time; only stories stored from its second on count (epoch ms).
	Since int64
	// Stories held for this edition, in the order they were held; they lead Top stories.
	Held    []string
	Weights map[string]int
	Stats   map[string]FeedStat
}

// newestFirst orders by time, ties to the larger id.
func newestFirst(a, b *Story) bool {
	if a.PublishedMs != b.PublishedMs {
		return a.PublishedMs > b.PublishedMs
	}
	return a.ID > b.ID
}

func sortNewest(list []*Story) {
	sort.SliceStable(list, func(i, j int) bool { return newestFirst(list[i], list[j]) })
}

// Select binds an edition's sections from the stories at NowMs.
// Morning: Top stories (at most 5, at most 2 per feed, strong picture or a long read, ranked by topScore), the folders
// in pane order (at most 12 each, newest first), Long reads (12 minutes or more, at most 4), Briefing (folders left
// with fewer than 3 stories, at most 9). At most 60 stories; the Briefing and then the largest folders give way first.
// Evening: the same rules over the stories stored since Since. Weekend: the unread stories of the last 7 days: Top
// stories (long reads with a strong picture), Read later (unread first, at most 12), Long reads (at most 8), the folders
// (at most 6 each), Briefing. Held stories lead Top stories, outside its rules; a feed with a weight is not eligible for
// Top stories and gives at most max(1, 4 - weight) stories. It returns the sections and the held stories it used.
func Select(in SelectInput) (sections []Section, usedHeld []string) {
	kind := in.Kind
	if kind == "" {
		kind = KindMorning
	}
	held := in.Held
	if kind == KindEvening {
		held = nil
	}
	heldSet := map[string]bool{}
	for _, id := range held {
		heldSet[id] = true
	}
	var windowStart int64 = -1 << 62
	if kind == KindWeekend {
		windowStart = in.NowMs - weekMs
	}
	// Stored times have whole seconds: the evening takes what was stored from the second of the morning's bind on.
	var storedFrom int64 = -1 << 62
	if kind == KindEvening && in.Since > 0 {
		storedFrom = in.Since - in.Since%1000
	}

	var eligible []*Story
	for _, s := range in.Stories {
		if s.Status == "unread" && s.StoredMs >= storedFrom && s.PublishedMs >= windowStart {
			eligible = append(eligible, s)
		}
	}
	sortNewest(eligible)

	// The same article from two feeds is bound once: the newest copy, or a held one.
	seenLink := map[string]bool{}
	keep := func(s *Story) bool {
		k := linkKey(s.URL)
		if k == "" {
			return true
		}
		if seenLink[k] {
			return false
		}
		seenLink[k] = true
		return true
	}
	var deduped []*Story
	for _, s := range eligible {
		if heldSet[s.ID] && keep(s) {
			deduped = append(deduped, s)
		}
	}
	for _, s := range eligible {
		if !heldSet[s.ID] && keep(s) {
			deduped = append(deduped, s)
		}
	}
	sortNewest(deduped)

	// A feed with a weight gives fewer stories to the whole edition (a held story is exempt).
	perFeedSeen := map[string]int{}
	eligible = eligible[:0]
	for _, s := range deduped {
		w := in.Weights[s.FeedID]
		if w > 0 && !heldSet[s.ID] {
			n := perFeedSeen[s.FeedID]
			perFeedSeen[s.FeedID] = n + 1
			if n >= feedCap(w) {
				continue
			}
		}
		eligible = append(eligible, s)
	}

	// Read later (the weekend): the starred stories, unread first, then newest.
	var later []*Story
	laterIDs := map[string]bool{}
	if kind == KindWeekend {
		seen := map[string]bool{}
		for _, s := range in.Starred {
			if s.Status != "removed" && !seen[s.ID] {
				seen[s.ID] = true
				later = append(later, s)
			}
		}
		sort.SliceStable(later, func(i, j int) bool {
			ui, uj := later[i].Status == "unread", later[j].Status == "unread"
			if ui != uj {
				return ui
			}
			return newestFirst(later[i], later[j])
		})
		if len(later) > capLater {
			later = later[:capLater]
		}
		for _, s := range later {
			laterIDs[s.ID] = true
		}
	}

	// Top stories: the held ones first, outside the rules; then by score, among the stories that qualify.
	byID := map[string]*Story{}
	for _, s := range eligible {
		byID[s.ID] = s
	}
	var top []*Story
	topIDs := map[string]bool{}
	for _, id := range held {
		if s := byID[id]; s != nil && len(top) < capTop && !laterIDs[id] {
			top = append(top, s)
			topIDs[id] = true
		}
	}
	qualifies := func(s *Story) bool {
		long := s.Minutes >= LongReadMinutes
		if kind == KindWeekend {
			return long && s.strong()
		}
		return long || s.strong()
	}
	type scored struct {
		s     *Story
		score float64
	}
	var ranked []scored
	for _, s := range eligible {
		if topIDs[s.ID] || laterIDs[s.ID] || in.Weights[s.FeedID] > 0 || !qualifies(s) {
			continue
		}
		ranked = append(ranked, scored{s, topScore(s.PublishedMs, s.FeedID, in.NowMs, in.Stats, in.Weights)})
	}
	sort.SliceStable(ranked, func(i, j int) bool {
		if ranked[i].score != ranked[j].score {
			return ranked[i].score > ranked[j].score
		}
		return newestFirst(ranked[i].s, ranked[j].s)
	})
	perFeed := map[string]int{}
	for _, r := range ranked {
		if len(top) >= capTop {
			break
		}
		if perFeed[r.s.FeedID] >= capTopPerFeed {
			continue
		}
		top = append(top, r.s)
		topIDs[r.s.ID] = true
		perFeed[r.s.FeedID]++
	}
	var pool []*Story
	for _, s := range eligible {
		if !topIDs[s.ID] && !laterIDs[s.ID] {
			pool = append(pool, s)
		}
	}

	// Long reads leave their folder; any overflow stays where it is.
	longCap := capLong
	if kind == KindWeekend {
		longCap = capWeekendLong
	}
	var long []*Story
	longIDs := map[string]bool{}
	for _, s := range pool {
		if s.Minutes >= LongReadMinutes && len(long) < longCap {
			long = append(long, s)
			longIDs[s.ID] = true
		}
	}
	rest := pool[:0:0]
	for _, s := range pool {
		if !longIDs[s.ID] {
			rest = append(rest, s)
		}
	}

	// Folders in pane order; stories of a folder Today does not show sit under "Other".
	folderCap := capFolder
	if kind == KindWeekend {
		folderCap = capWeekendFolder
	}
	type group struct {
		id, title, folderID string
		stories             []*Story
	}
	groups := make([]*group, 0, len(in.Folders)+1)
	byGroup := map[string]*group{}
	for _, f := range in.Folders {
		g := &group{id: "folder:" + f.ID, title: f.Title, folderID: f.ID}
		groups = append(groups, g)
		byGroup[f.ID] = g
	}
	other := &group{id: otherID, title: "Other"}
	groups = append(groups, other)
	for _, s := range rest {
		g := byGroup[s.FolderID]
		if g == nil {
			g = other
		}
		if len(g.stories) < folderCap {
			g.stories = append(g.stories, s)
		}
	}

	// A folder left with a couple of stories folds into the Briefing.
	var folded []*Story
	var folders []*group
	for _, g := range groups {
		switch {
		case len(g.stories) == 0:
		case len(g.stories) < foldBelow:
			folded = append(folded, g.stories...)
		default:
			folders = append(folders, g)
		}
	}
	sortNewest(folded)
	if len(folded) > capBriefing {
		folded = folded[:capBriefing]
	}

	type draft struct {
		Section
		stories []*Story
	}
	var drafts []*draft
	add := func(id, kind, title, folderID string, list []*Story) {
		if len(list) == 0 {
			return
		}
		d := &draft{Section: Section{ID: id, Kind: kind, Title: title}, stories: append([]*Story(nil), list...)}
		if folderID != "" {
			f := folderID
			d.FolderID = &f
		}
		drafts = append(drafts, d)
	}
	add("top", SectionTop, "Top stories", "", top)
	add("later", SectionLater, "Read later", "", later)
	// The weekend reads its long reads before the folders; the morning after them.
	if kind == KindWeekend {
		add("long", SectionLong, "Long reads", "", long)
	}
	for _, g := range folders {
		add(g.id, SectionFolder, g.title, g.folderID, g.stories)
	}
	if kind != KindWeekend {
		add("long", SectionLong, "Long reads", "", long)
	}
	add("briefing", SectionBriefing, "Briefing", "", folded)

	// Over the total: the Briefing gives way first, then the largest folder loses its oldest story.
	total := 0
	for _, d := range drafts {
		total += len(d.stories)
	}
	for total > capTotal {
		var target *draft
		for _, d := range drafts {
			if d.Kind == SectionBriefing && len(d.stories) > 0 {
				target = d
			}
		}
		if target == nil {
			for _, d := range drafts {
				if d.Kind == SectionFolder && (target == nil || len(d.stories) >= len(target.stories)) {
					target = d
				}
			}
		}
		if target == nil {
			break
		}
		target.stories = target.stories[:len(target.stories)-1]
		total--
	}

	for _, d := range drafts {
		if len(d.stories) == 0 {
			continue
		}
		for _, s := range d.stories {
			d.StoryIDs = append(d.StoryIDs, s.ID)
		}
		sections = append(sections, d.Section)
	}
	for _, id := range held {
		if topIDs[id] {
			usedHeld = append(usedHeld, id)
		}
	}
	return sections, usedHeld
}

// AppendNew adds the unread stories the edition does not hold as a last section, "Since this morning" (at most 30,
// newest first). It reports whether anything was added.
func AppendNew(sections []Section, stories []*Story) ([]Section, bool) {
	have := map[string]bool{}
	at := -1
	for i, s := range sections {
		for _, id := range s.StoryIDs {
			have[id] = true
		}
		if s.ID == SectionNew {
			at = i
		}
	}
	room := capSince
	if at >= 0 {
		room -= len(sections[at].StoryIDs)
	}
	if room <= 0 {
		return sections, false
	}
	var fresh []*Story
	for _, s := range stories {
		if s.Status == "unread" && !have[s.ID] {
			fresh = append(fresh, s)
		}
	}
	sortNewest(fresh)
	if len(fresh) > room {
		fresh = fresh[:room]
	}
	if len(fresh) == 0 {
		return sections, false
	}
	ids := make([]string, len(fresh))
	for i, s := range fresh {
		ids[i] = s.ID
	}
	out := append([]Section(nil), sections...)
	if at >= 0 {
		out[at].StoryIDs = append(append([]string(nil), out[at].StoryIDs...), ids...)
	} else {
		out = append(out, Section{ID: SectionNew, Kind: SectionNew, Title: "Since this morning", StoryIDs: ids})
	}
	return out, true
}

// storyIDs is every story id of the sections, in order.
func storyIDs(sections []Section) []string {
	var out []string
	for _, s := range sections {
		out = append(out, s.StoryIDs...)
	}
	return out
}
