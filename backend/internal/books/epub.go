// @file epub.go
// @description Reads an EPUB (a ZIP of XML): title, author and the other Dublin Core fields from the OPF, the table of contents (EPUB 2 NCX or EPUB 3 nav) and the cover image.
// Used by: routes.go (upload), backfill.go, cover.go.
//
// Real EPUBs are odd, so the reader is tolerant where its tests pin it:
//   - the `<rootfile>` inside `<rootfiles>` is found (the wrapper must not shadow it); attribute order and quote
//     style do not matter; namespace prefixes are ignored; entities, including HTML ones, are decoded;
//   - a manifest href is URL-encoded and relative to the OPF while ZIP names are raw, so lookup tries the OPF-relative
//     and archive-absolute forms, raw and decoded, then the basename case-insensitively;
//   - a cover the manifest names but the archive lacks falls through to the next candidate, and finally to any
//     cover-looking raster image in the archive;
//   - ZIP checksums are not enforced (many files carry wrong ones), and a damaged XML file gives what could be
//     read up to the damage instead of an error.
//
// XML is read with encoding/xml in non-strict mode (a tolerant element list, see xmlDoc), the EPUB 3 nav document with
// golang.org/x/net/html (it is often not well-formed XML).
package books

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path"
	"regexp"
	"strings"

	"golang.org/x/net/html"
)

// EpubMetadata is what the OPF says about the book.
type EpubMetadata struct {
	Title       string
	Author      string
	Publisher   string
	Language    string
	Description string
	ISBN        string
	Tags        []string
	// Series and SeriesIndex come from calibre:series / calibre:series_index or EPUB 3's belongs-to-collection
	// (collection-type series, group-position). SeriesIndex is 0 when the book has no number.
	Series      string
	SeriesIndex float64
	// Extra holds any additional metadata (kept empty).
	Extra map[string]string
}

// TocEntry is one table-of-contents link.
type TocEntry struct {
	Title string
	Href  string
}

// ParsedEpub is the result of ParseEpub.
type ParsedEpub struct {
	Metadata  EpubMetadata
	TOC       []TocEntry
	Cover     []byte
	CoverMime string
}

// Limits so a hostile archive cannot exhaust memory: the XML files and the cover are read whole, nothing else is.
const (
	maxXMLBytes   = 16 << 20
	maxCoverBytes = 32 << 20
)

var (
	imageExtRe = regexp.MustCompile(`(?i)\.(jpe?g|png|gif|webp)$`)
	coverRe    = regexp.MustCompile(`(?i)cover`)
	isbnRe     = regexp.MustCompile(`^(97[89])?\d{9}[\dXx]$`)
	isbnStrip  = regexp.MustCompile(`[-\s]`)
)

// ---------------------------------------------------------------------------
// Tolerant XML: a flat list of elements in document order
// ---------------------------------------------------------------------------

type xmlElem struct {
	name   string            // local name, lowercased
	attrs  map[string]string // local attribute names, lowercased
	text   string            // all character data inside, markup stripped, entities decoded
	inMeta bool              // inside a <metadata> element
}

type xmlDoc struct{ elems []*xmlElem }

// parseXML never fails: on a syntax error it keeps what was read before it. Elements still open at that point keep
// the text collected so far.
func parseXML(data []byte) *xmlDoc {
	data = bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))
	dec := xml.NewDecoder(bytes.NewReader(data))
	dec.Strict = false
	dec.Entity = xml.HTMLEntity
	// Other declared encodings are read as UTF-8; invalid bytes become U+FFFD in the text, which is harmless.
	dec.CharsetReader = func(_ string, in io.Reader) (io.Reader, error) { return in, nil }

	doc := &xmlDoc{}
	var stack []*xmlElem
	metaDepth := 0
	for {
		tok, err := dec.Token()
		if err != nil {
			return doc
		}
		switch t := tok.(type) {
		case xml.StartElement:
			el := &xmlElem{name: strings.ToLower(t.Name.Local), attrs: map[string]string{}}
			for _, a := range t.Attr {
				el.attrs[strings.ToLower(a.Name.Local)] = a.Value
			}
			if el.name == "metadata" {
				metaDepth++
			}
			el.inMeta = metaDepth > 0
			doc.elems = append(doc.elems, el)
			stack = append(stack, el)
		case xml.EndElement:
			if len(stack) == 0 {
				continue
			}
			if stack[len(stack)-1].name == "metadata" {
				metaDepth--
			}
			stack = stack[:len(stack)-1]
		case xml.CharData:
			for _, el := range stack {
				el.text += string(t)
			}
		}
	}
}

// byName returns the elements with a local name, in document order.
func (d *xmlDoc) byName(name string) []*xmlElem {
	var out []*xmlElem
	for _, e := range d.elems {
		if e.name == name {
			out = append(out, e)
		}
	}
	return out
}

// metaScope returns the elements to read metadata from: the ones inside <metadata>, or all when there is none.
func (d *xmlDoc) metaScope() []*xmlElem {
	var in []*xmlElem
	for _, e := range d.elems {
		if e.inMeta {
			in = append(in, e)
		}
	}
	if len(in) == 0 {
		return d.elems
	}
	return in
}

func textOf(elems []*xmlElem, name string) string {
	for _, e := range elems {
		if e.name == name {
			return strings.TrimSpace(e.text)
		}
	}
	return ""
}

func textAll(elems []*xmlElem, name string) []string {
	var out []string
	for _, e := range elems {
		if e.name != name {
			continue
		}
		if t := strings.TrimSpace(e.text); t != "" {
			out = append(out, t)
		}
	}
	return out
}

// firstAttr is the value of attr on the first element of that name that carries it, so a wrapper without the
// attribute (<rootfiles>) cannot shadow the real element.
func (d *xmlDoc) firstAttr(name, attr string) string {
	for _, e := range d.byName(name) {
		if v := e.attrs[attr]; v != "" {
			return v
		}
	}
	return ""
}

func hasProperty(item *xmlElem, prop string) bool {
	for _, p := range strings.Fields(item.attrs["properties"]) {
		if p == prop {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------------------
// ZIP access
// ---------------------------------------------------------------------------

type archive struct {
	files []*zip.File // regular entries, in archive order
	byKey map[string]*zip.File
}

func openArchive(r io.ReaderAt, size int64) (*archive, error) {
	zr, err := zip.NewReader(r, size)
	// ErrInsecurePath only warns about names such as ../x; the reader is usable and nothing here extracts to disk.
	if err != nil && !errors.Is(err, zip.ErrInsecurePath) {
		return nil, fmt.Errorf("invalid ZIP: %w", err)
	}
	a := &archive{byKey: map[string]*zip.File{}}
	for _, f := range zr.File {
		if strings.HasSuffix(f.Name, "/") {
			continue
		}
		a.files = append(a.files, f)
		if _, dup := a.byKey[f.Name]; !dup {
			a.byKey[f.Name] = f
		}
	}
	return a, nil
}

// read returns the entry's bytes, up to max. A checksum error is ignored (the data is used as read); an unreadable
// entry reads as missing.
func (a *archive) read(f *zip.File, max int64) []byte {
	if f == nil {
		return nil
	}
	rc, err := f.Open()
	if err != nil {
		return nil
	}
	defer rc.Close()
	data, err := io.ReadAll(io.LimitReader(rc, max))
	if err != nil && !errors.Is(err, zip.ErrChecksum) {
		return nil
	}
	return data
}

func safeDecode(s string) string {
	if d, err := url.PathUnescape(s); err == nil {
		return d
	}
	return s
}

// normalizePath collapses "." and ".." segments so the result matches a ZIP entry name.
func normalizePath(p string) string {
	var out []string
	for _, seg := range strings.Split(p, "/") {
		switch seg {
		case "", ".":
		case "..":
			if len(out) > 0 {
				out = out[:len(out)-1]
			}
		default:
			out = append(out, seg)
		}
	}
	return strings.Join(out, "/")
}

// lookup resolves a manifest href to its entry's bytes (see the file comment). Empty entries do not count.
func (a *archive) lookup(opfDir, href string, max int64) []byte {
	bare := href
	if i := strings.IndexAny(bare, "#?"); i >= 0 {
		bare = bare[:i]
	}
	var variants []string
	for _, h := range []string{bare, safeDecode(bare)} {
		variants = append(variants, normalizePath(opfDir+h), normalizePath(h))
	}
	for _, v := range variants {
		if f := a.byKey[v]; f != nil && f.UncompressedSize64 > 0 {
			if data := a.read(f, max); len(data) > 0 {
				return data
			}
		}
	}
	// Last resort: the basename, case-insensitively.
	base := strings.ToLower(path.Base(safeDecode(bare)))
	if base == "" || base == "." || base == "/" {
		return nil
	}
	for _, f := range a.files {
		lower := strings.ToLower(f.Name)
		if (lower == base || strings.HasSuffix(lower, "/"+base)) && f.UncompressedSize64 > 0 {
			if data := a.read(f, max); len(data) > 0 {
				return data
			}
		}
	}
	return nil
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

// ParseEpubFile parses the EPUB at a path.
func ParseEpubFile(p string) (*ParsedEpub, error) {
	f, err := os.Open(p)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, err
	}
	return ParseEpub(f, st.Size())
}

// ParseEpub parses an EPUB from a reader. It fails only when the archive or its container.xml, rootfile or OPF is
// missing; callers fall back to the file name then.
func ParseEpub(r io.ReaderAt, size int64) (*ParsedEpub, error) {
	a, err := openArchive(r, size)
	if err != nil {
		return nil, err
	}

	container := a.read(a.byKey["META-INF/container.xml"], maxXMLBytes)
	if container == nil {
		return nil, errors.New("invalid EPUB: missing META-INF/container.xml")
	}
	rootfile := parseXML(container).firstAttr("rootfile", "full-path")
	if rootfile == "" {
		return nil, errors.New("invalid EPUB: no rootfile path in container.xml")
	}
	opfData := a.read(a.byKey[rootfile], maxXMLBytes)
	if opfData == nil {
		return nil, fmt.Errorf("invalid EPUB: missing rootfile %s", rootfile)
	}
	opfDir := ""
	if i := strings.LastIndex(rootfile, "/"); i >= 0 {
		opfDir = rootfile[:i+1]
	}
	opf := parseXML(opfData)

	cover, mime := extractCover(opf, a, opfDir)
	return &ParsedEpub{
		Metadata:  extractMetadata(opf),
		TOC:       extractTOC(opf, a, opfDir),
		Cover:     cover,
		CoverMime: mime,
	}, nil
}

func extractMetadata(opf *xmlDoc) EpubMetadata {
	scope := opf.metaScope()
	m := EpubMetadata{
		Title:       textOf(scope, "title"),
		Author:      textOf(scope, "creator"),
		Publisher:   textOf(scope, "publisher"),
		Language:    textOf(scope, "language"),
		Description: textOf(scope, "description"),
		Tags:        textAll(scope, "subject"),
		Extra:       map[string]string{},
	}
	m.Series, m.SeriesIndex = extractSeries(scope)
	if m.Title == "" {
		m.Title = "Untitled"
	}
	if m.Tags == nil {
		m.Tags = []string{}
	}
	for _, id := range textAll(scope, "identifier") {
		if isbnRe.MatchString(isbnStrip.ReplaceAllString(id, "")) {
			m.ISBN = id
			break
		}
	}
	return m
}

func extractTOC(opf *xmlDoc, a *archive, opfDir string) []TocEntry {
	items := opf.byName("item")
	// EPUB 2: <spine toc="ncx">, else the item with the NCX media type.
	ncxID := ""
	if spines := opf.byName("spine"); len(spines) > 0 {
		ncxID = spines[0].attrs["toc"]
	}
	if ncxID == "" {
		for _, i := range items {
			if i.attrs["media-type"] == "application/x-dtbncx+xml" {
				ncxID = i.attrs["id"]
				break
			}
		}
	}
	if ncxID != "" {
		for _, i := range items {
			if i.attrs["id"] == ncxID && i.attrs["href"] != "" {
				if data := a.lookup(opfDir, i.attrs["href"], maxXMLBytes); data != nil {
					return parseNCX(data)
				}
				break
			}
		}
	}
	// EPUB 3: the nav document declares properties="nav".
	for _, i := range items {
		if hasProperty(i, "nav") && i.attrs["href"] != "" {
			if data := a.lookup(opfDir, i.attrs["href"], maxXMLBytes); data != nil {
				return parseNav(data)
			}
			break
		}
	}
	return []TocEntry{}
}

// parseNCX lists every navPoint (nested ones too, flat, in document order) with its first label text and the first
// content src after it.
func parseNCX(data []byte) []TocEntry {
	doc := parseXML(data)
	out := []TocEntry{}
	for i, e := range doc.elems {
		if e.name != "navpoint" {
			continue
		}
		ti := -1
		for j := i + 1; j < len(doc.elems); j++ {
			if doc.elems[j].name == "text" {
				ti = j
				break
			}
		}
		if ti < 0 {
			continue
		}
		for j := ti + 1; j < len(doc.elems); j++ {
			if c := doc.elems[j]; c.name == "content" && c.attrs["src"] != "" {
				out = append(out, TocEntry{Title: strings.TrimSpace(doc.elems[ti].text), Href: c.attrs["src"]})
				break
			}
		}
	}
	return out
}

// parseNav lists the links of <nav epub:type="toc"> (or of the whole document when there is none).
func parseNav(data []byte) []TocEntry {
	root, err := html.Parse(bytes.NewReader(data))
	if err != nil {
		return []TocEntry{}
	}
	var tocNav *html.Node
	var find func(*html.Node)
	find = func(n *html.Node) {
		if tocNav != nil {
			return
		}
		if n.Type == html.ElementNode && n.Data == "nav" {
			for _, a := range n.Attr {
				if (a.Key == "epub:type" || a.Key == "type") && slicesContains(strings.Fields(a.Val), "toc") {
					tocNav = n
					return
				}
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			find(c)
		}
	}
	find(root)
	if tocNav == nil {
		tocNav = root
	}
	out := []TocEntry{}
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode && n.Data == "a" {
			for _, a := range n.Attr {
				if a.Key == "href" && a.Val != "" {
					out = append(out, TocEntry{Title: strings.TrimSpace(nodeText(n)), Href: a.Val})
					break
				}
			}
			return
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(tocNav)
	return out
}

func nodeText(n *html.Node) string {
	if n.Type == html.TextNode {
		return n.Data
	}
	var sb strings.Builder
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		sb.WriteString(nodeText(c))
	}
	return sb.String()
}

func slicesContains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// extractCover tries, in order: the EPUB 2 <meta name="cover">, the EPUB 3 cover-image property, any manifest image
// whose id or href looks like a cover, and last any cover-looking raster image in the archive. SVG is skipped on
// purpose, in the manifest too: an EPUB cover.svg is nearly always
// a wrapper around the real bitmap and would render blank.
func extractCover(opf *xmlDoc, a *archive, opfDir string) ([]byte, string) {
	items := opf.byName("item")
	isImage := func(i *xmlElem) bool {
		mt := i.attrs["media-type"]
		return (strings.HasPrefix(mt, "image/") && mt != "image/svg+xml") || imageExtRe.MatchString(i.attrs["href"])
	}
	var candidates []string

	coverID := ""
	for _, m := range opf.byName("meta") {
		if strings.EqualFold(m.attrs["name"], "cover") {
			coverID = m.attrs["content"]
			break
		}
	}
	if coverID != "" {
		for _, i := range items {
			if i.attrs["id"] == coverID {
				if h := i.attrs["href"]; h != "" {
					candidates = append(candidates, h)
				}
				break
			}
		}
	}
	for _, i := range items {
		if hasProperty(i, "cover-image") {
			if h := i.attrs["href"]; h != "" {
				candidates = append(candidates, h)
			}
			break
		}
	}
	for _, i := range items {
		if isImage(i) && (coverRe.MatchString(i.attrs["id"]) || coverRe.MatchString(i.attrs["href"])) {
			candidates = append(candidates, i.attrs["href"])
		}
	}
	for _, href := range candidates {
		if href == "" {
			continue
		}
		if data := a.lookup(opfDir, href, maxCoverBytes); len(data) > 0 {
			return data, guessMime(href)
		}
	}
	for _, f := range a.files {
		if coverRe.MatchString(f.Name) && imageExtRe.MatchString(f.Name) && f.UncompressedSize64 > 0 {
			if data := a.read(f, maxCoverBytes); len(data) > 0 {
				return data, guessMime(f.Name)
			}
		}
	}
	return nil, ""
}

func guessMime(p string) string {
	switch l := strings.ToLower(p); {
	case strings.HasSuffix(l, ".jpg"), strings.HasSuffix(l, ".jpeg"):
		return "image/jpeg"
	case strings.HasSuffix(l, ".png"):
		return "image/png"
	case strings.HasSuffix(l, ".gif"):
		return "image/gif"
	case strings.HasSuffix(l, ".svg"):
		return "image/svg+xml"
	case strings.HasSuffix(l, ".webp"):
		return "image/webp"
	}
	return "image/jpeg"
}
