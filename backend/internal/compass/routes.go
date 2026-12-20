// @file routes.go
// @description The /v1 routes of the Compass features (docs/api/ai.md): what may show for this person (`GET /v1/ai`),
// Settings' Test and AI use (routes_usage.go), the "While you were away" digest and a story's translation
// (streamed as server-sent events when written now, JSON when already stored), and the server voice (a story's
// passages, each passage's audio, a voice preview). Every route is the signed-in person's: a story of another person
// is a 404. A Compass that is away or refuses answers 503 "unavailable"; the app shows nothing for it.
// Used by: internal/server (registration).
package compass

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"

	"lighthouse/internal/accounts"
	"lighthouse/internal/httperr"
	"lighthouse/internal/settings"
)

const maxBody = 256 << 10

// Register adds the routes to the /v1 group.
func (s *Service) Register(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/ai", api(s.status))
	g.POST("/ai/test", api(s.test))
	g.GET("/ai/usage", api(s.usage))
	g.POST("/ai/digest", api(s.digest))
	g.POST("/entries/{id}/translate", api(s.translate))
	g.GET("/entries/{id}/speech", api(s.speechPassages))
	g.GET("/entries/{id}/speech/{n}", api(s.speechAudio))
	g.GET("/speech/preview", api(s.speechPreview))
}

func api(fn func(e *core.RequestEvent) error) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		err := fn(e)
		if err == nil {
			return nil
		}
		if he, ok := httperr.As(err); ok {
			return e.JSON(he.Status, map[string]string{"error_message": he.Message})
		}
		return err
	}
}

var errUnavailable = httperr.New(http.StatusServiceUnavailable, "unavailable")

func readJSON(e *core.RequestEvent, v any) error {
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, maxBody)).Decode(v); err != nil {
		return httperr.BadRequest("Request body must be a JSON object")
	}
	return nil
}

// status is what the app needs to know: which features may be used now (`can`), which stored machine text to show
// (`show`: the admin's switch and the person's choice, whether Compass is up or not), the person's languages and
// voice for each language, Compass's voices and models; an admin also gets where Compass is and whether the environment sets it.
func (s *Service) status(e *core.RequestEvent) error {
	uid := e.Auth.Id
	can, caps := s.Can(e.Request.Context())
	hidden := s.Hidden(uid)
	show := map[string]bool{}
	for _, f := range Features() {
		show[f] = s.Switch(f) && !slices.Contains(hidden, f)
	}
	out := map[string]any{
		"configured": s.Configured(), "can": can, "show": show, "hidden": hidden,
		"languages": s.Languages(uid), "voice_by_lang": s.voicesFor(uid, caps), "voices": []Voice{}, "models": map[string]string{},
	}
	if caps != nil {
		if caps.Voices != nil {
			out["voices"] = caps.Voices
		}
		if caps.Models != nil {
			out["models"] = caps.Models
		}
		out["device"] = caps.Device
	}
	if accounts.IsAdmin(e.Auth) {
		switches := map[string]bool{}
		for _, f := range Features() {
			switches[f] = s.Switch(f)
		}
		cfg := s.config()
		out["admin"] = map[string]any{"managed": s.Managed(), "url": cfg.URL, "token_set": cfg.Token != "", "switches": switches}
	}
	return e.JSON(http.StatusOK, out)
}

// test checks an address and token (the ones given, else the stored ones) against Compass: health, then capabilities.
// Admin only. The answer always is 200 with `ok` and what was found, so Settings can say what is wrong.
func (s *Service) test(e *core.RequestEvent) error {
	if !accounts.IsAdmin(e.Auth) {
		return httperr.New(http.StatusForbidden, "Admin access required")
	}
	var body struct {
		URL   string `json:"url"`
		Token string `json:"token"`
	}
	_ = json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, maxBody)).Decode(&body)
	cfg := s.config()
	if !s.Managed() {
		if u := strings.TrimSpace(body.URL); u != "" {
			cfg.URL = strings.TrimRight(u, "/")
		}
		if t := strings.TrimSpace(body.Token); t != "" && t != settings.Mask {
			cfg.Token = t
		}
	}
	if !strings.HasPrefix(cfg.URL, "http://") && !strings.HasPrefix(cfg.URL, "https://") {
		return e.JSON(http.StatusOK, map[string]any{"ok": false, "message": "Give an address that starts with http:// or https://"})
	}
	c := NewClient(func() Config { return cfg })
	ctx, cancel := context.WithTimeout(e.Request.Context(), 10*time.Second)
	defer cancel()
	health, err := c.Health(ctx)
	if err != nil {
		return e.JSON(http.StatusOK, map[string]any{"ok": false, "message": "No answer from that address"})
	}
	caps, err := c.Capabilities(ctx)
	if err != nil {
		var ce *Error
		if errors.As(err, &ce) && ce.Status == http.StatusUnauthorized {
			return e.JSON(http.StatusOK, map[string]any{"ok": false, "message": "Compass does not know this token"})
		}
		return e.JSON(http.StatusOK, map[string]any{"ok": false, "message": "Compass answered, but not its capabilities"})
	}
	s.Client.Forget()
	s.Wake()
	return e.JSON(http.StatusOK, map[string]any{"ok": true, "status": health, "version": caps.Version, "device": caps.Device, "models": caps.Models, "loading": len(caps.Loading) > 0})
}

func orLines(l []Line) []Line {
	if l == nil {
		return []Line{}
	}
	return l
}

// sse starts a server-sent event stream.
type sse struct {
	w    http.ResponseWriter
	mu   sync.Mutex
	done chan struct{}
}

// sseKeepAlive is how often a quiet stream sends a comment, so proxies keep it open while Compass thinks.
const sseKeepAlive = 15 * time.Second

// startSSE answers with an event stream at once. The server's five-minute write timeout is lifted for it (a slow
// CPU box can take longer than that to translate a long read), and a comment goes out while nothing else does.
// close must be called before the handler returns.
func startSSE(e *core.RequestEvent) *sse {
	h := e.Response.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no")
	_ = http.NewResponseController(e.Response).SetWriteDeadline(time.Time{})
	e.Response.WriteHeader(http.StatusOK)
	st := &sse{w: e.Response, done: make(chan struct{})}
	st.comment()
	go func() {
		t := time.NewTicker(sseKeepAlive)
		defer t.Stop()
		for {
			select {
			case <-st.done:
				return
			case <-e.Request.Context().Done():
				return
			case <-t.C:
				st.comment()
			}
		}
	}()
	return st
}

func (s *sse) flush() {
	if f, ok := s.w.(http.Flusher); ok {
		f.Flush()
	}
}

func (s *sse) comment() {
	s.mu.Lock()
	defer s.mu.Unlock()
	select {
	case <-s.done:
		return
	default:
	}
	fmt.Fprint(s.w, ": wait\n\n")
	s.flush()
}

func (s *sse) send(event string, v any) {
	b, _ := json.Marshal(v)
	s.mu.Lock()
	defer s.mu.Unlock()
	fmt.Fprintf(s.w, "event: %s\ndata: %s\n\n", event, b)
	s.flush()
}

// close stops the keep-alive; nothing is written after it.
func (s *sse) close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	select {
	case <-s.done:
	default:
		close(s.done)
	}
}

// digest writes "While you were away": the stories since `since` (ms; at most 14 days back), streamed. A digest
// already written for that day answers as JSON.
func (s *Service) digest(e *core.RequestEvent) error {
	var body struct {
		Since int64 `json:"since"`
	}
	if err := readJSON(e, &body); err != nil {
		return err
	}
	if body.Since <= 0 {
		return httperr.BadRequest("since must be a time in ms")
	}
	since := time.UnixMilli(body.Since)
	can, _ := s.Can(e.Request.Context())
	key := DigestKey(e.Auth.Id, since)
	if raw, model, ok := s.text(key); ok {
		var lines []Line
		_ = json.Unmarshal(raw, &lines)
		return e.JSON(http.StatusOK, map[string]any{"lines": orLines(lines), "model": model, "stories": s.cited(e.Auth.Id, lines)})
	}
	if !can["digest"] {
		return errUnavailable
	}
	input, ids, err := s.digestInput(e.Auth.Id, since)
	if err != nil {
		return err
	}
	if len(ids) < 3 {
		return e.JSON(http.StatusOK, map[string]any{"lines": []Line{}, "model": ""})
	}
	stream := startSSE(e)
	defer stream.close()
	res, err := s.Client.TextStream(e.Request.Context(), "digest", input, func(d string) { stream.send("delta", map[string]string{"text": d}) })
	if err != nil {
		s.Log.Debug("digest failed", "error", err)
		stream.send("error", map[string]string{"error_message": "unavailable"})
		return nil
	}
	lines := citedLines(res.Output, ids)
	if len(lines) > 5 {
		lines = lines[:5]
	}
	_ = s.putText(key, "digest", lines, res.Model)
	stream.send("done", map[string]any{"lines": lines, "model": res.Model, "stories": s.cited(e.Auth.Id, lines)})
	return nil
}

// citedStory names a story a line cites, so the app can draw its pill (the feed) and open it.
type citedStory struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Feed  string `json:"feed"`
}

// cited lists the person's stories the lines cite, in the order first cited.
func (s *Service) cited(userID string, lines []Line) []citedStory {
	var ids []string
	seen := map[string]bool{}
	for _, l := range lines {
		for _, id := range l.IDs {
			if !seen[id] {
				seen[id] = true
				ids = append(ids, id)
			}
		}
	}
	out := []citedStory{}
	list, err := s.stories(userID, ids)
	if err != nil {
		return out
	}
	for _, st := range list {
		out = append(out, citedStory{ID: st.ID, Title: st.Title, Feed: st.Source})
	}
	return out
}

// maxTranslateWords is what Compass translates of a story.
const maxTranslateWords = 4000

var langRe = regexp.MustCompile(`^[a-z]{2,3}$`)

// translate writes a story into the person's language (`to`, else the first they read), streamed paragraph by
// paragraph; a translation already made answers as JSON.
func (s *Service) translate(e *core.RequestEvent) error {
	var body struct {
		To string `json:"to"`
	}
	if err := readJSON(e, &body); err != nil {
		return err
	}
	to := strings.ToLower(strings.TrimSpace(body.To))
	if to == "" {
		to = s.Languages(e.Auth.Id)[0]
	}
	if !langRe.MatchString(to) {
		return httperr.BadRequest("to must be a language code such as en")
	}
	uid, id := e.Auth.Id, e.Request.PathValue("id")
	var row struct {
		Title   string `db:"title"`
		Content string `db:"content"`
		Fetched bool   `db:"content_fetched"`
	}
	if err := s.App.DB().NewQuery(`SELECT title, content, content_fetched FROM entries WHERE id = {:e} AND user_id = {:u}`).
		Bind(dbx.Params{"e": id, "u": uid}).One(&row); err != nil {
		return httperr.NotFound("Entry not found")
	}
	content := row.Content
	paras := Paragraphs(content)
	if !row.Fetched && Words(strings.Join(paras, " ")) < MinSummaryWords && s.Feeds != nil {
		if full, err := s.Feeds.FullText(e.Request.Context(), uid, id); err == nil && full != "" {
			paras = Paragraphs(full)
		}
	}
	paras = append([]string{strings.TrimSpace(row.Title)}, paras...)
	text := cutParagraphs(paras, maxTranslateWords)
	key := "translate:" + Hash(to, text)
	if raw, model, ok := s.text(key); ok {
		var t map[string]any
		_ = json.Unmarshal(raw, &t)
		t["model"] = model
		return e.JSON(http.StatusOK, t)
	}
	can, _ := s.Can(e.Request.Context())
	if !can["translate"] {
		return errUnavailable
	}
	stream := startSSE(e)
	defer stream.close()
	res, err := s.Client.TextStream(e.Request.Context(), "translate", map[string]any{"text": text, "to": to}, func(d string) {
		stream.send("delta", map[string]string{"text": d})
	})
	if err != nil {
		var ce *Error
		msg := "unavailable"
		if errors.As(err, &ce) && ce.Status == http.StatusUnprocessableEntity {
			msg = "unsupported"
		}
		stream.send("error", map[string]string{"error_message": msg})
		return nil
	}
	var out struct {
		Text string `json:"text"`
		From string `json:"from"`
	}
	_ = json.Unmarshal(res.Output, &out)
	parts := splitParagraphs(out.Text)
	t := map[string]any{"title": "", "paragraphs": []string{}, "from": out.From, "to": to}
	if len(parts) > 0 {
		t["title"], t["paragraphs"] = parts[0], parts[1:]
	}
	_ = s.putText(key, "translate", t, res.Model)
	t["model"] = res.Model
	stream.send("done", t)
	return nil
}

func cutParagraphs(paras []string, maxWords int) string {
	var out []string
	n := 0
	for _, p := range paras {
		w := Words(p)
		if n+w > maxWords && len(out) > 0 {
			break
		}
		n += w
		out = append(out, p)
	}
	return strings.Join(out, "\n\n")
}

var blankLines = regexp.MustCompile(`\n\s*\n`)

func splitParagraphs(s string) []string {
	var out []string
	for _, p := range blankLines.Split(strings.TrimSpace(s), -1) {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

// speechPassages answers a story's spoken passages and language (Listen asks for each passage's audio next).
func (s *Service) speechPassages(e *core.RequestEvent) error {
	can, caps := s.Can(e.Request.Context())
	if !can["voice"] {
		return errUnavailable
	}
	passages, lang, err := s.passages(e.Request.Context(), e.Auth.Id, e.Request.PathValue("id"), true)
	if err != nil {
		return err
	}
	if passages == nil {
		passages = []string{}
	}
	return e.JSON(http.StatusOK, map[string]any{"passages": passages, "lang": lang, "voice": s.VoiceFor(e.Auth.Id, lang, caps), "model": caps.Models["voice"]})
}

// voiceOf is the voice a request asks for when Compass has it and it speaks the language, else the person's. lang ""
// takes any voice.
func (s *Service) voiceOf(e *core.RequestEvent, lang string, caps *Caps) string {
	if v, ok := caps.voice(e.Request.URL.Query().Get("voice")); ok && (lang == "" || v.Language() == lang) {
		return v.ID
	}
	return s.VoiceFor(e.Auth.Id, lang, caps)
}

// speechAudio is one passage of a story as MP3: from the cache, else spoken now and streamed while it is written.
func (s *Service) speechAudio(e *core.RequestEvent) error {
	n, err := strconv.Atoi(strings.TrimSuffix(e.Request.PathValue("n"), ".mp3"))
	if err != nil || n < 0 {
		return httperr.BadRequest("n must be a passage number")
	}
	_, caps := s.Can(e.Request.Context())
	passages, lang, err := s.passages(e.Request.Context(), e.Auth.Id, e.Request.PathValue("id"), false)
	if err != nil {
		return err
	}
	if n >= len(passages) {
		return httperr.NotFound("No such passage")
	}
	priority := Now
	if e.Request.URL.Query().Get("ahead") == "1" {
		// A device keeping Up next offline: Compass speaks it when it is idle.
		priority = Later
	}
	return s.serveSpeech(e, s.voiceOf(e, lang, caps), passages[n], caps, priority)
}

// previewText is what a voice says in Settings.
var previewText = map[string]string{
	"en": "This is how your stories will sound. The quick brown fox reads the morning paper.",
	"nl": "Zo klinken je verhalen straks. De snelle bruine vos leest de ochtendkrant.",
}

func (s *Service) speechPreview(e *core.RequestEvent) error {
	_, caps := s.Can(e.Request.Context())
	id := s.voiceOf(e, "", caps)
	text := previewText["en"]
	if v, ok := caps.voice(id); ok && previewText[v.Language()] != "" {
		text = previewText[v.Language()]
	}
	return s.serveSpeech(e, id, text, caps, Now)
}

func (s *Service) serveSpeech(e *core.RequestEvent, voice, text string, caps *Caps, priority string) error {
	if voice == "" {
		if caps != nil && len(caps.Voices) > 0 {
			return httperr.New(http.StatusUnprocessableEntity, "No voice speaks this language")
		}
		return errUnavailable
	}
	path := s.speechFile(voice, text)
	if f, err := os.Open(path); err == nil {
		defer f.Close()
		info, _ := f.Stat()
		e.Response.Header().Set("Content-Type", "audio/mpeg")
		e.Response.Header().Set("Cache-Control", "private, max-age=86400")
		http.ServeContent(e.Response, e.Request, "speech.mp3", info.ModTime(), f)
		return nil
	}
	v, ok := caps.voice(voice)
	if !ok || !s.Switch("voice") {
		return errUnavailable
	}
	e.Response.Header().Set("Content-Type", "audio/mpeg")
	e.Response.Header().Set("Cache-Control", "no-store")
	w := &audioOut{w: e.Response}
	if err := s.speakToCache(e.Request.Context(), v, text, priority, w); err != nil {
		if !w.started {
			return errUnavailable
		}
		s.Log.Debug("speech ended early", "error", err)
	}
	return nil
}

// audioOut sends the status with the first piece of audio (so a failure before it can still answer 503) and flushes
// each piece.
type audioOut struct {
	w       http.ResponseWriter
	started bool
}

func (a *audioOut) Write(p []byte) (int, error) {
	if !a.started {
		a.started = true
		a.w.WriteHeader(http.StatusOK)
	}
	return a.w.Write(p)
}

func (a *audioOut) Flush() {
	if f, ok := a.w.(http.Flusher); ok {
		f.Flush()
	}
}
