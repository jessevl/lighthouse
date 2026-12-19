// @file service.go
// @description The TV lineup and its programme guide as the app gets them. The lineup: iptv-org's index is fetched
// (a fixed outside service, through internal/outside), resolved against the curated lineup (resolve.go), and every
// stream kept is tried from the server; a playlist that does not answer with an HLS playlist goes, and a channel with
// no stream left is not offered at all (most often it is geo-blocked here). The guide: the XMLTV files the lineup's
// picks name are fetched and read for those channels (guide.go). Each is kept in memory, the lineup for 12 hours and
// the guide for 4; once old, a request still gets the kept one while a fresh one is made beside it (the guide only
// while it still reaches far enough ahead), a failed refresh keeps the old one, and the very first request waits.
// Rebuilding is made cheap: every file is read as it arrives, keeping only the lineup's channels, and asked for again
// with its ETag, so an unchanged file (iptv-org's change about once a day) is neither downloaded nor read; only the
// stream checks run again. What is served is made once per rebuild (serve.go).
// Picks that play through Samsung TV Plus or the Roku Channel (lineup.go, Via) are asked of the redirect service at
// each rebuild, and its answer is kept only on the service's own hosts. A stream is checked down to a segment
// (answers): CDNs that refuse a country often do so only there.
// Stream addresses come from a third party's list, so they are fetched through SafeFetch, like a feed.
// Used by: routes.go, internal/server.
package tv

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/url"
	"strings"
	"sync"
	"time"

	"lighthouse/internal/netguard"
	"lighthouse/internal/outside"
)

// DefaultHost is iptv-org's API; DefaultGuideHost serves the XMLTV files the picks name; DefaultJumpHost is i.mjh.nz's
// redirect service, which knows where a Samsung TV Plus or Roku Channel channel plays now.
const (
	DefaultHost      = "https://iptv-org.github.io/api"
	DefaultGuideHost = "https://i.mjh.nz"
	DefaultJumpHost  = "https://jmp2.uk"
)

const (
	lineupEvery   = 12 * time.Hour
	guideEvery    = 4 * time.Hour
	indexMax      = 48 << 20
	indexTimeout  = 60 * time.Second
	probeTimeout  = 10 * time.Second
	probeMax      = 64 << 10
	probeParallel = 4
	// probeGap paces the stream checks per host: three small requests a stream, to hosts that serve millions.
	probeGap = 150 * time.Millisecond
)

// Listing is the lineup as served: the channels on air and when they were checked.
type Listing struct {
	Channels  []Channel `json:"channels"`
	CheckedAt int64     `json:"checked_at"`
}

// ErrUnavailable means nothing could be made and nothing is kept.
var ErrUnavailable = errors.New("could not be fetched")

// keeper holds one thing made from outside data: served while fresh, served and remade beside the request once old.
// Older than maxStale (0: never), it is no use any more, and a request waits for the new one like the first does.
type keeper[T any] struct {
	mu      sync.Mutex
	value   *T
	at      time.Time
	running chan struct{}
}

func (k *keeper[T]) get(ctx context.Context, now time.Time, every, maxStale time.Duration, build func(context.Context) (*T, error)) (*T, error) {
	k.mu.Lock()
	value := k.value
	var wait chan struct{}
	if value == nil || now.Sub(k.at) > every {
		if k.running == nil {
			k.running = make(chan struct{})
			go k.refresh(now, build, k.running)
		}
		wait = k.running
	}
	usable := value != nil && (maxStale == 0 || now.Sub(k.at) <= maxStale)
	k.mu.Unlock()
	if usable {
		return value, nil
	}
	select {
	case <-wait:
	case <-ctx.Done():
		if value != nil {
			return value, nil
		}
		return nil, ctx.Err()
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.value == nil {
		return nil, ErrUnavailable
	}
	return k.value, nil
}

func (k *keeper[T]) refresh(now time.Time, build func(context.Context) (*T, error), done chan struct{}) {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancel()
	value, err := build(ctx)
	k.mu.Lock()
	if err == nil {
		k.value, k.at = value, now
	}
	k.running = nil
	k.mu.Unlock()
	close(done)
}

// Service keeps the lineup and the guide.
type Service struct {
	Client *outside.Client
	// Host is the index's base, GuideHost the XMLTV files' (tests point them at stubs); empty means the defaults.
	Host      string
	GuideHost string
	JumpHost  string
	// Now is the clock (tests).
	Now func() time.Time
	// Lineup overrides the curated lineup (tests).
	Lineup []Pick
	// Probe overrides the stream check (tests); nil is answers.
	Probe func(ctx context.Context, url string) bool

	listing keeper[Listing]
	guide   keeper[Guide]

	// What was last read of each file (touched only by a rebuild, and one runs at a time).
	streams    indexFile[IndexStream]
	feeds      indexFile[IndexFeed]
	logos      indexFile[IndexLogo]
	guideFiles map[string]*guideFile

	// The served bytes, made once per rebuild (serve.go).
	listingOut packer
	guideOut   packer
}

func (s *Service) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

func (s *Service) lineup() []Pick {
	if s.Lineup != nil {
		return s.Lineup
	}
	return Lineup
}

// Listing returns the lineup.
func (s *Service) Listing(ctx context.Context) (*Listing, error) {
	return s.listing.get(ctx, s.now(), lineupEvery, 0, s.buildListing)
}

// Guide returns the programme guide of the lineup's channels.
func (s *Service) Guide(ctx context.Context) (*Guide, error) {
	return s.guide.get(ctx, s.now(), guideEvery, guideUsable, s.buildGuide)
}

// indexFile is one of iptv-org's files as last read: what the host said of its version, and its rows for the lineup.
type indexFile[T any] struct {
	since outside.Validators
	rows  []T
	read  bool
}

// refresh reads the file again, unless the host answers that it has not changed since the last read.
func (f *indexFile[T]) refresh(ctx context.Context, s *Service, name string, keep func(*T) bool) error {
	host := s.Host
	if host == "" {
		host = DefaultHost
	}
	var since outside.Validators
	if f.read {
		since = f.since
	}
	body, got, err := s.Client.Open(ctx, strings.TrimRight(host, "/")+"/"+name, indexMax, indexTimeout, "application/json", since)
	if errors.Is(err, outside.ErrNotModified) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("fetch %s: %w", name, err)
	}
	defer body.Close()
	rows, err := ReadRows(body, keep)
	if err != nil {
		return fmt.Errorf("read %s: %w", name, err)
	}
	f.since, f.rows, f.read = got, rows, true
	return nil
}

func (s *Service) buildListing(ctx context.Context) (*Listing, error) {
	want := map[string]bool{}
	for _, p := range s.lineup() {
		want[p.ID] = true
	}
	if err := s.streams.refresh(ctx, s, "streams.json", func(r *IndexStream) bool { return r.Channel != nil && want[*r.Channel] }); err != nil {
		return nil, err
	}
	if err := s.feeds.refresh(ctx, s, "feeds.json", func(r *IndexFeed) bool { return want[r.Channel] }); err != nil {
		return nil, err
	}
	if err := s.logos.refresh(ctx, s, "logos.json", func(r *IndexLogo) bool { return want[r.Channel] }); err != nil {
		return nil, err
	}
	ix := Index{Streams: s.streams.rows, Feeds: s.feeds.rows, Logos: s.logos.rows}
	channels := Resolve(s.lineup(), ix)
	picks := map[string]Pick{}
	for _, p := range s.lineup() {
		picks[p.ID] = p
	}
	working := make([][]string, len(channels))
	codecs := make([][]string, len(channels))
	sem := make(chan struct{}, probeParallel)
	var wg sync.WaitGroup
	for i, ch := range channels {
		wg.Add(1)
		go func(i int, ch Channel) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			probe := s.answers
			if s.Probe != nil {
				probe = func(ctx context.Context, u string) (bool, string) { return s.Probe(ctx, u), "" }
			}
			streams := ch.Streams
			if ch.via != "" {
				// The service's own stream first: the guide is read from the same service.
				if u, ok := s.jump(ctx, picks[ch.ID]); ok {
					streams = append([]string{u}, streams...)
				}
			}
			for _, u := range streams {
				if ok, c := probe(ctx, u); ok {
					working[i] = append(working[i], u)
					codecs[i] = append(codecs[i], c)
				}
			}
		}(i, ch)
	}
	wg.Wait()
	// A channel none of whose streams answered is not offered (most often geo-blocked from here).
	on := make([]Channel, 0, len(channels))
	for i, ch := range channels {
		if len(working[i]) > 0 {
			ch.Streams = working[i]
			ch.Codecs = codecs[i]
			on = append(on, ch)
		}
	}
	return &Listing{Channels: on, CheckedAt: s.now().UnixMilli()}, nil
}

// jumpPaths are the redirect service's names for a channel, by the XMLTV file's service.
var jumpPaths = map[string]func(id string) string{
	"SamsungTVPlus": func(id string) string { return "stvp-" + id },
	"Roku":          func(id string) string { return "rok-" + id + ".m3u8" },
}

// jump asks the redirect service where the pick's channel plays now, and gives the address only when it is one of the
// pick's allowed hosts (the service's own).
func (s *Service) jump(ctx context.Context, p Pick) (string, bool) {
	file, id, ok := splitGuide(p.Via)
	service, _, _ := strings.Cut(file, "/")
	path := jumpPaths[service]
	if !ok || path == nil {
		return "", false
	}
	host := s.JumpHost
	if host == "" {
		host = DefaultJumpHost
	}
	from := strings.TrimRight(host, "/") + "/" + path(id)
	res, err := s.Client.Guard.SafeFetch(ctx, from, netguard.Request{Timeout: probeTimeout, Redirect: "manual", Headers: map[string]string{"User-Agent": s.Client.UserAgent}})
	if err != nil {
		return "", false
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 4096))
	res.Body.Close()
	if res.StatusCode < 300 || res.StatusCode > 399 {
		return "", false
	}
	base, err := url.Parse(from)
	if err != nil {
		return "", false
	}
	to, err := base.Parse(res.Header.Get("Location"))
	if err != nil || !p.allows(to.String()) {
		return "", false
	}
	return to.String(), true
}

// answers reports whether a stream plays from here now, and its codecs: the playlist must be HLS; a master playlist's
// first rendition is followed to its media playlist, which must not be encrypted (browsers' own HLS players, Safari's
// aside, do not decrypt), and the newest segment in it must answer. A stream whose playlist answers but whose segments
// are refused (a CDN that checks the country only there) is left out with it.
func (s *Service) answers(ctx context.Context, u string) (bool, string) {
	body, at, ok := s.playlist(ctx, u)
	if !ok {
		return false, ""
	}
	codecs := ""
	if strings.Contains(body, "#EXT-X-STREAM-INF") {
		codecs = firstCodecs(body)
		next, ok := firstURI(at, body)
		if !ok {
			return false, codecs
		}
		if body, at, ok = s.playlist(ctx, next); !ok {
			return false, codecs
		}
	}
	if strings.Contains(body, "METHOD=AES-128") || strings.Contains(body, "METHOD=SAMPLE-AES") {
		return false, codecs
	}
	seg, ok := lastURI(at, body)
	if !ok {
		return false, codecs
	}
	res, err := s.Client.Guard.SafeFetch(ctx, seg, netguard.Request{Timeout: probeTimeout, DomainDelay: probeGap, Headers: map[string]string{"User-Agent": s.Client.UserAgent, "Range": "bytes=0-1023"}})
	if err != nil {
		return false, codecs
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 2048))
	res.Body.Close()
	return res.StatusCode >= 200 && res.StatusCode <= 299, codecs
}

// playlist fetches an HLS playlist and gives it with the address it came from in the end (after redirects).
func (s *Service) playlist(ctx context.Context, u string) (string, *url.URL, bool) {
	res, err := s.Client.Guard.SafeFetch(ctx, u, netguard.Request{Timeout: probeTimeout, DomainDelay: probeGap, Headers: map[string]string{"User-Agent": s.Client.UserAgent}})
	if err != nil {
		return "", nil, false
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return "", nil, false
	}
	head, _ := io.ReadAll(io.LimitReader(res.Body, probeMax))
	body := string(head)
	if !strings.Contains(body, "#EXTM3U") {
		return "", nil, false
	}
	at := res.Request.URL
	if at == nil {
		at, _ = url.Parse(u)
	}
	return body, at, at != nil
}

// firstCodecs is the CODECS of a master playlist's first rendition.
func firstCodecs(body string) string {
	for _, line := range strings.Split(body, "\n") {
		if !strings.HasPrefix(line, "#EXT-X-STREAM-INF") {
			continue
		}
		if _, rest, ok := strings.Cut(line, `CODECS="`); ok {
			c, _, _ := strings.Cut(rest, `"`)
			return c
		}
		return ""
	}
	return ""
}

// firstURI and lastURI are a playlist's first and last address (a rendition, a segment), against where it came from.
func firstURI(at *url.URL, body string) (string, bool) {
	for _, line := range strings.Split(body, "\n") {
		if line = strings.TrimSpace(line); line != "" && !strings.HasPrefix(line, "#") {
			return resolveURI(at, line)
		}
	}
	return "", false
}

func lastURI(at *url.URL, body string) (string, bool) {
	lines := strings.Split(body, "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		if line := strings.TrimSpace(lines[i]); line != "" && !strings.HasPrefix(line, "#") {
			return resolveURI(at, line)
		}
	}
	return "", false
}

func resolveURI(at *url.URL, ref string) (string, bool) {
	u, err := at.Parse(ref)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") {
		return "", false
	}
	return u.String(), true
}
