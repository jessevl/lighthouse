// @file enclosure_file_test.go
// @description GET /v1/enclosures/:id/file streams an episode through the server for hosts that refuse the browser:
// only the owner's enclosure, the host's type (or the stored one), and a 502 when the host fails.
package media_test

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/dbx"
)

type hostFn func(*http.Request) (*http.Response, error)

func (f hostFn) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestEnclosureFileStreamsThroughTheServer(t *testing.T) {
	e := newEnv(t)
	e.svc.HTTP.DisableThrottle = true
	e.svc.HTTP.Resolver = func(context.Context, string) ([]string, error) { return []string{"93.184.215.14"}, nil }
	e.svc.HTTP.Transport = hostFn(func(r *http.Request) (*http.Response, error) {
		h := http.Header{}
		switch r.URL.Path {
		case "/ep.mp3":
			h.Set("Content-Type", "application/octet-stream")
			return &http.Response{StatusCode: 200, Header: h, ContentLength: 5, Body: io.NopCloser(strings.NewReader("ID3ab")), Request: r}, nil
		default:
			return &http.Response{StatusCode: 404, Header: h, Body: io.NopCloser(strings.NewReader("")), Request: r}, nil
		}
	})
	feed := e.addFeed("https://host.example/show.xml", "show")
	entry := e.addEntry(feed, "h1")
	e.addEnclosure(entry, "https://cdn.example/ep.mp3", "audio/mpeg")
	gone := e.addEntry(feed, "h2")
	e.addEnclosure(gone, "https://cdn.example/missing.mp3", "audio/mpeg")
	id := e.str(`SELECT id FROM enclosures WHERE entry_id = {:e}`, dbx.Params{"e": entry})
	missing := e.str(`SELECT id FROM enclosures WHERE entry_id = {:e}`, dbx.Params{"e": gone})

	rec := e.do("GET", "/v1/enclosures/"+id+"/file", nil)
	status(t, rec, 200)
	if rec.Body.String() != "ID3ab" || rec.Header().Get("Content-Type") != "audio/mpeg" || rec.Header().Get("Cache-Control") != "private, no-store" {
		t.Errorf("body %q type %q cache %q", rec.Body.String(), rec.Header().Get("Content-Type"), rec.Header().Get("Cache-Control"))
	}
	status(t, e.doAs("", "GET", "/v1/enclosures/"+id+"/file", nil), 401)
	status(t, e.do("GET", "/v1/enclosures/nosuchenclosure/file", nil), 404)
	status(t, e.do("GET", "/v1/enclosures/"+missing+"/file", nil), 502)

	// Another user's enclosure is not found.
	_, other := e.newUser()
	status(t, e.doAs(other, "GET", "/v1/enclosures/"+id+"/file", nil), 404)
}
