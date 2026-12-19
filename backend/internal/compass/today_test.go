// @file today_test.go
// @description The editor's note's input and answer: the stories it is chosen from (Top stories first, capped), and
// the model's paragraphs turned into sentences with story ids and their paragraph.
package compass

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestCoverStoriesRankTopFirstAndCap(t *testing.T) {
	var top, a, b []string
	for i := range 12 {
		top = append(top, fmt.Sprintf("t%d", i))
		a = append(a, fmt.Sprintf("a%d", i))
		b = append(b, fmt.Sprintf("b%d", i))
	}
	got := coverStories([]Section{{Kind: "folder", StoryIDs: a}, {Kind: "top", StoryIDs: top}, {Kind: "new", StoryIDs: []string{"n"}}, {Kind: "long", StoryIDs: b}})
	if len(got) != 14 || got[0] != "t0" || got[9] != "t9" || got[10] != "a0" || got[12] != "b0" {
		t.Fatalf("ranked: %v", got)
	}
	var many []Section
	for i := range 10 {
		many = append(many, Section{Kind: "folder", StoryIDs: []string{fmt.Sprintf("f%d-1", i), fmt.Sprintf("f%d-2", i)}})
	}
	if got := coverStories(many); len(got) != maxCoverStories {
		t.Fatalf("not capped: %d", len(got))
	}
}

func TestNoteLinesKeepParagraphsAndRealStories(t *testing.T) {
	raw := json.RawMessage(`{"paragraphs":[[{"text":" A blast hit a village. ","stories":[1,2,2]},{"text":"Nothing known.","stories":[9]}],
		[{"text":"Cited nothing.","stories":[]}],
		[{"text":"Elsewhere, trains ran late.","stories":[3]}]]}`)
	got := noteLines(raw, []string{"a", "b", "c"})
	want := []Line{{Text: "A blast hit a village.", IDs: []string{"a", "b"}, Para: 0}, {Text: "Elsewhere, trains ran late.", IDs: []string{"c"}, Para: 1}}
	if fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("got %+v", got)
	}
	if got := noteLines(json.RawMessage(`{"lines":[{"text":"old shape","stories":[1]}]}`), []string{"a"}); len(got) != 0 {
		t.Fatalf("an answer of the old shape made a note: %+v", got)
	}
}
