// @file client.go
// @description The client of Compass, the suite's local AI companion service (its contract is compass/docs/api.md):
// capabilities, text tasks (plain and streamed), text embeddings and speech. Every call carries the app's token and an
// `X-Priority` (`now` when a person waits, `later` for background work). Any failure is "no AI result this time": the
// callers never show a Compass error to a person except in Settings' Test.
// Used by: the Service (worker and routes) in this package.
//
// The address is the admin's or the environment's, never a reader's, and Compass sits on a private network by design,
// so calls go through a plain http.Client rather than netguard (which refuses private addresses). Answers are read
// capped.
package compass

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	kitcompass "github.com/jessevl/frameer/go/compass"
)

// Priorities of a call.
const (
	Now   = "now"
	Later = "later"
)

// Voice is one of Compass's voices.
type Voice struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Lang   string `json:"lang"`
	Gender string `json:"gender"`
}

// Language is the voice's language without its region: "en" for "en-GB".
func (v Voice) Language() string {
	lang, _, _ := strings.Cut(v.Lang, "-")
	return lang
}

// voice finds one of Compass's voices.
func (c *Caps) voice(id string) (Voice, bool) {
	if c != nil {
		for _, v := range c.Voices {
			if v.ID == id {
				return v, true
			}
		}
	}
	return Voice{}, false
}

// Caps is what GET /v1/capabilities answers.
type Caps struct {
	Version string            `json:"version"`
	Device  string            `json:"device"`
	Models  map[string]string `json:"models"`
	Tasks   []string          `json:"tasks"`
	Embed   struct {
		Text struct {
			Dims int `json:"dims"`
		} `json:"text"`
	} `json:"embed"`
	Voices  []Voice           `json:"voices"`
	Loading []json.RawMessage `json:"loading"`
}

// HasTask reports whether Compass offers a text task.
func (c *Caps) HasTask(task string) bool {
	if c == nil {
		return false
	}
	for _, t := range c.Tasks {
		if t == task {
			return true
		}
	}
	return false
}

// TextResult is the answer of a text task.
type TextResult struct {
	Task   string          `json:"task"`
	Model  string          `json:"model"`
	Output json.RawMessage `json:"output"`
	Ms     int             `json:"ms"`
	Cached bool            `json:"cached"`
}

// Error is a call Compass answered with an error (the kit's).
type Error = kitcompass.Error

// ErrOff means no Compass is configured.
var ErrOff = errors.New("compass: not configured")

// Config is where Compass is and the app's token.
type Config struct{ URL, Token string }

// On reports whether both parts are set.
func (c Config) On() bool { return c.URL != "" && c.Token != "" }

// Client calls Compass. Config is read on every call, so a change in Settings takes effect at once.
type Client struct {
	HTTP   *http.Client
	Config func() Config

	mu       sync.Mutex
	caps     *Caps
	capsAt   time.Time
	capsFor  Config
	capsErr  error
	capsTTL  time.Duration
	nowClock func() time.Time
	t        kitcompass.Transport
}

// NewClient returns a client reading its address and token from cfg.
func NewClient(cfg func() Config) *Client {
	return &Client{HTTP: &http.Client{Timeout: 10 * time.Minute}, Config: cfg, capsTTL: 10 * time.Minute, nowClock: time.Now}
}

const (
	maxJSON  = 4 << 20
	maxAudio = 64 << 20
)

func (c *Client) request(ctx context.Context, method, path, priority string, body any) (*http.Response, error) {
	cfg := c.Config()
	if !cfg.On() {
		return nil, ErrOff
	}
	var b []byte
	ctype := ""
	if body != nil {
		var err error
		if b, err = json.Marshal(body); err != nil {
			return nil, err
		}
		ctype = "application/json"
	}
	res, _, err := c.t.Do(ctx, kitcompass.Request{HTTP: c.HTTP, URL: cfg.URL, Token: cfg.Token, Method: method, Path: path, Priority: priority, ContentType: ctype, Body: b})
	return res, err
}

func decode(res *http.Response, out any) error {
	defer res.Body.Close()
	return json.NewDecoder(io.LimitReader(res.Body, maxJSON)).Decode(out)
}

// Health asks GET /v1/health (no token needed, but the address must be set).
func (c *Client) Health(ctx context.Context) (string, error) {
	cfg := c.Config()
	if cfg.URL == "" {
		return "", ErrOff
	}
	h, err := kitcompass.GetHealth(ctx, c.HTTP, cfg.URL)
	return h.Status, err
}

// Capabilities returns what Compass offers, read at most every ten minutes (and again after a change of address or
// token, or when Forget was called). A failure is remembered for a minute so a Compass that is down is not asked on
// every request. The read does not belong to the request that started it: a request cancelled meanwhile gets its own
// error back, the read finishes on its own timeout and is remembered, and a context error is never remembered (it says
// nothing about Compass).
func (c *Client) Capabilities(ctx context.Context) (*Caps, error) {
	cfg := c.Config()
	if !cfg.On() {
		return nil, ErrOff
	}
	c.mu.Lock()
	now := c.nowClock()
	if c.capsFor == cfg && !c.capsAt.IsZero() {
		ttl := c.capsTTL
		if c.capsErr != nil {
			ttl = time.Minute
		}
		if now.Sub(c.capsAt) < ttl {
			caps, err := c.caps, c.capsErr
			c.mu.Unlock()
			return caps, err
		}
	}
	c.mu.Unlock()
	type read struct {
		caps *Caps
		err  error
	}
	done := make(chan read, 1)
	go func() {
		caps, err := c.fetchCaps(context.WithoutCancel(ctx))
		if !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
			c.mu.Lock()
			c.caps, c.capsErr, c.capsAt, c.capsFor = caps, err, now, cfg
			c.mu.Unlock()
		}
		done <- read{caps, err}
	}()
	select {
	case r := <-done:
		return r.caps, r.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// fetchCaps reads the capabilities, within capsTimeout whatever the caller's context.
func (c *Client) fetchCaps(ctx context.Context) (*Caps, error) {
	ctx, cancel := context.WithTimeout(ctx, capsTimeout)
	defer cancel()
	res, err := c.request(ctx, http.MethodGet, "/v1/capabilities", "", nil)
	if err != nil {
		return nil, err
	}
	var caps Caps
	if err := decode(res, &caps); err != nil {
		return nil, fmt.Errorf("compass capabilities: %w", err)
	}
	return &caps, nil
}

// capsTimeout bounds a capabilities read.
const capsTimeout = 10 * time.Second

// Forget drops the remembered capabilities (a 503 loading, a change in Settings).
func (c *Client) Forget() {
	c.mu.Lock()
	c.capsAt = time.Time{}
	c.mu.Unlock()
}

func (c *Client) noteFailure(err error) {
	if kitcompass.IsLoading(err) {
		c.Forget()
	}
}

// Text runs a text task and waits for its answer.
func (c *Client) Text(ctx context.Context, task string, input any, priority string) (*TextResult, error) {
	res, err := c.request(ctx, http.MethodPost, "/v1/text/"+task, priority, map[string]any{"input": input})
	if err != nil {
		c.noteFailure(err)
		return nil, err
	}
	var out TextResult
	if err := decode(res, &out); err != nil {
		return nil, fmt.Errorf("compass %s: %w", task, err)
	}
	return &out, nil
}

// TextStream runs a text task with `now` and streams: onDelta gets each piece of the readable output as it is
// written; the return is the final answer (the same body Text returns).
func (c *Client) TextStream(ctx context.Context, task string, input any, onDelta func(string)) (*TextResult, error) {
	res, err := c.request(ctx, http.MethodPost, "/v1/text/"+task, Now, map[string]any{"input": input, "stream": true})
	if err != nil {
		c.noteFailure(err)
		return nil, err
	}
	defer res.Body.Close()
	if !strings.HasPrefix(res.Header.Get("Content-Type"), "text/event-stream") {
		// A Compass that answers in one piece (a cached result) is fine too.
		var out TextResult
		if err := json.NewDecoder(io.LimitReader(res.Body, maxJSON)).Decode(&out); err != nil {
			return nil, fmt.Errorf("compass %s: %w", task, err)
		}
		return &out, nil
	}
	var result *TextResult
	err = readEvents(io.LimitReader(res.Body, maxJSON), func(event string, data []byte) error {
		switch event {
		case "delta":
			var d struct {
				Text string `json:"text"`
			}
			if json.Unmarshal(data, &d) == nil && d.Text != "" && onDelta != nil {
				onDelta(d.Text)
			}
		case "done":
			var out TextResult
			if err := json.Unmarshal(data, &out); err != nil {
				return fmt.Errorf("compass %s done: %w", task, err)
			}
			result = &out
		case "error":
			var body struct {
				Error struct{ Code, Message string } `json:"error"`
			}
			_ = json.Unmarshal(data, &body)
			return &Error{Status: http.StatusBadGateway, Code: body.Error.Code, Message: body.Error.Message}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if result == nil {
		return nil, fmt.Errorf("compass %s: the stream ended without an answer", task)
	}
	return result, nil
}

// readEvents reads a text/event-stream and calls fn for each event.
func readEvents(r io.Reader, fn func(event string, data []byte) error) error {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64<<10), maxJSON)
	event := "message"
	var data bytes.Buffer
	flush := func() error {
		if data.Len() == 0 {
			event = "message"
			return nil
		}
		err := fn(event, bytes.TrimSuffix(data.Bytes(), []byte("\n")))
		event = "message"
		data.Reset()
		return err
	}
	for sc.Scan() {
		line := sc.Text()
		switch {
		case line == "":
			if err := flush(); err != nil {
				return err
			}
		case strings.HasPrefix(line, "event:"):
			event = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
		case strings.HasPrefix(line, "data:"):
			data.WriteString(strings.TrimPrefix(strings.TrimPrefix(line, "data:"), " "))
			data.WriteByte('\n')
		}
	}
	if err := sc.Err(); err != nil {
		return err
	}
	return flush()
}

// Embed returns the text embeddings (passage mode) of texts, at most 64, and the model that made them.
func (c *Client) Embed(ctx context.Context, texts []string, priority string) (string, [][]float32, error) {
	res, err := c.request(ctx, http.MethodPost, "/v1/embed", priority, map[string]any{"space": "text", "mode": "passage", "texts": texts})
	if err != nil {
		c.noteFailure(err)
		return "", nil, err
	}
	var out struct {
		Model   string      `json:"model"`
		Vectors [][]float32 `json:"vectors"`
	}
	if err := decode(res, &out); err != nil {
		return "", nil, fmt.Errorf("compass embed: %w", err)
	}
	if len(out.Vectors) != len(texts) {
		return "", nil, fmt.Errorf("compass embed: %d vectors for %d texts", len(out.Vectors), len(texts))
	}
	return out.Model, out.Vectors, nil
}

// Speak returns the spoken text as MP3 (streamed as it is spoken); the caller closes the body. The language is the
// voice's, so a passage that quotes another language is not refused.
func (c *Client) Speak(ctx context.Context, text string, voice Voice, priority string) (io.ReadCloser, error) {
	res, err := c.request(ctx, http.MethodPost, "/v1/speak", priority, map[string]any{"text": text, "voice": voice.ID, "lang": voice.Language(), "format": "mp3"})
	if err != nil {
		c.noteFailure(err)
		return nil, err
	}
	return struct {
		io.Reader
		io.Closer
	}{io.LimitReader(res.Body, maxAudio), res.Body}, nil
}
