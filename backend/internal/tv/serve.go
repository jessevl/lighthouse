// @file serve.go
// @description The TV routes' answers, made once per rebuild rather than once per request: the JSON, a gzipped copy
// and an ETag from its hash. A request whose If-None-Match names the ETag gets 304 and no body (the app asks for the
// guide every half hour, and it changes every four hours); one that accepts gzip gets the gzipped copy (the guide is
// some 70 KB of JSON and about 15 KB gzipped). The ETag is weak: the two copies are the same answer.
// Used by: routes.go.
package tv

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"sync"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// packed is one answer, ready to send.
type packed struct {
	raw, gz []byte
	etag    string
}

// packer makes the answer for a value once and gives it again while the value is the same.
type packer struct {
	mu sync.Mutex
	of any
	p  *packed
}

func (k *packer) get(v any) (*packed, error) {
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.p != nil && k.of == v {
		return k.p, nil
	}
	p, err := pack(v)
	if err != nil {
		return nil, err
	}
	k.of, k.p = v, p
	return p, nil
}

func pack(v any) (*packed, error) {
	raw, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	var gz bytes.Buffer
	w, _ := gzip.NewWriterLevel(&gz, gzip.BestCompression)
	if _, err := w.Write(raw); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	sum := sha256.Sum256(raw)
	return &packed{raw: raw, gz: gz.Bytes(), etag: `W/"` + hex.EncodeToString(sum[:12]) + `"`}, nil
}

// send writes the answer: 304 when the app has it already, gzipped when it may be.
func (p *packed) send(e *core.RequestEvent) error {
	h := e.Response.Header()
	h.Set("Cache-Control", "private, max-age=300")
	h.Set("ETag", p.etag)
	h.Add("Vary", "Accept-Encoding")
	if etagMatches(e.Request.Header.Get("If-None-Match"), p.etag) {
		return e.NoContent(http.StatusNotModified)
	}
	if acceptsGzip(e.Request.Header.Get("Accept-Encoding")) {
		h.Set("Content-Encoding", "gzip")
		return e.Blob(http.StatusOK, "application/json", p.gz)
	}
	return e.Blob(http.StatusOK, "application/json", p.raw)
}

// etagMatches compares weakly, as If-None-Match does: "*" or any listed tag, W/ or not.
func etagMatches(header, etag string) bool {
	want := strings.TrimPrefix(etag, "W/")
	for _, t := range strings.Split(header, ",") {
		t = strings.TrimSpace(t)
		if t == "*" || strings.TrimPrefix(t, "W/") == want {
			return true
		}
	}
	return false
}

// acceptsGzip reads Accept-Encoding: gzip listed and not refused with q=0.
func acceptsGzip(header string) bool {
	for _, part := range strings.Split(header, ",") {
		name, params, _ := strings.Cut(strings.TrimSpace(part), ";")
		if !strings.EqualFold(strings.TrimSpace(name), "gzip") {
			continue
		}
		q := strings.ReplaceAll(strings.ToLower(params), " ", "")
		return q != "q=0" && q != "q=0.0" && q != "q=0.00" && q != "q=0.000"
	}
	return false
}
