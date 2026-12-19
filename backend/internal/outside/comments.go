// @file comments.go
// @description Hacker News (through Algolia) and Reddit comment threads, fetched by the server so the browser talks only to Lighthouse.
// Used by: routes.go.
//
// Caching: a thread is kept 5 minutes in memory (comments change slowly and the reader opens the same story several
// times: header chip, reading panel, full thread), at most 500 threads per service; failures are not cached. Pacing:
// 100 ms between Algolia calls, 1 s between Reddit calls (client.go). Reads are capped at 8 MiB; each call has a 10 s
// timeout.
package outside

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"time"
)

// Hosts are the bases of the services; tests point them at stub servers.
type Hosts struct {
	Algolia string
	Reddit  string
	// Wiktionary is the dictionary's base; empty is the real one (DefaultWiktionary).
	Wiktionary string
}

// DefaultHosts are the real services.
var DefaultHosts = Hosts{Algolia: "https://hn.algolia.com", Reddit: "https://www.reddit.com"}

const (
	commentsTTL     = 5 * time.Minute
	commentsMax     = 500
	commentsBodyMax = 8 << 20
	commentsTimeout = 10 * time.Second
)

// Comments fetches and caches comment threads.
type Comments struct {
	Client *Client
	Hosts  Hosts

	hn     Cache[*HNThread]
	reddit Cache[*RedditThread]
}

// NewComments returns the service on a client.
func NewComments(c *Client, hosts Hosts) *Comments {
	return &Comments{
		Client: c, Hosts: hosts,
		hn:     Cache[*HNThread]{TTL: commentsTTL, Max: commentsMax},
		reddit: Cache[*RedditThread]{TTL: commentsTTL, Max: commentsMax},
	}
}

// ---- Hacker News -------------------------------------------------------------

// HNStory is the story header. Field names are the frontend's HNItem.
type HNStory struct {
	ID          int64  `json:"id"`
	Type        string `json:"type"`
	By          string `json:"by,omitempty"`
	Time        int64  `json:"time"`
	Title       string `json:"title,omitempty"`
	URL         string `json:"url,omitempty"`
	Text        string `json:"text,omitempty"`
	Score       *int   `json:"score,omitempty"`
	Descendants int    `json:"descendants"`
}

// HNComment is one comment with its replies. Field names are the frontend's HNComment.
type HNComment struct {
	ID       int64       `json:"id"`
	By       string      `json:"by"`
	Time     int64       `json:"time"`
	Text     string      `json:"text"`
	Parent   int64       `json:"parent"`
	Depth    int         `json:"depth"`
	Children []HNComment `json:"children,omitempty"`
}

// HNThread is the answer of GET /v1/comments/hn/{id}.
type HNThread struct {
	Story    *HNStory    `json:"story"`
	Comments []HNComment `json:"comments"`
}

type algoliaItem struct {
	ID        int64         `json:"id"`
	CreatedAt string        `json:"created_at"`
	Author    *string       `json:"author"`
	Title     *string       `json:"title"`
	URL       *string       `json:"url"`
	Text      *string       `json:"text"`
	Points    *int          `json:"points"`
	ParentID  *int64        `json:"parent_id"`
	Children  []algoliaItem `json:"children"`
}

func str(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func unixOf(created string) int64 {
	t, err := time.Parse(time.RFC3339Nano, created)
	if err != nil {
		return 0
	}
	return t.Unix()
}

func countDescendants(children []algoliaItem) int {
	n := 0
	for _, c := range children {
		n += 1 + countDescendants(c.Children)
	}
	return n
}

func convertComment(item algoliaItem, depth int) HNComment {
	c := HNComment{ID: item.ID, By: "[deleted]", Time: unixOf(item.CreatedAt), Text: str(item.Text), Depth: depth}
	if a := str(item.Author); a != "" {
		c.By = a
	}
	if item.ParentID != nil {
		c.Parent = *item.ParentID
	}
	for _, ch := range item.Children {
		c.Children = append(c.Children, convertComment(ch, depth+1))
	}
	return c
}

// buildHNThread shapes an Algolia item. Top-level comments without an author (deleted) are dropped with their replies; nested
// ones stay as "[deleted]" so the replies under them keep their place.
func buildHNThread(item algoliaItem) *HNThread {
	story := &HNStory{
		ID: item.ID, Type: "story", By: str(item.Author), Time: unixOf(item.CreatedAt),
		Title: str(item.Title), URL: str(item.URL), Text: str(item.Text), Score: item.Points,
		Descendants: countDescendants(item.Children),
	}
	comments := []HNComment{}
	for _, ch := range item.Children {
		if str(ch.Author) != "" {
			comments = append(comments, convertComment(ch, 0))
		}
	}
	return &HNThread{Story: story, Comments: comments}
}

// HN returns the thread of a Hacker News item.
func (s *Comments) HN(ctx context.Context, id int64) (*HNThread, error) {
	// The fetch is shared by every caller waiting for this thread, so one caller leaving must not abort it.
	ctx = context.WithoutCancel(ctx)
	return s.hn.Do(strconv.FormatInt(id, 10), func() (*HNThread, error) {
		body, err := s.Client.Get(ctx, fmt.Sprintf("%s/api/v1/items/%d", s.Hosts.Algolia, id), commentsBodyMax, commentsTimeout, "application/json")
		if err != nil {
			return nil, err
		}
		var item algoliaItem
		if err := json.Unmarshal(body, &item); err != nil || item.ID == 0 {
			return nil, fmt.Errorf("%w: unexpected answer", ErrUnavailable)
		}
		return buildHNThread(item), nil
	})
}

// ---- Reddit ------------------------------------------------------------------

// RedditPost is the post header. Field names are the frontend's RedditPost.
type RedditPost struct {
	ID                    string  `json:"id"`
	Title                 string  `json:"title"`
	Author                string  `json:"author"`
	Selftext              string  `json:"selftext,omitempty"`
	SelftextHTML          string  `json:"selftext_html,omitempty"`
	URL                   string  `json:"url"`
	Permalink             string  `json:"permalink"`
	Score                 float64 `json:"score"`
	NumComments           float64 `json:"num_comments"`
	CreatedUTC            float64 `json:"created_utc"`
	Subreddit             string  `json:"subreddit"`
	SubredditNamePrefixed string  `json:"subreddit_name_prefixed"`
}

// RedditComment is one comment with its replies. Field names are the frontend's RedditComment.
type RedditComment struct {
	ID            string          `json:"id"`
	Author        string          `json:"author"`
	Body          string          `json:"body"`
	BodyHTML      string          `json:"body_html"`
	CreatedUTC    float64         `json:"created_utc"`
	Score         float64         `json:"score"`
	Replies       []RedditComment `json:"replies,omitempty"`
	Depth         int             `json:"depth"`
	IsSubmitter   bool            `json:"is_submitter"`
	Distinguished string          `json:"distinguished,omitempty"`
	Stickied      bool            `json:"stickied"`
	Permalink     string          `json:"permalink"`
}

// RedditThread is the answer of GET /v1/comments/reddit/{subreddit}/{postId}.
type RedditThread struct {
	Post     *RedditPost     `json:"post"`
	Comments []RedditComment `json:"comments"`
}

// obj reads fields of a decoded JSON object without panicking on odd types.
type obj map[string]any

func (o obj) s(k string) string  { v, _ := o[k].(string); return v }
func (o obj) f(k string) float64 { v, _ := o[k].(float64); return v }
func (o obj) b(k string) bool    { v, _ := o[k].(bool); return v }
func (o obj) o(k string) obj     { v, _ := o[k].(map[string]any); return obj(v) }
func (o obj) a(k string) []any   { v, _ := o[k].([]any); return v }

func orDeleted(s string) string {
	if s == "" {
		return "[deleted]"
	}
	return s
}

// parseRedditListing reads the t1 children of a listing, recursively through replies ("" when there are none).
func parseRedditListing(listing obj, depth int) []RedditComment {
	var out []RedditComment
	for _, c := range listing.o("data").a("children") {
		child := obj(nil)
		if m, ok := c.(map[string]any); ok {
			child = obj(m)
		}
		if child.s("kind") != "t1" {
			continue
		}
		d := child.o("data")
		rc := RedditComment{
			ID: d.s("id"), Author: orDeleted(d.s("author")), Body: d.s("body"), BodyHTML: d.s("body_html"),
			CreatedUTC: d.f("created_utc"), Score: d.f("score"), Depth: depth, IsSubmitter: d.b("is_submitter"),
			Distinguished: d.s("distinguished"), Stickied: d.b("stickied"), Permalink: "https://reddit.com" + d.s("permalink"),
		}
		if replies := d.o("replies"); replies != nil {
			rc.Replies = parseRedditListing(replies, depth+1)
		}
		out = append(out, rc)
	}
	return out
}

func buildRedditThread(data []any) (*RedditThread, bool) {
	if len(data) < 2 {
		return nil, false
	}
	first, _ := data[0].(map[string]any)
	second, _ := data[1].(map[string]any)
	if first == nil || second == nil {
		return nil, false
	}
	t := &RedditThread{Comments: parseRedditListing(obj(second), 0)}
	if t.Comments == nil {
		t.Comments = []RedditComment{}
	}
	if kids := obj(first).o("data").a("children"); len(kids) > 0 {
		if k, ok := kids[0].(map[string]any); ok {
			p := obj(k).o("data")
			if p != nil {
				t.Post = &RedditPost{
					ID: p.s("id"), Title: p.s("title"), Author: orDeleted(p.s("author")), Selftext: p.s("selftext"),
					SelftextHTML: p.s("selftext_html"), URL: p.s("url"), Permalink: "https://reddit.com" + p.s("permalink"),
					Score: p.f("score"), NumComments: p.f("num_comments"), CreatedUTC: p.f("created_utc"),
					Subreddit: p.s("subreddit"), SubredditNamePrefixed: p.s("subreddit_name_prefixed"),
				}
			}
		}
	}
	return t, true
}

// Reddit returns the thread of a post. subreddit and postID must already be validated (letters, digits, underscore).
func (s *Comments) Reddit(ctx context.Context, subreddit, postID string) (*RedditThread, error) {
	ctx = context.WithoutCancel(ctx)
	return s.reddit.Do(subreddit+"/"+postID, func() (*RedditThread, error) {
		u := fmt.Sprintf("%s/r/%s/comments/%s.json?%s", s.Hosts.Reddit, url.PathEscape(subreddit), url.PathEscape(postID),
			url.Values{"raw_json": {"1"}, "limit": {"100"}}.Encode())
		body, err := s.Client.Get(ctx, u, commentsBodyMax, commentsTimeout, "application/json")
		if err != nil {
			return nil, err
		}
		var data []any
		if err := json.Unmarshal(body, &data); err != nil {
			return nil, fmt.Errorf("%w: unexpected answer", ErrUnavailable)
		}
		t, ok := buildRedditThread(data)
		if !ok {
			return nil, fmt.Errorf("%w: unexpected answer", ErrUnavailable)
		}
		return t, nil
	})
}
