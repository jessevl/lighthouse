// @file icons.go
// @description Favicon discovery and storage: link tags of the site's page, then its root page, /favicon.ico, the Apple touch icons and last of all Google's favicon service, every fetch through SafeFetch with per-domain pacing. Icons are stored once by the SHA-256 of their data URI and linked to feeds in feed_icons.
// Used by: Service.Refresh (a feed without an icon), the feed routes (a new feed, OPML import).
//
// A failure is never an error to the caller: the feed simply has no icon yet, and the next refresh tries again.
package feeds

import (
	"bytes"
	"context"
	"encoding/base64"
	"io"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"golang.org/x/net/html"

	"lighthouse/internal/feedkit"
	"lighthouse/internal/netguard"
)

// IconData is an icon as a data URI and its type.
type IconData struct {
	Data     string
	MimeType string
}

// DiscoverAndStoreIcon finds an icon for the site and links it to the feed.
func (s *Service) DiscoverAndStoreIcon(ctx context.Context, feedID, siteURL string) {
	if siteURL == "" {
		return
	}
	icon := s.discoverIcon(ctx, siteURL)
	if icon == nil {
		s.Log.Debug("No icon found", "feed_id", feedID, "site_url", siteURL)
		return
	}
	hash := feedkit.ContentHash(icon.Data)
	err := s.App.RunInTransaction(func(tx core.App) error {
		var iconID string
		err := tx.DB().NewQuery(`SELECT id FROM icons WHERE hash = {:h}`).Bind(dbx.Params{"h": hash}).Row(&iconID)
		if err != nil {
			col, err := tx.FindCollectionByNameOrId("icons")
			if err != nil {
				return err
			}
			rec := core.NewRecord(col)
			rec.Set("data", icon.Data)
			rec.Set("mime_type", icon.MimeType)
			rec.Set("hash", hash)
			if err := tx.Save(rec); err != nil {
				return err
			}
			iconID = rec.Id
		}
		var linkID string
		if tx.DB().NewQuery(`SELECT id FROM feed_icons WHERE feed_id = {:f}`).Bind(dbx.Params{"f": feedID}).Row(&linkID) == nil {
			_, err := exec(tx, `UPDATE feed_icons SET icon_id = {:i} WHERE id = {:id}`, dbx.Params{"i": iconID, "id": linkID})
			return err
		}
		col, err := tx.FindCollectionByNameOrId("feed_icons")
		if err != nil {
			return err
		}
		rec := core.NewRecord(col)
		rec.Set("feed_id", feedID)
		rec.Set("icon_id", iconID)
		return tx.Save(rec)
	})
	if err != nil {
		s.Log.Warn("Icon discovery failed", "feed_id", feedID, "error", err)
		return
	}
	s.Log.Debug("Icon stored", "feed_id", feedID)
}

// discoverIcon tries the strategies in order.
func (s *Service) discoverIcon(ctx context.Context, siteURL string) *IconData {
	base, err := url.Parse(siteURL)
	if err != nil || base.Scheme == "" || base.Host == "" {
		return nil
	}
	origin := base.Scheme + "://" + base.Host
	try := func(pageURL string, pageBase *url.URL) *IconData {
		for _, iconURL := range s.findIconsInHTML(ctx, pageURL) {
			if d := s.fetchIconAsDataURI(ctx, iconURL, pageBase); d != nil {
				return d
			}
		}
		return nil
	}
	// 1. <link rel="icon"> in the site URL's HTML; 2. in the root page when the URL has a path.
	if d := try(base.String(), base); d != nil {
		return d
	}
	if base.Path != "/" && base.Path != "" {
		root, _ := url.Parse(origin + "/")
		if d := try(root.String(), root); d != nil {
			return d
		}
	}
	// 3-5. The well-known files, 6. Google's favicon service as the last resort (never told about a private name).
	candidates := []string{origin + "/favicon.ico", origin + "/apple-touch-icon.png", origin + "/apple-touch-icon-precomposed.png"}
	if s.HTTP.ValidateFeedURL(origin) == nil {
		candidates = append(candidates, "https://www.google.com/s2/favicons?sz=64&domain_url="+url.QueryEscape(origin))
	}
	for _, u := range candidates {
		if d := s.fetchIconAsDataURI(ctx, u, base); d != nil {
			return d
		}
	}
	return nil
}

type iconCandidate struct {
	url      string
	size     int
	priority int
}

var sizesRe = regexp.MustCompile(`(?i)^(\d+)x\d+$`)

// findIconsInHTML lists the icon URLs of a page, best first: apple-touch-icon, then icons of 32 px and up by size,
// then the rest.
func (s *Service) findIconsInHTML(ctx context.Context, pageURL string) []string {
	res, err := s.HTTP.SafeFetch(ctx, pageURL, netguard.Request{Headers: netguard.HTMLFetchHeaders("", "", ""), Timeout: 10 * time.Second})
	if err != nil {
		return nil
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 || !strings.Contains(res.Header.Get("Content-Type"), "html") {
		return nil
	}
	body, err := netguard.ReadTextCapped(res, netguard.MaxHTMLBytes)
	if err != nil {
		return nil
	}
	return iconLinks(body)
}

// iconLinks reads <link rel="...icon..."> tags with a real tokenizer.
func iconLinks(page string) []string {
	var icons []iconCandidate
	z := html.NewTokenizer(strings.NewReader(page))
	for {
		tt := z.Next()
		if tt == html.ErrorToken {
			break
		}
		if tt != html.StartTagToken && tt != html.SelfClosingTagToken {
			continue
		}
		name, hasAttr := z.TagName()
		if string(name) != "link" {
			continue
		}
		attrs := map[string]string{}
		for hasAttr {
			var k, v []byte
			k, v, hasAttr = z.TagAttr()
			attrs[string(k)] = string(v)
		}
		rel := strings.ToLower(attrs["rel"])
		href := strings.TrimSpace(attrs["href"])
		if rel == "" || href == "" {
			continue
		}
		size := 0
		if m := sizesRe.FindStringSubmatch(strings.TrimSpace(attrs["sizes"])); m != nil {
			size, _ = strconv.Atoi(m[1])
		}
		switch {
		case strings.Contains(rel, "apple-touch-icon"):
			if size == 0 {
				size = 180
			}
			icons = append(icons, iconCandidate{href, size, 1})
		case strings.Contains(rel, "icon"):
			p := 3
			if size >= 32 {
				p = 2
			}
			icons = append(icons, iconCandidate{href, size, p})
		}
	}
	sort.SliceStable(icons, func(i, j int) bool {
		if icons[i].priority != icons[j].priority {
			return icons[i].priority < icons[j].priority
		}
		return icons[i].size > icons[j].size
	})
	out := make([]string, len(icons))
	for i, c := range icons {
		out[i] = c.url
	}
	return out
}

var dataMimeRe = regexp.MustCompile(`^data:([^;,]+)`)

// fetchIconAsDataURI fetches an icon and returns it as a data URI. Anything under 50 bytes (a 404 page, an empty
// file) or over 2 MB is refused; the type comes from the bytes before the Content-Type header.
func (s *Service) fetchIconAsDataURI(ctx context.Context, rawURL string, base *url.URL) *IconData {
	if strings.HasPrefix(rawURL, "data:") {
		if m := dataMimeRe.FindStringSubmatch(rawURL); m != nil && strings.HasPrefix(m[1], "image/") {
			return &IconData{Data: rawURL, MimeType: m[1]}
		}
		return nil
	}
	ref, err := base.Parse(rawURL)
	if err != nil {
		return nil
	}
	res, err := s.HTTP.SafeFetch(ctx, ref.String(), netguard.Request{
		Headers: map[string]string{"User-Agent": netguard.BrowserUserAgent, "Accept": "image/*, */*"}, Timeout: 10 * time.Second,
	})
	if err != nil {
		return nil
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return nil
	}
	mimeType := strings.TrimSpace(strings.SplitN(res.Header.Get("Content-Type"), ";", 2)[0])
	// Read one byte past the limit to know it was too large.
	buf, err := io.ReadAll(io.LimitReader(res.Body, 2_000_001))
	if err != nil || len(buf) < 50 || len(buf) > 2_000_000 {
		return nil
	}
	detected := DetectImageMime(buf)
	effective := detected
	if effective == "" {
		effective = mimeType
	}
	if !strings.HasPrefix(effective, "image/") && effective != "application/octet-stream" {
		if detected == "" {
			return nil
		}
		effective = detected
	}
	if effective == "" || effective == "application/octet-stream" {
		return nil
	}
	return &IconData{Data: "data:" + effective + ";base64," + base64.StdEncoding.EncodeToString(buf), MimeType: effective}
}

// DetectImageMime names an image type from its first bytes, "" when it is not one.
func DetectImageMime(b []byte) string {
	if len(b) < 4 {
		return ""
	}
	switch {
	case b[0] == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G':
		return "image/png"
	case b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF:
		return "image/jpeg"
	case b[0] == 'G' && b[1] == 'I' && b[2] == 'F':
		return "image/gif"
	case b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && len(b) >= 12 && b[8] == 'W' && b[9] == 'E':
		return "image/webp"
	case b[0] == 0 && b[1] == 0 && (b[2] == 1 || b[2] == 2) && b[3] == 0:
		return "image/x-icon"
	case b[0] == 'B' && b[1] == 'M':
		return "image/bmp"
	}
	head := b
	if len(head) > 512 {
		head = head[:512]
	}
	if bytes.Contains(head, []byte("<svg")) {
		return "image/svg+xml"
	}
	return ""
}
