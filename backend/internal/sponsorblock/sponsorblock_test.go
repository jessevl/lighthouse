// @file sponsorblock_test.go
// @description Tests of the segment rules (filtering, hash prefix, cache lifetime, categories). The route is tested through the router in internal/server.
package sponsorblock

import (
	"encoding/json"
	"reflect"
	"regexp"
	"testing"
	"time"
)

const upstream = `[
 {"videoID":"vid00000001","segments":[
  {"segment":[10,20],"category":"sponsor","actionType":"skip"},
  {"segment":[0,5.5],"category":"intro","actionType":"skip"},
  {"segment":[30,31],"category":"poi_highlight","actionType":"poi"},
  {"segment":[50,40],"category":"sponsor","actionType":"skip"}]},
 {"videoID":"other0000001","segments":[{"segment":[1,2],"category":"sponsor","actionType":"skip"}]}]`

func TestFilterSegmentsKeepsTheExactVideoSkipActionsSorted(t *testing.T) {
	var data any
	json.Unmarshal([]byte(upstream), &data)
	want := []Segment{{0, 5.5, "intro"}, {10, 20, "sponsor"}}
	if got := FilterSegments(data, "vid00000001"); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
	if got := FilterSegments("nope", "x"); len(got) != 0 || got == nil {
		t.Fatalf("got %#v, want an empty list (not null)", got)
	}
	// Malformed pieces are skipped, not fatal.
	var odd any
	json.Unmarshal([]byte(`[null, 5, {"videoID":"v","segments":[null,{"segment":[1]},{"segment":["a","b"],"category":"sponsor"},{"segment":[1,2]},{"segment":[1,2],"category":"sponsor"}]}]`), &odd)
	if got := FilterSegments(odd, "v"); len(got) != 1 {
		t.Fatalf("got %v", got)
	}
}

func TestHashPrefixIsTheFirstFourHexOfSHA256(t *testing.T) {
	if !regexp.MustCompile(`^[0-9a-f]{4}$`).MatchString(HashPrefix("dQw4w9WgXcQ")) {
		t.Fatal("not 4 hex characters")
	}
	if HashPrefix("abc") != "ba78" { // sha256("abc") = ba7816bf...
		t.Fatal(HashPrefix("abc"))
	}
}

func TestCacheLifetimeIsSixHoursForYoungVideosAndSevenDaysForOld(t *testing.T) {
	now := time.Date(2026, 10, 28, 0, 0, 0, 0, time.UTC)
	at := func(d time.Duration) *time.Time { x := now.Add(-d); return &x }
	if CacheTTL(at(24*time.Hour), now) != 6*time.Hour || CacheTTL(nil, now) != 6*time.Hour || CacheTTL(at(4*24*time.Hour), now) != 7*24*time.Hour {
		t.Fatal("wrong lifetimes")
	}
}

func TestCategories(t *testing.T) {
	if got := ParseCategories(""); !reflect.DeepEqual(got, []string{"sponsor"}) {
		t.Fatal(got)
	}
	if got := ParseCategories("sponsor,intro"); !reflect.DeepEqual(got, []string{"sponsor", "intro"}) {
		t.Fatal(got)
	}
	if ParseCategories("sponsor,bogus") != nil {
		t.Fatal("accepted an unknown category")
	}
	if got := ParseCategories(" sponsor , sponsor,,intro "); !reflect.DeepEqual(got, []string{"sponsor", "intro"}) {
		t.Fatalf("trim and dedupe: %v", got)
	}
	if got := ParseCategories(",,"); !reflect.DeepEqual(got, []string{"sponsor"}) {
		t.Fatalf("only separators: %v", got)
	}
}
