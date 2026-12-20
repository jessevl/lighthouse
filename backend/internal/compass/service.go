// @file service.go
// @description Lighthouse's side of Compass: where it is (the environment first, then Settings, Compass), which features
// the admin left on, which ones Compass can do now (its capabilities), and each person's own choices (the AI text they
// hide, the languages they read, their voice). A feature shows only when the admin's switch is on and Compass lists
// what it needs; without Compass everything else works the same.
// Used by: internal/server (wiring), the routes and the worker in this package.
package compass

import (
	"context"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/feeds"
	"lighthouse/internal/settings"
)

// EditorNote turns Today's editor's note on: Compass's `cover` task writes it into each new edition. It is off
// because small models write it unevenly. While it is off the "today" feature is not offered at all: the worker
// never asks Compass for it, the app draws none and Settings has no switch for it. Nothing else depends on it.
// (A variable only so the tests can keep the note's code covered.)
var EditorNote = false

// Features are the switches an admin has, each on unless switched off (`compass.<name>` = false).
func Features() []string {
	return withNote([]string{"summary", "today", "voice", "related", "translate", "digest"})
}

// Hideable are the kinds of machine text a person may hide for themselves (`user.ai.hidden`).
func Hideable() []string { return withNote([]string{"summary", "today", "digest"}) }

// withNote drops "today" from a feature list while the editor's note is off.
func withNote(fs []string) []string {
	if EditorNote {
		return fs
	}
	return slices.DeleteFunc(fs, func(f string) bool { return f == "today" })
}

// DefaultLanguages is what a person reads until they say otherwise (`user.ai.languages`); the first is where
// translations go.
var DefaultLanguages = []string{"en"}

// DefaultRelatedThreshold is the margin by which two stories' title-and-lead vectors must stand out from their
// neighbourhoods to tell the same news: 2·cos(a, b) − hub(a) − hub(b), where hub is a story's mean cosine to its five
// nearest stories of the same 48 hours. Raw cosines of the small multilingual model are bunched (a Dutch and an English
// report of one event 0.83, unrelated English stories up to 0.84); the margin parts them (0.10 for the
// same news against at most 0.05 for different news, over a few days of English and Dutch feeds).
const DefaultRelatedThreshold = 0.06

// relatedFloor is the cosine below which two stories are never the same news, whatever their neighbourhoods.
const relatedFloor = 0.78

// Service ties Compass to Lighthouse's data.
type Service struct {
	App      core.App
	Settings *settings.Service
	Feeds    *feeds.Service
	Client   *Client
	DataDir  string
	Log      *slog.Logger
	// EnvURL and EnvToken come from LIGHTHOUSE_COMPASS_URL and LIGHTHOUSE_COMPASS_TOKEN; when set, Settings cannot
	// change them.
	EnvURL, EnvToken string
	// Now is the clock (tests).
	Now func() time.Time
	// Editions are Today's bound editions, whose lines the worker writes (internal/edition).
	Editions Editions

	worker *worker
}

// New returns the service; Start runs its background worker.
func New(app core.App, st *settings.Service, fs *feeds.Service, dataDir, envURL, envToken string) *Service {
	s := &Service{App: app, Settings: st, Feeds: fs, DataDir: dataDir, Log: app.Logger(), EnvURL: envURL, EnvToken: envToken, Now: time.Now}
	s.Client = NewClient(s.config)
	s.worker = newWorker(s)
	return s
}

// Managed reports whether the environment sets Compass (Settings shows the fields locked).
func (s *Service) Managed() bool { return s.EnvURL != "" || s.EnvToken != "" }

func (s *Service) config() Config {
	if s.Managed() {
		return Config{URL: s.EnvURL, Token: s.EnvToken}
	}
	return Config{URL: s.Settings.String("compass.url"), Token: s.Settings.String("compass.token")}
}

// Configured reports whether an address and a token are known.
func (s *Service) Configured() bool { return s.config().On() }

// Switch reports whether the admin left a feature on.
func (s *Service) Switch(name string) bool { return s.Settings.Bool("compass."+name, true) }

// RelatedThreshold is the margin above which two stories fold together (`compass.related_threshold` overrides it).
func (s *Service) RelatedThreshold() float64 {
	if v, ok := s.Settings.Get("compass.related_threshold", settings.SystemScope); ok {
		if f, ok := v.(float64); ok && f > 0 && f < 0.5 {
			return f
		}
	}
	return DefaultRelatedThreshold
}

// needs reports whether Compass's capabilities cover a feature.
func needs(caps *Caps, name string) bool {
	if caps == nil {
		return false
	}
	switch name {
	case "summary":
		return caps.HasTask("summary")
	case "today":
		return EditorNote && caps.HasTask("cover")
	case "voice":
		return len(caps.Voices) > 0
	case "related":
		return caps.Embed.Text.Dims > 0
	case "translate":
		return caps.HasTask("translate")
	case "digest":
		return caps.HasTask("digest")
	}
	return false
}

// Can reports, per feature, whether it may be used now: switched on and offered by Compass.
func (s *Service) Can(ctx context.Context) (map[string]bool, *Caps) {
	out := map[string]bool{}
	caps, err := s.Client.Capabilities(ctx)
	if err != nil {
		caps = nil
	}
	for _, f := range Features() {
		out[f] = s.Switch(f) && needs(caps, f)
	}
	return out, caps
}

// userList reads a list of strings from a person's settings.
func (s *Service) userList(userID, key string) ([]string, bool) {
	v, ok := s.Settings.Get(key, settings.UserScope(userID))
	if !ok {
		return nil, false
	}
	raw, ok := v.([]any)
	if !ok {
		return nil, false
	}
	out := make([]string, 0, len(raw))
	for _, x := range raw {
		if str, ok := x.(string); ok && str != "" {
			out = append(out, str)
		}
	}
	return out, true
}

// Hidden is the machine text a person chose not to see.
func (s *Service) Hidden(userID string) []string {
	h, _ := s.userList(userID, "ai.hidden")
	out := []string{}
	for _, k := range h {
		if slices.Contains(Hideable(), k) {
			out = append(out, k)
		}
	}
	return out
}

// Languages are the languages a person reads, first the one translations go to.
func (s *Service) Languages(userID string) []string {
	if l, ok := s.userList(userID, "ai.languages"); ok && len(l) > 0 {
		return l
	}
	return DefaultLanguages
}

// voiceKey is the setting that holds a person's voice for a language. English has the plain key.
func voiceKey(lang string) string {
	if lang == "en" {
		return "speech.voice"
	}
	return "speech.voice." + lang
}

// VoiceFor is the voice that reads a language to a person: the one they chose, or Compass's first for it. An unknown
// language ("") counts as English. The answer is "" when no voice speaks the language.
func (s *Service) VoiceFor(userID, lang string, caps *Caps) string {
	if lang == "" {
		lang = "en"
	}
	v, _ := s.Settings.Get(voiceKey(lang), settings.UserScope(userID))
	chosen, _ := v.(string)
	if caps == nil {
		return chosen
	}
	first := ""
	for _, voice := range caps.Voices {
		if voice.Language() != lang {
			continue
		}
		if voice.ID == chosen {
			return chosen
		}
		if first == "" {
			first = voice.ID
		}
	}
	return first
}

// voicesFor is a person's voice for every language Compass speaks.
func (s *Service) voicesFor(userID string, caps *Caps) map[string]string {
	out := map[string]string{}
	if caps != nil {
		for _, voice := range caps.Voices {
			if lang := voice.Language(); out[lang] == "" {
				out[lang] = s.VoiceFor(userID, lang, caps)
			}
		}
	}
	return out
}

// speechDir is where spoken passages are kept (disposable: a cache like the covers).
func (s *Service) speechDir() string { return filepath.Join(s.DataDir, "cache", "speech") }

// Start runs the worker until Stop. Call once, on serve.
func (s *Service) Start() { s.worker.start() }

// Stop ends the worker and waits for it.
func (s *Service) Stop() { s.worker.stop() }

// Wake asks the worker to look for work now (new stories, a story added to Up next, an edition to compose).
func (s *Service) Wake() { s.worker.wake() }

// ensureDir makes a directory.
func ensureDir(dir string) error { return os.MkdirAll(dir, 0o755) }

// RunOnce does one background pass now and returns when there is no work left or a call failed (tests).
func (s *Service) RunOnce(ctx context.Context) { s.worker.pass(ctx) }
