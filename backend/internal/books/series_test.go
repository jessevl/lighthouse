// @file series_test.go
// @description Series metadata from the OPF: calibre's pair, EPUB 3's collection with its refinements, a set that is not a series, a bad index.
package books

import "testing"

func seriesOf(t *testing.T, meta string) (string, float64) {
	t.Helper()
	opf := `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>T</dc:title>` + meta + `</metadata><manifest/></package>`
	p := parse(t, []zf{{"META-INF/container.xml", []byte(container)}, {"OEBPS/content.opf", []byte(opf)}})
	return p.Metadata.Series, p.Metadata.SeriesIndex
}

func TestSeriesFromCalibre(t *testing.T) {
	s, i := seriesOf(t, `<meta name="calibre:series" content=" Sherlock Holmes "/><meta name="calibre:series_index" content="2.5"/>`)
	eq(t, "series", s, "Sherlock Holmes")
	eq(t, "index", i, 2.5)
}

func TestSeriesFromEpub3Collection(t *testing.T) {
	s, i := seriesOf(t, `<meta property="belongs-to-collection" id="c1">The Expanse</meta><meta refines="#c1" property="collection-type">series</meta><meta refines="#c1" property="group-position">3</meta>`)
	eq(t, "series", s, "The Expanse")
	eq(t, "index", i, 3.0)
}

func TestSetIsNotASeries(t *testing.T) {
	s, _ := seriesOf(t, `<meta property="belongs-to-collection" id="c1">Box set</meta><meta refines="#c1" property="collection-type">set</meta>`)
	eq(t, "series", s, "")
}

func TestBadIndexIsZeroAndNoSeriesIsEmpty(t *testing.T) {
	s, i := seriesOf(t, `<meta name="calibre:series" content="X"/><meta name="calibre:series_index" content="abc"/>`)
	eq(t, "series", s, "X")
	eq(t, "index", i, 0.0)
	s, i = seriesOf(t, ``)
	eq(t, "none", s+"|", "|")
	eq(t, "none index", i, 0.0)
}
