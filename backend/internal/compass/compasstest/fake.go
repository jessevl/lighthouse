// @file fake.go
// @description A fake Compass for tests (and the e2e harness): the contract of compass/docs/api.md with canned, input-
// derived answers. Embeddings are bags of words hashed into 384 dimensions, so stories that share their words are close;
// speech is a few bytes that start like an MP3 frame. Calls are counted per path.
// Used by: internal/compass tests.
package compasstest

import (
	"bytes"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"io"
	"math"
	"net/http"
	"strings"
	"sync"

	kitfake "github.com/jessevl/frameer/go/compass/compasstest"
)

// Fake is a running fake Compass.
type Fake struct {
	*kitfake.Server
	Token string

	mu sync.Mutex
	// Poison makes every call whose body holds it answer 500 model_error (Compass failing on that input).
	Poison string
	// Usage is the body of GET /v1/usage; empty answers 404, as a Compass that does not count its use.
	Usage string
	// UsageStatus, when set, is the status GET /v1/usage answers instead (a failing Compass).
	UsageStatus int
	// Device is what the models run on; empty is a graphics card.
	Device string
	// Cover is the input of the last `cover` call.
	Cover map[string]any
}

// New starts a fake Compass that accepts token.
func New(token string) *Fake {
	f := &Fake{Token: token}
	f.Server = kitfake.New(kitfake.Options{Token: token, BusyRetryAfter: "1", Handler: http.HandlerFunc(f.serve)})
	return f
}

func (f *Fake) serve(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	poison, device := f.Poison, f.Device
	f.mu.Unlock()
	if device == "" {
		device = "cuda"
	}
	if poison != "" {
		b, _ := io.ReadAll(r.Body)
		if bytes.Contains(b, []byte(poison)) {
			kitfake.Fail(w, 500, "model_error")
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(b))
	}
	switch {
	case r.URL.Path == "/v1/capabilities":
		fmt.Fprint(w, `{"version":"0.1.0","device":"`+device+`","models":{"text":"Fake-4B","embed_text":"fake-e5","voice":"Fake-82M"},
			"tasks":["summary","cover","section","digest","translate"],"embed":{"text":{"dims":384}},
			"voices":[{"id":"en_alba","name":"Alba","lang":"en-GB","gender":"female"},{"id":"en_george","name":"George","lang":"en-GB","gender":"male"},{"id":"nl_daan","name":"Daan","lang":"nl-NL","gender":"male"},{"id":"nl_anna","name":"Anna","lang":"nl-NL","gender":"female"}],"loading":[]}`)
	case r.URL.Path == "/v1/usage":
		f.mu.Lock()
		usage, status := f.Usage, f.UsageStatus
		f.mu.Unlock()
		switch {
		case status != 0:
			kitfake.Fail(w, status, "internal")
		case usage == "":
			kitfake.Fail(w, 404, "not_found")
		default:
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, usage)
		}
	case r.URL.Path == "/v1/embed":
		var body struct {
			Texts []string `json:"texts"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		vecs := make([][]float32, len(body.Texts))
		for i, t := range body.Texts {
			vecs[i] = bag(t)
		}
		kitfake.WriteJSON(w, map[string]any{"model": "fake-e5", "dims": 384, "vectors": vecs})
	case r.URL.Path == "/v1/speak":
		var body struct {
			Text, Voice, Lang string
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		w.Header().Set("Content-Type", "audio/mpeg")
		w.Write([]byte("\xff\xfb\x90\x00fake mp3 " + body.Voice + " " + body.Lang + ": " + body.Text))
	case strings.HasPrefix(r.URL.Path, "/v1/text/"):
		f.text(w, r, strings.TrimPrefix(r.URL.Path, "/v1/text/"))
	default:
		kitfake.Fail(w, 404, "unknown_task")
	}
}

func (f *Fake) text(w http.ResponseWriter, r *http.Request, task string) {
	var body struct {
		Input  map[string]any `json:"input"`
		Stream bool           `json:"stream"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		kitfake.Fail(w, 400, "bad_input")
		return
	}
	in := body.Input
	var out any
	readable := ""
	switch task {
	case "summary":
		title, _ := in["title"].(string)
		out = map[string]any{"lang": "en", "dek": "In short: " + title + ".", "points": []string{"First point.", "Second point.", "Third point."}, "topics": []string{"news"}}
	case "cover":
		// The editor's note: two paragraphs, a sentence per story; story 99 does not exist. Every story says how many
		// feeds told it.
		f.mu.Lock()
		f.Cover = in
		f.mu.Unlock()
		stories, _ := in["stories"].([]any)
		for _, s := range stories {
			if told, _ := s.(map[string]any)["told"].(float64); told < 1 {
				kitfake.Fail(w, 400, "bad_input")
				return
			}
		}
		paras := [][]map[string]any{{}, {}}
		for i := 0; i < len(stories) && i < 3; i++ {
			st := stories[i].(map[string]any)
			p := min(i, 1)
			paras[p] = append(paras[p], map[string]any{"text": "A sentence about " + st["title"].(string) + ".", "stories": []int{i + 1, 99}})
		}
		out = map[string]any{"paragraphs": paras}
	case "digest":
		stories, _ := in["stories"].([]any)
		lines := []map[string]any{}
		for i := 0; i < len(stories) && i < 5; i++ {
			st := stories[i].(map[string]any)
			text := "While away: " + st["title"].(string)
			readable += text + "\n"
			lines = append(lines, map[string]any{"text": text, "stories": []int{i + 1}})
		}
		out = map[string]any{"lines": lines}
	case "translate":
		text, _ := in["text"].(string)
		to, _ := in["to"].(string)
		var parts []string
		for _, p := range strings.Split(text, "\n\n") {
			parts = append(parts, "["+to+"] "+p)
		}
		readable = strings.Join(parts, "\n\n")
		out = map[string]any{"text": readable, "from": "de"}
	default:
		kitfake.Fail(w, 404, "unknown_task")
		return
	}
	res := map[string]any{"task": task, "model": "Fake-4B", "output": out, "ms": 5, "cached": false}
	if !body.Stream {
		kitfake.WriteJSON(w, res)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	for _, piece := range strings.SplitAfter(readable, " ") {
		b, _ := json.Marshal(map[string]string{"text": piece})
		fmt.Fprintf(w, "event: delta\ndata: %s\n\n", b)
	}
	b, _ := json.Marshal(res)
	fmt.Fprintf(w, "event: done\ndata: %s\n\n", b)
}

// bag is a normalised bag-of-words vector of a text.
func bag(t string) []float32 {
	v := make([]float32, 384)
	for _, w := range strings.Fields(strings.ToLower(t)) {
		w = strings.Trim(w, ".,:;!?\"'")
		if len(w) < 4 {
			continue
		}
		h := fnv.New32a()
		h.Write([]byte(w))
		v[h.Sum32()%384]++
	}
	var n float64
	for _, x := range v {
		n += float64(x * x)
	}
	if n == 0 {
		v[0], n = 1, 1
	}
	for i := range v {
		v[i] = float32(float64(v[i]) / math.Sqrt(n))
	}
	return v
}
