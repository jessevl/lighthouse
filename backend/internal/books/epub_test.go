// @file epub_test.go
// @description Tests of the EPUB reader with hand-built stored ZIPs (zero CRCs), and: a compressed archive, a damaged OPF, an EPUB 3 nav document, an unreadable archive and cover re-encoding.
package books

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"reflect"
	"strings"
	"testing"
)

type zf struct {
	name string
	data []byte
}

// buildZip makes a ZIP from stored entries. The parser reads sizes and offsets from the central directory and never
// verifies CRCs, so entries with a zero CRC exercise the real code path (such files exist).
func buildZip(files []zf) []byte {
	var locals, centrals bytes.Buffer
	offset := 0
	le := binary.LittleEndian
	for _, f := range files {
		name := []byte(f.name)
		local := make([]byte, 30+len(name))
		le.PutUint32(local[0:], 0x04034b50)
		le.PutUint16(local[4:], 20)
		le.PutUint16(local[8:], 0)
		le.PutUint32(local[18:], uint32(len(f.data)))
		le.PutUint32(local[22:], uint32(len(f.data)))
		le.PutUint16(local[26:], uint16(len(name)))
		copy(local[30:], name)

		central := make([]byte, 46+len(name))
		le.PutUint32(central[0:], 0x02014b50)
		le.PutUint16(central[4:], 20)
		le.PutUint16(central[6:], 20)
		le.PutUint16(central[10:], 0)
		le.PutUint32(central[20:], uint32(len(f.data)))
		le.PutUint32(central[24:], uint32(len(f.data)))
		le.PutUint16(central[28:], uint16(len(name)))
		le.PutUint32(central[42:], uint32(offset))
		copy(central[46:], name)

		locals.Write(local)
		locals.Write(f.data)
		centrals.Write(central)
		offset += len(local) + len(f.data)
	}
	eocd := make([]byte, 22)
	le.PutUint32(eocd[0:], 0x06054b50)
	le.PutUint16(eocd[8:], uint16(len(files)))
	le.PutUint16(eocd[10:], uint16(len(files)))
	le.PutUint32(eocd[12:], uint32(centrals.Len()))
	le.PutUint32(eocd[16:], uint32(offset))
	return append(append(locals.Bytes(), centrals.Bytes()...), eocd...)
}

func parse(t *testing.T, files []zf) *ParsedEpub {
	t.Helper()
	z := buildZip(files)
	p, err := ParseEpub(bytes.NewReader(z), int64(len(z)))
	if err != nil {
		t.Fatal(err)
	}
	return p
}

var coverBytes = []byte("fake-cover-image-payload-for-testing")

// The standard container.xml, with the <rootfiles> wrapper around <rootfile>.
const container = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
   <rootfiles>
      <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
   </rootfiles>
</container>`

func eq(t *testing.T, name string, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%s = %v, want %v", name, got, want)
	}
}

func TestReadsRootfilePastTheRootfilesWrapper_EPUB2CoverViaMeta(t *testing.T) {
	opf := `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>A Test Book</dc:title>
    <dc:creator opf:role="aut">Ada Lovelace</dc:creator>
    <dc:publisher>Test House</dc:publisher>
    <dc:language>en</dc:language>
    <dc:identifier id="bookid" opf:scheme="ISBN">978-0-14-311746-9</dc:identifier>
    <dc:subject>Fiction</dc:subject>
    <dc:subject>Testing</dc:subject>
    <meta name="cover" content="cover-img"/>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="cover-img" href="images/cover%20art.jpg" media-type="image/jpeg"/>
  </manifest>
  <spine toc="ncx"/>
</package>`
	ncx := `<?xml version="1.0"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
  <navMap>
    <navPoint id="n1"><navLabel><text>Chapter One</text></navLabel><content src="c1.xhtml"/></navPoint>
    <navPoint id="n2"><navLabel><text>Chapter Two</text></navLabel><content src="c2.xhtml"/></navPoint>
  </navMap>
</ncx>`
	p := parse(t, []zf{
		{"mimetype", []byte("application/epub+zip")},
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
		{"OEBPS/toc.ncx", []byte(ncx)},
		// Note the space: the manifest href is percent-encoded, the entry is not.
		{"OEBPS/images/cover art.jpg", coverBytes},
	})
	m := p.Metadata
	eq(t, "title", m.Title, "A Test Book")
	eq(t, "author", m.Author, "Ada Lovelace")
	eq(t, "publisher", m.Publisher, "Test House")
	eq(t, "language", m.Language, "en")
	eq(t, "isbn", m.ISBN, "978-0-14-311746-9")
	eq(t, "tags", m.Tags, []string{"Fiction", "Testing"})
	if len(p.TOC) != 2 || p.TOC[0].Title != "Chapter One" || p.TOC[1].Title != "Chapter Two" || p.TOC[0].Href != "c1.xhtml" {
		t.Errorf("toc = %+v", p.TOC)
	}
	if !bytes.Equal(p.Cover, coverBytes) {
		t.Errorf("cover = %q", p.Cover)
	}
	eq(t, "mime", p.CoverMime, "image/jpeg")
}

func TestEPUB3CoverImageWithReversedAttributeOrderAndSingleQuotes(t *testing.T) {
	opf := `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Modern Book</dc:title>
  </metadata>
  <manifest>
    <item href='img/front.png' properties='cover-image' id='c' media-type='image/png'/>
  </manifest>
</package>`
	p := parse(t, []zf{
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
		{"OEBPS/img/front.png", coverBytes},
	})
	eq(t, "title", p.Metadata.Title, "Modern Book")
	if !bytes.Equal(p.Cover, coverBytes) {
		t.Error("cover not found")
	}
	eq(t, "mime", p.CoverMime, "image/png")
}

func TestFallsThroughToACoverishFileWhenTheManifestPointsAtAMissingEntry(t *testing.T) {
	opf := `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Broken Manifest</dc:title>
    <meta name="cover" content="ghost"/>
  </metadata>
  <manifest>
    <item id="ghost" href="does/not/exist.jpg" media-type="image/jpeg"/>
  </manifest>
</package>`
	p := parse(t, []zf{
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
		{"OEBPS/assets/cover.jpeg", coverBytes},
	})
	if !bytes.Equal(p.Cover, coverBytes) {
		t.Error("cover not found")
	}
}

func TestResolvesAnHrefThatWalksOutOfTheOPFDirectory(t *testing.T) {
	opf := `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Relative</dc:title></metadata>
  <manifest>
    <item id="c" href="../shared/cover.jpg" properties="cover-image" media-type="image/jpeg"/>
  </manifest>
</package>`
	p := parse(t, []zf{
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
		{"shared/cover.jpg", coverBytes},
	})
	if !bytes.Equal(p.Cover, coverBytes) {
		t.Error("cover not found")
	}
}

func TestDecodesXMLEntitiesInMetadata(t *testing.T) {
	opf := `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Salt &amp; Pepper &#8212; A Study</dc:title>
  </metadata>
  <manifest/>
</package>`
	p := parse(t, []zf{
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
	})
	eq(t, "title", p.Metadata.Title, "Salt & Pepper — A Study")
	if p.Cover != nil {
		t.Error("expected no cover")
	}
}

func TestThrowsAClearErrorWhenContainerXMLIsAbsent(t *testing.T) {
	z := buildZip([]zf{{"random.txt", []byte("nope")}})
	_, err := ParseEpub(bytes.NewReader(z), int64(len(z)))
	if err == nil || !strings.Contains(err.Error(), "container.xml") {
		t.Fatalf("err = %v", err)
	}
}

// ---- Archives, damage and covers -------------------------------------------

func TestNotAZipIsAnError(t *testing.T) {
	if _, err := ParseEpub(strings.NewReader("this is not a zip file at all"), 29); err == nil {
		t.Fatal("expected an error")
	}
}

func TestCompressedArchiveWithRealChecksums(t *testing.T) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	add := func(name, body string) {
		w, _ := zw.Create(name) // deflate
		w.Write([]byte(body))
	}
	add("META-INF/container.xml", container)
	add("OEBPS/content.opf", `<package><metadata xmlns:dc="x"><dc:title>Deflated</dc:title><dc:creator>Zed</dc:creator></metadata><manifest><item id="i" href="cover.png" media-type="image/png"/></manifest></package>`)
	add("OEBPS/cover.png", "png-bytes")
	zw.Close()
	p, err := ParseEpub(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if err != nil {
		t.Fatal(err)
	}
	if p.Metadata.Title != "Deflated" || p.Metadata.Author != "Zed" || string(p.Cover) != "png-bytes" {
		t.Errorf("parsed = %+v cover %q", p.Metadata, p.Cover)
	}
}

func TestDamagedOPFGivesWhatWasReadBeforeTheDamage(t *testing.T) {
	opf := `<package><metadata xmlns:dc="x"><dc:title>Half a book</dc:title><dc:creator>Ann</dc:creator><dc:publisher>Pub &broken <<<`
	p := parse(t, []zf{
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
	})
	if p.Metadata.Title != "Half a book" || p.Metadata.Author != "Ann" {
		t.Errorf("metadata = %+v", p.Metadata)
	}
}

func TestBOMHTMLEntitiesAndMissingTitle(t *testing.T) {
	opf := "\xef\xbb\xbf" + `<package><metadata xmlns:dc="x"><dc:creator>Caf&eacute; &nbsp;Owner</dc:creator><dc:identifier>urn:uuid:123</dc:identifier><dc:identifier>0-306-40615-2</dc:identifier></metadata></package>`
	p := parse(t, []zf{
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
	})
	if p.Metadata.Title != "Untitled" {
		t.Errorf("title = %q", p.Metadata.Title)
	}
	if p.Metadata.Author != "Café  Owner" {
		t.Errorf("author = %q", p.Metadata.Author)
	}
	if p.Metadata.ISBN != "0-306-40615-2" {
		t.Errorf("isbn = %q", p.Metadata.ISBN)
	}
}

func TestEPUB3NavDocument(t *testing.T) {
	opf := `<package><metadata xmlns:dc="x"><dc:title>Nav</dc:title></metadata><manifest><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest></package>`
	nav := `<html><body><nav epub:type="landmarks"><a href="cover.xhtml">Cover</a></nav>
<nav epub:type="toc"><ol><li><a href="c1.xhtml">One <em>&amp; more</em></a><li><a href="c2.xhtml">Two</a></ol></nav></body></html>`
	p := parse(t, []zf{
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
		{"OEBPS/nav.xhtml", []byte(nav)},
	})
	if len(p.TOC) != 2 || p.TOC[0].Title != "One & more" || p.TOC[1].Href != "c2.xhtml" {
		t.Errorf("toc = %+v", p.TOC)
	}
}

func TestSVGCoverIsNotPicked(t *testing.T) {
	opf := `<package><metadata xmlns:dc="x"><dc:title>S</dc:title></metadata><manifest><item id="cover" href="cover.svg" media-type="image/svg+xml"/></manifest></package>`
	p := parse(t, []zf{
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
		{"OEBPS/cover.svg", []byte("<svg/>")},
	})
	if p.Cover != nil {
		t.Errorf("picked an svg: %q", p.Cover)
	}
}

func TestBasenameCaseInsensitiveFallback(t *testing.T) {
	opf := `<package><metadata xmlns:dc="x"><dc:title>B</dc:title></metadata><manifest><item id="x" href="Images/Front.JPG" properties="cover-image"/></manifest></package>`
	p := parse(t, []zf{
		{"META-INF/container.xml", []byte(container)},
		{"OEBPS/content.opf", []byte(opf)},
		{"OEBPS/art/front.jpg", coverBytes},
	})
	if !bytes.Equal(p.Cover, coverBytes) {
		t.Error("cover not found by basename")
	}
}

// ---- covers ----------------------------------------------------------------

func testPNG(w, h int, c color.Color) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, c)
		}
	}
	var b bytes.Buffer
	png.Encode(&b, img)
	return b.Bytes()
}

func TestCoverIsResizedTo1024WideJPEG(t *testing.T) {
	name, data := CoverFile(testPNG(2048, 3000, color.RGBA{200, 30, 30, 255}), "image/png", "bk1")
	if name != "bk1.jpg" {
		t.Fatalf("name %q", name)
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width != 1024 || cfg.Height != 1500 {
		t.Fatalf("cfg %+v err %v", cfg, err)
	}
}

func TestSmallCoverIsNotEnlarged(t *testing.T) {
	_, data := CoverFile(testPNG(300, 400, color.RGBA{0, 0, 255, 255}), "image/png", "x")
	cfg, _ := jpeg.DecodeConfig(bytes.NewReader(data))
	if cfg.Width != 300 || cfg.Height != 400 {
		t.Fatalf("cfg %+v", cfg)
	}
}

func TestTransparentCoverIsFlattenedOnWhite(t *testing.T) {
	_, data := CoverFile(testPNG(20, 20, color.NRGBA{0, 0, 0, 0}), "image/png", "x")
	img, err := jpeg.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	r, g, b, _ := img.At(10, 10).RGBA()
	if r>>8 < 250 || g>>8 < 250 || b>>8 < 250 {
		t.Fatalf("pixel %d %d %d is not white", r>>8, g>>8, b>>8)
	}
}

func TestUndecodableCoverKeepsOriginalBytesAndType(t *testing.T) {
	for mime, ext := range map[string]string{"image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/jpeg": "jpg", "": "jpg"} {
		name, data := CoverFile(coverBytes, mime, "id9")
		if name != "id9."+ext || !bytes.Equal(data, coverBytes) {
			t.Errorf("%q: %q", mime, name)
		}
	}
}

func TestHugePictureIsStoredNotDecoded(t *testing.T) {
	// A PNG header claiming 40000 x 40000 pixels: DecodeConfig sees the size, the cap refuses it before any decode.
	png := testPNG(1, 1, color.White)
	binary.BigEndian.PutUint32(png[16:], 40000)
	binary.BigEndian.PutUint32(png[20:], 40000)
	binary.BigEndian.PutUint32(png[29:], crc32.ChecksumIEEE(png[12:29])) // keep the IHDR checksum valid
	if cfg, _, err := image.DecodeConfig(bytes.NewReader(png)); err != nil || cfg.Width != 40000 {
		t.Fatalf("fixture: %+v %v", cfg, err)
	}
	if _, err := EncodeCover(png); err == nil {
		t.Fatal("decoded a 1.6 gigapixel image")
	}
}
