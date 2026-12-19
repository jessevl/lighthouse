// @file guide.go
// @description The programme guide: what is on the lineup's channels now and next. Each pick names its channel in
// one of i.mjh.nz's XMLTV files ("SamsungTVPlus/gb#GBBC300003UQ"); every file named is fetched once per refresh,
// gzipped (at most 48 MB, unpacked or not), and read as it arrives. A file holds tens of thousands of programmes of
// which the lineup wants a few hundred, so each <programme> element is cut from the byte stream and only those of a
// wanted channel are parsed as XML; the rest are skipped by their channel attribute. The wanted channels' <channel>
// elements give their pictures (Guide.Logos), the app's logo for a channel iptv-org has none for. Kept are the programmes that end
// after half an hour ago and start before a day from now, at most 48 a channel, in time order. A file's programmes are
// kept with its ETag, and while the host says it has not changed (and the read is under 12 hours old) they are used
// again without a download. The guide served reaches 12 hours ahead of its rebuild: the app shows now, next and a
// few later. A file that fails leaves its channels without a guide; the app then shows the channel without programmes.
// Used by: service.go, routes.go.
package tv

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"sort"
	"strings"
	"time"

	"lighthouse/internal/outside"
)

// Programme is one entry of the guide. Times are ms since the epoch.
type Programme struct {
	Start       int64  `json:"start"`
	Stop        int64  `json:"stop"`
	Title       string `json:"title"`
	Subtitle    string `json:"subtitle,omitempty"`
	Description string `json:"description,omitempty"`
	Image       string `json:"image,omitempty"`
	Category    string `json:"category,omitempty"`
	Episode     string `json:"episode,omitempty"`
}

// Guide is the programmes by channel id (the lineup's, not the XMLTV file's), and the channels' pictures from the
// guide files (the app's fallback for a channel iptv-org has no logo for).
type Guide struct {
	Programmes map[string][]Programme `json:"programmes"`
	Logos      map[string]string      `json:"logos,omitempty"`
	CheckedAt  int64                  `json:"checked_at"`
}

// Listings is what one XMLTV file gives for the channels asked for: their programmes and their pictures.
type Listings struct {
	Programmes map[string][]Programme
	Icons      map[string]string
}

const (
	guideBehind    = 30 * time.Minute
	guideAhead     = 24 * time.Hour
	guideMaxCount  = 48
	guideFileMax   = 48 << 20
	descriptionCap = 600
	// guideServed is how far ahead of its rebuild the served guide reaches; guideUsable how old a guide may be and
	// still be served while a new one is made (it then still reaches 4 hours ahead).
	guideServed = 12 * time.Hour
	guideUsable = 8 * time.Hour
	// guideReuse is how long a file's programmes are used again while the host says it is unchanged.
	guideReuse = 12 * time.Hour
	// programmeMax is the largest <programme> element read; a bigger one fails the file.
	programmeMax = 1 << 20
)

// guideFile is one XMLTV file as last read: what the host said of its version, and the programmes kept from it.
type guideFile struct {
	since outside.Validators
	read  *Listings
	at    time.Time
}

// splitGuide turns "Plex/ca#id" into the file and the channel id.
func splitGuide(ref string) (file, id string, ok bool) {
	file, id, ok = strings.Cut(ref, "#")
	return file, id, ok && file != "" && id != "" && !strings.Contains(file, "..")
}

func (s *Service) buildGuide(ctx context.Context) (*Guide, error) {
	host := s.GuideHost
	if host == "" {
		host = DefaultGuideHost
	}
	// The channels each file is read for: XMLTV id → lineup id.
	byFile := map[string]map[string]string{}
	for _, p := range s.lineup() {
		file, id, ok := splitGuide(p.guideRef())
		if !ok {
			continue
		}
		if byFile[file] == nil {
			byFile[file] = map[string]string{}
		}
		byFile[file][id] = p.ID
	}
	if s.guideFiles == nil {
		s.guideFiles = map[string]*guideFile{}
	}
	now := s.now()
	from, to := now.Add(-guideBehind).UnixMilli(), now.Add(guideServed).UnixMilli()
	out := &Guide{Programmes: map[string][]Programme{}, Logos: map[string]string{}, CheckedAt: now.UnixMilli()}
	read := 0
	for file, wanted := range byFile {
		f, err := s.readGuideFile(ctx, host, file, wanted, now)
		if err != nil {
			continue
		}
		read++
		for id, icon := range f.read.Icons {
			out.Logos[id] = icon
		}
		for id, list := range f.read.Programmes {
			var keep []Programme
			for _, p := range list {
				if p.Stop > from && p.Start < to {
					keep = append(keep, p)
				}
			}
			if len(keep) > 0 {
				out.Programmes[id] = keep
			}
		}
	}
	if read == 0 && len(byFile) > 0 {
		return nil, errors.New("no guide file could be read")
	}
	return out, nil
}

// readGuideFile gives the file's programmes: those last read while the host says it is unchanged, else read anew.
func (s *Service) readGuideFile(ctx context.Context, host, file string, wanted map[string]string, now time.Time) (*guideFile, error) {
	last := s.guideFiles[file]
	var since outside.Validators
	if last != nil && now.Sub(last.at) < guideReuse {
		since = last.since
	}
	body, got, err := s.Client.Open(ctx, strings.TrimRight(host, "/")+"/"+file+".xml.gz", guideFileMax, indexTimeout, "application/gzip, application/xml", since)
	if errors.Is(err, outside.ErrNotModified) {
		return last, nil
	}
	if err != nil {
		return nil, err
	}
	defer body.Close()
	read, err := ReadXMLTV(body, wanted, now)
	if err != nil {
		return nil, err
	}
	f := &guideFile{since: got, read: read, at: now}
	s.guideFiles[file] = f
	return f, nil
}

type xmlProgramme struct {
	Start    string `xml:"start,attr"`
	Stop     string `xml:"stop,attr"`
	Channel  string `xml:"channel,attr"`
	Title    string `xml:"title"`
	SubTitle string `xml:"sub-title"`
	Desc     string `xml:"desc"`
	Category string `xml:"category"`
	Icon     struct {
		Src string `xml:"src,attr"`
	} `xml:"icon"`
	Episodes []struct {
		System string `xml:"system,attr"`
		Value  string `xml:",chardata"`
	} `xml:"episode-num"`
}

type xmlChannel struct {
	ID   string `xml:"id,attr"`
	Icon struct {
		Src string `xml:"src,attr"`
	} `xml:"icon"`
}

// ReadXMLTV reads an XMLTV document (gzipped or not) as it arrives and returns the programmes of the wanted channels
// (XMLTV id → the id to file them under) around `now`, in time order, and their pictures (https only).
func ReadXMLTV(body io.Reader, wanted map[string]string, now time.Time) (*Listings, error) {
	br := bufio.NewReaderSize(body, 64<<10)
	var r io.Reader = br
	if head, _ := br.Peek(2); len(head) == 2 && head[0] == 0x1f && head[1] == 0x8b {
		gz, err := gzip.NewReader(br)
		if err != nil {
			return nil, fmt.Errorf("unpack: %w", err)
		}
		defer gz.Close()
		r = io.LimitReader(gz, guideFileMax)
	}
	from, to := now.Add(-guideBehind), now.Add(guideAhead)
	out := map[string][]Programme{}
	icons := map[string]string{}
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 0, 64<<10), programmeMax)
	sc.Split(splitElements)
	for sc.Scan() {
		el := sc.Bytes()
		if bytes.HasPrefix(el, channelOpen) {
			var c xmlChannel
			if xml.Unmarshal(el, &c) == nil && strings.HasPrefix(c.Icon.Src, "https://") {
				if target, want := wanted[c.ID]; want {
					icons[target] = c.Icon.Src
				}
			}
			continue
		}
		raw, ok := channelAttr(el)
		target, want := "", false
		if ok && bytes.IndexByte(raw, '&') < 0 {
			// The usual case: the id needs no unescaping, and most programmes are dropped here, unparsed.
			if target, want = wanted[string(raw)]; !want {
				continue
			}
		}
		var p xmlProgramme
		dec := xml.NewDecoder(bytes.NewReader(el))
		dec.Strict = false
		if err := dec.Decode(&p); err != nil {
			continue
		}
		if !want {
			if target, want = wanted[p.Channel]; !want {
				continue
			}
		}
		start, err1 := parseXMLTVTime(p.Start)
		stop, err2 := parseXMLTVTime(p.Stop)
		if err1 != nil || err2 != nil || !stop.After(start) || !stop.After(from) || !start.Before(to) {
			continue
		}
		prog := Programme{
			Start: start.UnixMilli(), Stop: stop.UnixMilli(),
			Title: strings.TrimSpace(p.Title), Subtitle: strings.TrimSpace(p.SubTitle),
			Description: capText(strings.TrimSpace(p.Desc), descriptionCap), Category: strings.TrimSpace(p.Category),
		}
		if strings.HasPrefix(p.Icon.Src, "https://") {
			prog.Image = p.Icon.Src
		}
		for _, e := range p.Episodes {
			if strings.EqualFold(e.System, "onscreen") || strings.EqualFold(e.System, "SxxExx") {
				prog.Episode = strings.TrimSpace(e.Value)
			}
		}
		if prog.Title == "" {
			continue
		}
		out[target] = append(out[target], prog)
	}
	if err := sc.Err(); err != nil {
		return nil, fmt.Errorf("read: %w", err)
	}
	for id, list := range out {
		sort.Slice(list, func(i, j int) bool { return list[i].Start < list[j].Start })
		if len(list) > guideMaxCount {
			list = list[:guideMaxCount]
		}
		out[id] = list
	}
	return &Listings{Programmes: out, Icons: icons}, nil
}

var (
	programmeOpen  = []byte("<programme")
	programmeClose = []byte("</programme>")
	channelOpen    = []byte("<channel")
	channelClose   = []byte("</channel>")
)

// splitElements is a bufio.SplitFunc that yields each <channel>…</channel> and <programme>…</programme> element and
// drops everything else.
func splitElements(data []byte, atEOF bool) (int, []byte, error) {
	at := 0
	for {
		i := bytes.IndexByte(data[at:], '<')
		if i < 0 {
			if atEOF {
				return len(data), nil, nil
			}
			return len(data), nil, nil
		}
		i += at
		rest := data[i:]
		var closeTag []byte
		var open int
		switch {
		case bytes.HasPrefix(rest, programmeOpen):
			closeTag, open = programmeClose, len(programmeOpen)
		case bytes.HasPrefix(rest, channelOpen):
			closeTag, open = channelClose, len(channelOpen)
		case len(rest) < len(programmeOpen) && !atEOF && (bytes.HasPrefix(programmeOpen, rest) || bytes.HasPrefix(channelOpen, rest)):
			// The start of a tag cut by the read: wait for more.
			return i, nil, nil
		default:
			at = i + 1
			continue
		}
		after := i + open
		if after >= len(data) {
			if atEOF {
				return len(data), nil, nil
			}
			return i, nil, nil
		}
		if c := data[after]; c != ' ' && c != '\t' && c != '\n' && c != '\r' && c != '>' {
			at = after // "<programmes", "<channels" or the like
			continue
		}
		j := bytes.Index(data[after:], closeTag)
		if j < 0 {
			if atEOF {
				return len(data), nil, nil
			}
			return i, nil, nil
		}
		end := after + j + len(closeTag)
		return end, data[i:end], nil
	}
}

// channelAttr finds the channel attribute's raw value in the element's start tag.
func channelAttr(el []byte) ([]byte, bool) {
	tag := el
	if k := bytes.IndexByte(el, '>'); k >= 0 {
		tag = el[:k]
	}
	for at := 0; ; {
		k := bytes.Index(tag[at:], []byte("channel="))
		if k < 0 {
			return nil, false
		}
		k += at
		at = k + len("channel=")
		if k == 0 || (tag[k-1] != ' ' && tag[k-1] != '\t' && tag[k-1] != '\n' && tag[k-1] != '\r') || at >= len(tag) {
			continue
		}
		q := tag[at]
		if q != '"' && q != '\'' {
			continue
		}
		v := tag[at+1:]
		if e := bytes.IndexByte(v, q); e >= 0 {
			return v[:e], true
		}
		return nil, false
	}
}

// parseXMLTVTime reads "20261112120000 +0000" (the offset may be missing: UTC).
func parseXMLTVTime(v string) (time.Time, error) {
	v = strings.TrimSpace(v)
	if len(v) >= 20 {
		return time.Parse("20060102150405 -0700", v[:20])
	}
	if len(v) >= 14 {
		return time.Parse("20060102150405", v[:14])
	}
	return time.Time{}, errors.New("short time")
}

func capText(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return strings.TrimSpace(string(r[:max-1])) + "…"
}
