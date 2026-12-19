// @file comments.go
// @description YouTube comments without an API key, through YouTube's own web (innertube) endpoints: the watch page gives the client config (ytcfg) and the comments continuation token (ytInitialData), and POST /youtubei/v1/next with that token answers one page of comments. Both answer formats are read: the current one, where each thread points at a commentEntityPayload in frameworkUpdates.entityBatchUpdate.mutations, and the older commentThreadRenderer.comment.commentRenderer. Pages are cached in memory for 30 minutes. Everything fails soft: any error is {comments: [], next: null, unavailable: true}.
// Used by: the comments route (GET /v1/youtube/{videoId}/comments).
//
// The parsers are pure functions over ordered JSON (jsonv.go) with golden fixtures. The two fetches go through
// netguard: the watch page through feeds.FetchYouTubePage (SafeFetch), the innertube POST through
// ThrottledFetch (a fixed host, redirects refused).
package media

import (
	"bytes"
	"context"
	"encoding/json"
	"math"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"lighthouse/internal/feeds"
	"lighthouse/internal/netguard"
)

// Comment is one top-level comment.
type Comment struct {
	ID         string `json:"id"`
	Author     string `json:"author"`
	AvatarURL  string `json:"avatar_url"`
	Text       string `json:"text"`
	Likes      int    `json:"likes"`
	Published  string `json:"published"`
	ReplyCount int    `json:"reply_count"`
	IsCreator  bool   `json:"is_creator"`
	Pinned     bool   `json:"pinned"`
}

// CommentsPage is the answer of the route.
type CommentsPage struct {
	Comments []Comment `json:"comments"`
	Next     *string   `json:"next"`
	Sort     string    `json:"sort"`
	// Count is YouTube's own count, as it writes it ("4.4K"), on the first page when known.
	Count       string `json:"count,omitempty"`
	Unavailable bool   `json:"unavailable,omitempty"`
}

// WatchConfig is what a watch page says about the innertube client.
type WatchConfig struct {
	APIKey        string
	ClientVersion string
	VisitorData   string
	// Token loads the first page of top comments; empty when comments are off.
	Token string
	Count string
	// Storyboard is the player's storyboard spec (storyboard.go), raw; empty when the page has none.
	Storyboard string
	// PaidPromoMs is how long YouTube's "Includes paid promotion" notice shows over the picture; 0 when the video has none.
	PaidPromoMs int
	// Captions are the caption tracks the player response lists (captions.go).
	Captions []CaptionTrack
}

// Cache and limit constants.
const (
	CommentsCacheTTL   = 30 * time.Minute
	maxCommentsCache   = 300
	fallbackClientVer  = "2.20250101.00.00"
	maxInnertubeAnswer = 6 * 1024 * 1024
)

var (
	videoIDRe     = regexp.MustCompile(`^[\w-]{6,20}$`)
	continuationR = regexp.MustCompile(`^[\w%=-]+$`)
)

// IsVideoID says whether s looks like a YouTube video id.
func IsVideoID(s string) bool { return videoIDRe.MatchString(s) }

// IsContinuation says whether s looks like a continuation token.
func IsContinuation(s string) bool {
	return len(s) > 0 && len(s) <= 4000 && continuationR.MatchString(s)
}

func unavailable() CommentsPage {
	return CommentsPage{Comments: []Comment{}, Sort: "top", Unavailable: true}
}

// --- Parsing (pure) -------------------------------------------------------------------------------------------------

var countRe = regexp.MustCompile(`(?i)([\d.,]+)\s*([KMB])?`)
var leadingFloat = regexp.MustCompile(`^\d*\.?\d*`)

// ParseCount reads "1.2K" as 1200, "3M" as 3000000, "1,234" as 1234 and "" as 0.
func ParseCount(raw any) int {
	switch t := raw.(type) {
	case float64:
		if math.IsNaN(t) || math.IsInf(t, 0) {
			return 0
		}
		return int(math.Max(0, math.Floor(t+0.5)))
	case string:
		m := countRe.FindStringSubmatch(strings.ReplaceAll(t, " ", " "))
		if m == nil {
			return 0
		}
		unit := strings.ToUpper(m[2])
		var n float64
		if unit != "" {
			n, _ = strconv.ParseFloat(leadingFloat.FindString(strings.ReplaceAll(m[1], ",", "")), 64)
		} else {
			n, _ = strconv.ParseFloat(strings.NewReplacer(".", "", ",", "").Replace(m[1]), 64)
		}
		mult := map[string]float64{"K": 1e3, "M": 1e6, "B": 1e9}[unit]
		if mult == 0 {
			mult = 1
		}
		return int(math.Floor(n*mult + 0.5))
	}
	return 0
}

// ExtractJSONVar reads the JSON object assigned to name in a page's inline script (`var ytInitialData = {...};`);
// nil when there is none or it does not parse.
func ExtractJSONVar(html, name string) any {
	re := regexp.MustCompile(`(?:var |window\["|window\.)?` + regexp.QuoteMeta(name) + `"?\]?\s*=\s*\{`)
	loc := re.FindStringIndex(html)
	if loc == nil {
		return nil
	}
	start := loc[1] - 1
	depth, inStr := 0, false
	for i := start; i < len(html); i++ {
		ch := html[i]
		if inStr {
			if ch == '\\' {
				i++
			} else if ch == '"' {
				inStr = false
			}
			continue
		}
		switch ch {
		case '"':
			inStr = true
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				v, err := parseOrdered([]byte(html[start : i+1]))
				if err != nil {
					return nil
				}
				return v
			}
		}
	}
	return nil
}

// runsText is the text of a YouTube text object: simpleText, joined runs, or content.
func runsText(t any) string {
	switch v := t.(type) {
	case nil:
		return ""
	case string:
		return v
	}
	o := obj(t)
	if s, ok := isString(o.get("simpleText")); ok {
		return s
	}
	if runs := list(o.get("runs")); runs != nil {
		var b strings.Builder
		for _, r := range runs {
			if s, ok := isString(obj(r).get("text")); ok {
				b.WriteString(s)
			}
		}
		return b.String()
	}
	if s, ok := isString(o.get("content")); ok {
		return s
	}
	return ""
}

// tokenOf is the continuation token of an endpoint, "" when it has none.
func tokenOf(endpoint any) string {
	t := first(at(endpoint, "continuationCommand", "token"), at(endpoint, "continuationEndpoint", "continuationCommand", "token"))
	if s, ok := isString(t); ok {
		return s
	}
	return ""
}

var topRe = regexp.MustCompile(`(?i)top`)

// FindCommentsToken finds the top-comments token and the count in ytInitialData.
func FindCommentsToken(data any) (token, count string) {
	// The comments panel: its title header carries the count and a Top / Newest menu.
	walk(data, func(o *object) bool {
		panel := obj(o.get("engagementPanelSectionListRenderer"))
		if panel == nil || panel.get("panelIdentifier") != "engagement-panel-comments-section" {
			return false
		}
		header := at(panel, "header", "engagementPanelTitleHeaderRenderer")
		count = runsText(at(header, "contextualInfo"))
		items := list(at(header, "menu", "sortFilterSubMenuRenderer", "subMenuItems"))
		var top any
		for _, it := range items {
			if topRe.MatchString(text(obj(it).get("title"))) {
				top = it
				break
			}
		}
		if top == nil && len(items) > 0 {
			top = items[0]
		}
		token = tokenOf(at(top, "serviceEndpoint"))
		if token == "" {
			walk(panel.get("content"), func(c *object) bool {
				if t := tokenOf(at(c, "continuationItemRenderer", "continuationEndpoint")); t != "" {
					token = t
					return true
				}
				return false
			}, 0)
		}
		return true
	}, 0)
	if token != "" {
		return token, count
	}
	// Or the comments section under the video.
	walk(data, func(o *object) bool {
		section := obj(o.get("itemSectionRenderer"))
		if section == nil || section.get("sectionIdentifier") != "comment-item-section" {
			return false
		}
		for _, c := range list(section.get("contents")) {
			if t := tokenOf(at(c, "continuationItemRenderer", "continuationEndpoint")); t != "" {
				token = t
				return true
			}
		}
		return true
	}, 0)
	return token, count
}

// ReadWatchConfig reads the client config and the comments token from a watch page.
func ReadWatchConfig(html string) WatchConfig {
	str := func(key string) string {
		if m := regexp.MustCompile(`"` + key + `":"([^"]+)"`).FindStringSubmatch(html); m != nil {
			return m[1]
		}
		return ""
	}
	cfg := WatchConfig{APIKey: str("INNERTUBE_API_KEY"), VisitorData: str("VISITOR_DATA")}
	cfg.ClientVersion = str("INNERTUBE_CLIENT_VERSION")
	if cfg.ClientVersion == "" {
		cfg.ClientVersion = str("INNERTUBE_CONTEXT_CLIENT_VERSION")
	}
	if cfg.ClientVersion == "" {
		cfg.ClientVersion = fallbackClientVer
	}
	if data := ExtractJSONVar(html, "ytInitialData"); data != nil {
		cfg.Token, cfg.Count = FindCommentsToken(data)
	}
	cfg.Storyboard = readStoryboardSpec(html)
	cfg.PaidPromoMs = readPaidPromoMs(html)
	cfg.Captions = readCaptionTracks(html)
	return cfg
}

func https(u any) string {
	s, ok := isString(u)
	if !ok || s == "" {
		return ""
	}
	if strings.HasPrefix(s, "//") {
		return "https:" + s
	}
	return s
}

// fromEntity reads the current format: the thread names an entity that holds the comment.
func fromEntity(e *object, pinned bool) *Comment {
	p := obj(e.get("properties"))
	id, ok := isString(p.get("commentId"))
	if !ok {
		return nil
	}
	if lvl, ok := p.get("replyLevel").(float64); ok && lvl > 0 {
		return nil
	}
	toolbar := obj(e.get("toolbar"))
	author := obj(e.get("author"))
	return &Comment{
		ID:         id,
		Author:     text(first(author.get("displayName"), p.get("authorButtonA11y"))),
		AvatarURL:  https(first(author.get("avatarThumbnailUrl"), firstSource(e))),
		Text:       runsText(p.get("content")),
		Likes:      ParseCount(first(toolbar.get("likeCountNotliked"), toolbar.get("likeCountLiked"), "")),
		Published:  text(p.get("publishedTime")),
		ReplyCount: ParseCount(first(toolbar.get("replyCount"), "")),
		IsCreator:  truthy(author.get("isCreator")),
		Pinned:     pinned,
	}
}

// firstSource is e.avatar.image.sources[0].url.
func firstSource(e *object) any {
	srcs := list(at(e.get("avatar"), "image", "sources"))
	if len(srcs) == 0 {
		return nil
	}
	return obj(srcs[0]).get("url")
}

// fromRenderer reads the older format: everything on commentRenderer.
func fromRenderer(r *object) *Comment {
	id, ok := isString(r.get("commentId"))
	if !ok {
		return nil
	}
	thumbs := list(at(r.get("authorThumbnail"), "thumbnails"))
	avatar := ""
	if len(thumbs) > 0 {
		avatar = https(obj(thumbs[len(thumbs)-1]).get("url"))
	}
	votes := runsText(r.get("voteCount"))
	var likes any = votes
	if votes == "" {
		likes = first(r.get("likeCount"), "")
	}
	return &Comment{
		ID: id, Author: runsText(r.get("authorText")), AvatarURL: avatar, Text: runsText(r.get("contentText")),
		Likes: ParseCount(likes), Published: runsText(r.get("publishedTimeText")),
		ReplyCount: ParseCount(first(r.get("replyCount"), float64(0))),
		IsCreator:  truthy(r.get("authorIsChannelOwner")), Pinned: truthy(r.get("pinnedCommentBadge")),
	}
}

// ParseCommentsResponse reads one page of comments from a /youtubei/v1/next answer.
func ParseCommentsResponse(doc any) (comments []Comment, next string) {
	root := obj(doc)
	entities := map[string]*object{}
	var order []*object
	for _, m := range list(at(root, "frameworkUpdates", "entityBatchUpdate", "mutations")) {
		ce := obj(at(m, "payload", "commentEntityPayload"))
		if ce == nil {
			continue
		}
		if key, ok := isString(ce.get("key")); ok {
			if _, dup := entities[key]; !dup {
				order = append(order, ce)
			} else {
				for i, o := range order {
					if o == entities[key] {
						order[i] = ce
					}
				}
			}
			entities[key] = ce
		}
	}
	var items []any
	for _, ep := range list(root.get("onResponseReceivedEndpoints")) {
		action := obj(first(at(ep, "reloadContinuationItemsCommand"), at(ep, "appendContinuationItemsAction")))
		if action == nil || action.get("slot") == "RELOAD_CONTINUATION_SLOT_HEADER" {
			continue
		}
		items = append(items, list(action.get("continuationItems"))...)
	}
	comments = []Comment{}
	seen := map[string]bool{}
	for _, item := range items {
		if thread := obj(at(item, "commentThreadRenderer")); thread != nil {
			var c *Comment
			if vm := obj(at(thread, "commentViewModel", "commentViewModel")); vm != nil {
				entity := entities[text(vm.get("commentKey"))]
				if entity == nil {
					for _, e := range order {
						if id, ok := isString(vm.get("commentId")); ok && at(e, "properties", "commentId") == id {
							entity = e
							break
						}
					}
				}
				if entity != nil {
					c = fromEntity(entity, truthy(vm.get("pinnedText")) || thread.get("renderingPriority") == "RENDERING_PRIORITY_PINNED_COMMENT")
				}
			} else if r := obj(at(thread, "comment", "commentRenderer")); r != nil {
				c = fromRenderer(r)
			}
			if c != nil && !seen[c.ID] {
				seen[c.ID] = true
				comments = append(comments, *c)
			}
			continue
		}
		if cont := obj(at(item, "continuationItemRenderer")); cont != nil {
			t := tokenOf(cont.get("continuationEndpoint"))
			if t == "" {
				t = tokenOf(at(cont, "button", "buttonRenderer", "command"))
			}
			if t != "" {
				next = t
			}
		}
	}
	return comments, next
}

// --- Fetching -------------------------------------------------------------------------------------------------------

// Comments serves pages of comments with a 30 minute cache.
type Comments struct {
	HTTP *netguard.Client
	// Host is the YouTube origin (default DefaultYouTubeHost).
	Host string
	// Now is the clock (tests).
	Now func() time.Time
	// FetchPage and PostNext replace the real fetches (tests); nil means the real ones.
	FetchPage func(ctx context.Context, pageURL string) string
	PostNext  func(ctx context.Context, body any, cfg WatchConfig) (any, bool)
	// FetchText replaces the timed-text fetch of a caption track (tests).
	FetchText func(ctx context.Context, u string) ([]byte, bool)

	mu      sync.Mutex
	pages   map[string]cachedPage
	configs map[string]cachedConfig
	cues    map[string]cachedCues
	pageKey []string
	confKey []string
}

type cachedPage struct {
	at   time.Time
	page CommentsPage
}
type cachedConfig struct {
	at  time.Time
	cfg WatchConfig
}

func (c *Comments) now() time.Time {
	if c.Now != nil {
		return c.Now()
	}
	return time.Now()
}

func (c *Comments) host() string {
	if c.Host != "" {
		return strings.TrimRight(c.Host, "/")
	}
	return DefaultYouTubeHost
}

func (c *Comments) fetchPage(ctx context.Context, pageURL string) string {
	if c.FetchPage != nil {
		return c.FetchPage(ctx, pageURL)
	}
	return feeds.FetchYouTubePage(ctx, c.HTTP, pageURL)
}

func (c *Comments) postNext(ctx context.Context, body any, cfg WatchConfig) (any, bool) {
	if c.PostNext != nil {
		return c.PostNext(ctx, body, cfg)
	}
	u := c.host() + "/youtubei/v1/next?prettyPrint=false"
	if cfg.APIKey != "" {
		u += "&key=" + url.QueryEscape(cfg.APIKey)
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, false
	}
	res, err := c.HTTP.ThrottledFetch(ctx, u, netguard.Request{
		Method: "POST", Body: bytes.NewReader(raw), Timeout: 10 * time.Second,
		Headers: map[string]string{
			"User-Agent": netguard.BrowserUserAgent, "Content-Type": "application/json", "Cookie": "SOCS=CAI",
			"Accept-Language": "en-US,en;q=0.9", "Origin": "https://www.youtube.com",
			"X-Youtube-Client-Name": "1", "X-Youtube-Client-Version": cfg.ClientVersion,
		},
	})
	if err != nil {
		return nil, false
	}
	defer res.Body.Close()
	// A redirect is refused: the innertube endpoint never sends one.
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return nil, false
	}
	data, err := netguard.ReadCapped(res, maxInnertubeAnswer)
	if err != nil {
		return nil, false
	}
	doc, err := parseOrdered(data)
	if err != nil {
		return nil, false
	}
	return doc, true
}

func (c *Comments) config(ctx context.Context, videoID string) (WatchConfig, bool) {
	c.mu.Lock()
	hit, ok := c.configs[videoID]
	c.mu.Unlock()
	if ok && c.now().Sub(hit.at) < CommentsCacheTTL {
		return hit.cfg, true
	}
	page := c.fetchPage(ctx, c.host()+"/watch?v="+url.QueryEscape(videoID)+"&hl=en")
	if page == "" {
		return WatchConfig{}, false
	}
	cfg := ReadWatchConfig(page)
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.configs == nil {
		c.configs = map[string]cachedConfig{}
	}
	if _, exists := c.configs[videoID]; !exists {
		c.confKey = append(c.confKey, videoID)
	}
	c.configs[videoID] = cachedConfig{at: c.now(), cfg: cfg}
	for len(c.confKey) > maxCommentsCache {
		delete(c.configs, c.confKey[0])
		c.confKey = c.confKey[1:]
	}
	return cfg, true
}

// Get returns one page of a video's top comments: the first without a continuation, the next with one.
func (c *Comments) Get(ctx context.Context, videoID, continuation string) CommentsPage {
	if !IsVideoID(videoID) || (continuation != "" && !IsContinuation(continuation)) {
		return unavailable()
	}
	key := videoID + "|" + continuation
	c.mu.Lock()
	hit, ok := c.pages[key]
	c.mu.Unlock()
	if ok && c.now().Sub(hit.at) < CommentsCacheTTL {
		return hit.page
	}
	cfg, ok := c.config(ctx, videoID)
	token := continuation
	if token == "" {
		token = cfg.Token
	}
	if !ok || token == "" {
		return unavailable()
	}
	client := map[string]any{"clientName": "WEB", "clientVersion": cfg.ClientVersion, "hl": "en", "gl": "US"}
	if cfg.VisitorData != "" {
		client["visitorData"] = cfg.VisitorData
	}
	doc, ok := c.postNext(ctx, map[string]any{"context": map[string]any{"client": client}, "continuation": token}, cfg)
	if !ok || doc == nil {
		return unavailable()
	}
	comments, next := ParseCommentsResponse(doc)
	if len(comments) == 0 && continuation == "" {
		return unavailable()
	}
	page := CommentsPage{Comments: comments, Sort: "top"}
	if next != "" {
		page.Next = &next
	}
	if continuation == "" && cfg.Count != "" {
		page.Count = cfg.Count
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.pages == nil {
		c.pages = map[string]cachedPage{}
	}
	if _, exists := c.pages[key]; !exists {
		c.pageKey = append(c.pageKey, key)
	}
	c.pages[key] = cachedPage{at: c.now(), page: page}
	for len(c.pageKey) > maxCommentsCache {
		delete(c.pages, c.pageKey[0])
		c.pageKey = c.pageKey[1:]
	}
	return page
}
