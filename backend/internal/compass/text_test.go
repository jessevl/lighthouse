// @file text_test.go
// @description The text helpers: paragraphs from HTML, passages, the language guess, the float16 vectors, the SSE reader.
package compass

import (
	"math"
	"strings"
	"testing"
)

func TestParagraphsSkipCaptionsAndCode(t *testing.T) {
	got := Paragraphs(`<h2>Head</h2><p>One <b>two</b><br>three.</p><figure><img src=x><figcaption>Caption</figcaption></figure><pre>code</pre><ul><li>Item</li></ul>`)
	want := []string{"Head", "One two three.", "Item"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("got %q", got)
	}
}

func TestPassagesRampAndKeepSentences(t *testing.T) {
	s := strings.Repeat("This sentence has some words in it. ", 30)
	p := Passages([]string{s, "A second paragraph."})
	if len(p) < 4 {
		t.Fatalf("passages %d", len(p))
	}
	if len(p[0]) > 140 || len(p[1]) > 220 || len(p[2]) > 320 {
		t.Errorf("sizes %d %d %d", len(p[0]), len(p[1]), len(p[2]))
	}
	for _, x := range p {
		if !strings.HasSuffix(x, ".") {
			t.Errorf("a passage ends mid-sentence: %q", x)
		}
	}
}

func TestDetectLang(t *testing.T) {
	if l := DetectLang("The minister said that the plan was not ready and they would have to wait for the vote, which has been delayed."); l != "en" {
		t.Errorf("en: %q", l)
	}
	if l := DetectLang("De minister zei dat het plan niet klaar is en dat er nog een stemming komt, maar die wordt door de Kamer uitgesteld."); l != "nl" {
		t.Errorf("nl: %q", l)
	}
	if l := DetectLang("short"); l != "" {
		t.Errorf("short: %q", l)
	}
}

func TestVectorRoundTrip(t *testing.T) {
	v := []float32{0.5, -0.25, 0.0001, 0.7071}
	back := unpackVec(packVec(v))
	for i := range v {
		if math.Abs(float64(v[i]-back[i])) > 0.001 {
			t.Errorf("%d: %v != %v", i, v[i], back[i])
		}
	}
}

func TestReadEvents(t *testing.T) {
	var got []string
	err := readEvents(strings.NewReader("event: delta\ndata: {\"text\":\"a\"}\n\nevent: done\ndata: {}\n\n"), func(ev string, d []byte) error {
		got = append(got, ev+":"+string(d))
		return nil
	})
	if err != nil || strings.Join(got, ",") != `delta:{"text":"a"},done:{}` {
		t.Errorf("%v %v", got, err)
	}
}
