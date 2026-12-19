// @file speech.go
// @description The server voice: a story's spoken passages (cut here, so the device and the background work ask for the
// same ones), each spoken by Compass (Kokoro, English only) into MP3 and kept in `DATA_DIR/cache/speech` under the hash of
// the voice and the passage, so a passage made ahead for Up next, or asked twice, is a file read. A passage asked while
// nothing is cached streams to the device as Compass speaks it and lands in the cache at the end.
// Used by: routes.go (passages, passage audio, preview), worker.go (Up next made ahead).
package compass

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/httperr"
)

// The stopwords of the languages a story may be in, as the app's lib/lang.ts has them.
var stopwords = map[string]map[string]bool{}

func init() {
	for lang, words := range map[string]string{
		"en": "the and of to is that with for was are this have from not but they which you their has were will would been about",
		"nl": "de het een en van dat niet met voor ook zijn maar wordt naar bij aan deze heeft door als nog worden werd haar zij",
		"de": "der die das und ist nicht mit ein eine auf den für von dem sich auch wird zu sind aber noch wie nach wurde hat",
		"fr": "le les des est une pour dans que qui pas sur au avec ont cette sont mais plus par être aux ses leur",
		"es": "el los las una por con para que del es se más pero como su sus está fue han muy también sobre",
		"it": "il gli che di della per con una sono non più nel anche come ma delle degli alla questo stato hanno",
	} {
		set := map[string]bool{}
		for _, w := range strings.Fields(words) {
			set[w] = true
		}
		stopwords[lang] = set
	}
}

var wordRe = regexp.MustCompile(`[\p{L}']+`)

// DetectLang guesses a text's language from its first 2,000 characters by stopwords (6 hits, 1.3 times the runner-up),
// or "" when it cannot say.
func DetectLang(text string) string {
	if len(text) > 2000 {
		text = text[:2000]
	}
	hits := map[string]int{}
	for _, w := range wordRe.FindAllString(strings.ToLower(text), -1) {
		for lang, set := range stopwords {
			if set[w] {
				hits[lang]++
			}
		}
	}
	best, second, bestLang := 0, 0, ""
	for lang, n := range hits {
		switch {
		case n > best || (n == best && lang < bestLang):
			second, best, bestLang = best, n, lang
		case n > second:
			second = n
		}
	}
	if best < 6 || float64(best) < float64(second)*1.3 {
		return ""
	}
	return bestLang
}

// passages returns a story's spoken passages and its language. With fetch, a feed's preview is first replaced by the
// full article (Listen speaks the whole story).
func (s *Service) passages(ctx context.Context, userID, entryID string, fetch bool) ([]string, string, error) {
	var row struct {
		Content string `db:"content"`
		Fetched bool   `db:"content_fetched"`
		Source  string `db:"source_type"`
		Output  string `db:"output"`
	}
	err := s.App.DB().NewQuery(`SELECT e.content, e.content_fetched, f.source_type, COALESCE(t.output, '') AS output
		FROM entries e JOIN feeds f ON f.id = e.feed_id
		LEFT JOIN entry_ai a ON a.entry_id = e.id LEFT JOIN ai_texts t ON t.key = a.summary_key AND a.summary_key != ''
		WHERE e.id = {:e} AND e.user_id = {:u}`).Bind(dbx.Params{"e": entryID, "u": userID}).One(&row)
	if err != nil {
		return nil, "", httperr.NotFound("Entry not found")
	}
	content := row.Content
	if fetch && !row.Fetched && (row.Source == "" || row.Source == "rss" || row.Source == "saved") && s.Feeds != nil {
		if full, err := s.Feeds.FullText(ctx, userID, entryID); err == nil && full != "" {
			content = full
		}
	}
	paras := SpeechText(content)
	return Passages(paras), DetectLang(strings.Join(paras, " ")), nil
}

// speechFile is where a spoken passage is kept.
func (s *Service) speechFile(voice, text string) string {
	return filepath.Join(s.speechDir(), Hash("speak-v1", voice, text)+".mp3")
}

// speakToCache has Compass speak a passage into the cache, copying the audio to w as it arrives when w is not nil.
func (s *Service) speakToCache(ctx context.Context, voice, text, priority string, w io.Writer) error {
	if err := ensureDir(s.speechDir()); err != nil {
		return err
	}
	body, err := s.Client.Speak(ctx, text, voice, priority)
	if err != nil {
		return err
	}
	defer body.Close()
	tmp, err := os.CreateTemp(s.speechDir(), "part-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	dst := io.Writer(tmp)
	if w != nil {
		dst = &teeWriter{file: tmp, out: w}
	}
	n, err := io.Copy(dst, body)
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return fmt.Errorf("speak: %w", err)
	}
	if n == 0 {
		return fmt.Errorf("speak: no audio")
	}
	return os.Rename(tmp.Name(), s.speechFile(voice, text))
}

// teeWriter writes the audio to the cache file and sends each piece on to the device at once (it starts playing while
// the rest is spoken). A failed write to the device only stops the copies to it; but a device that goes away cancels
// the request's context, which ends Compass's answer too, so that passage is not kept (the worker speaks it later).
type teeWriter struct {
	file   io.Writer
	out    io.Writer
	outErr bool
}

func (t *teeWriter) Write(p []byte) (int, error) {
	n, err := t.file.Write(p)
	if err != nil {
		return n, err
	}
	if !t.outErr {
		if _, werr := t.out.Write(p); werr != nil {
			t.outErr = true
		} else if fl, ok := t.out.(interface{ Flush() }); ok {
			fl.Flush()
		}
	}
	return n, nil
}
