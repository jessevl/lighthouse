// @file podcastitem_test.go
// @description IsPodcastItem and IsAudio: which items of a news feed are podcast episodes, and which only mention
// podcasts or are long articles read aloud.
package feedkit

import (
	"strings"
	"testing"
)

func TestIsAudio(t *testing.T) {
	cases := []struct {
		url, mime string
		want      bool
	}{
		{"https://x.test/a.mp3", "audio/mpeg", true},
		{"https://x.test/a", "audio/x-m4a", true},
		{"https://x.test/a.mp3", "image/jpeg", false}, // the MIME type wins
		{"https://x.test/ep.m4a?dl=1", "", true},
		{"https://x.test/photo.jpg", "", false},
	}
	for _, c := range cases {
		if got := IsAudio(c.url, c.mime); got != c.want {
			t.Errorf("IsAudio(%q, %q) = %v", c.url, c.mime, got)
		}
	}
}

func TestIsPodcastItem(t *testing.T) {
	type item struct {
		title, link string
		tags        []string
		audio       bool
		body        string
	}
	notes := "<p>This week: the election, the budget and a guest from Brussels.</p>"
	article := "<p>" + strings.Repeat("word ", ArticleWords) + "</p>"
	podcasts := []item{
		{"Het verhaal van de week", "https://news.test/a/1", nil, true, notes},
		{"Het verhaal van de week", "https://news.test/a/1b", nil, true, ""},
		{"[Podcast] Long notes still count", "https://news.test/a/1c", nil, false, article},
		{"Podcast: what the election means", "https://news.test/a/2", nil, false, ""},
		{"Podcast | De Dag", "https://news.test/a/3", nil, false, ""},
		{"[Podcast] Week in tech", "https://news.test/a/4", nil, false, ""},
		{"Interview with the minister (podcast)", "https://news.test/a/5", nil, false, ""},
		{"Tweakers Podcast #312 - new phones", "https://news.test/a/6", nil, false, ""},
		{"Episode 40", "https://news.test/a/7", []string{"Tech", "Podcasts"}, false, ""},
		{"Episode 41", "https://news.test/a/8", []string{"The Vergecast podcast"}, false, ""},
		{"Episode 42", "https://news.test/podcast/episode-42", nil, false, ""},
		{"Episode 43", "https://news.test/nl/Podcasts/43", nil, false, ""},
		{"Episode 44", "https://podcasts.apple.com/nl/podcast/x/id1?i=2", nil, false, ""},
		{"Episode 45", "https://open.spotify.com/episode/abc", nil, false, ""},
	}
	for _, p := range podcasts {
		if !IsPodcastItem(p.title, p.link, p.body, p.tags, p.audio) {
			t.Errorf("not seen as a podcast: %+v", p)
		}
	}
	articles := []item{
		{"Why podcasts are booming", "https://news.test/media/why-podcasts-are-booming", []string{"Media"}, false, ""},
		{"The podcast industry in 2026", "https://news.test/2026/podcast-industry", nil, false, ""},
		{"A podcaster speaks", "https://news.test/a/9", []string{"Podcasters"}, false, ""},
		{"Album review", "https://open.spotify.com/album/xyz", nil, false, ""},
		{"Plain story", "not a url", nil, false, ""},
		{"A long story with a read-aloud version", "https://news.test/a/10", nil, true, article},
	}
	for _, a := range articles {
		if IsPodcastItem(a.title, a.link, a.body, a.tags, a.audio) {
			t.Errorf("an article seen as a podcast: %+v", a)
		}
	}
}
