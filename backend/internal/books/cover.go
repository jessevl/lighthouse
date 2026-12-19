// @file cover.go
// @description Turns an EPUB's embedded cover into the file the cover route serves: at most 1024 px wide, JPEG at quality 90. A cover that cannot be decoded is stored as it came, keeping its own extension.
// Used by: routes.go (upload), backfill.go.
//
// golang.org/x/image does the work: draw.CatmullRom for the downscale, x/image/webp for WebP input (JPEG, PNG and GIF
// come from the standard library). Pictures with transparency are flattened onto white (JPEG has
// no alpha, and the colour under it is usually black). A picture over maxPixels is not decoded, only stored, so a
// decompression bomb cannot exhaust memory.
package books

import (
	"bytes"
	"image"
	"image/color"
	"image/draw"
	_ "image/gif" // registers the GIF decoder
	"image/jpeg"
	_ "image/png" // registers the PNG decoder
	"strings"

	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // registers the WebP decoder with image.Decode
)

const (
	coverWidth   = 1024
	coverQuality = 90
	maxPixels    = 80_000_000
)

// EncodeCover returns the normalised JPEG, or an error when the picture cannot be read or is too large to decode.
func EncodeCover(data []byte) ([]byte, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > maxPixels {
		return nil, image.ErrFormat
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w > coverWidth {
		h = int(float64(h)*float64(coverWidth)/float64(w) + 0.5)
		w = coverWidth
		if h < 1 {
			h = 1
		}
	}
	// Flatten onto white while scaling: Over blends the (possibly transparent) source onto the opaque background.
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(dst, dst.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	if w == b.Dx() && h == b.Dy() {
		draw.Draw(dst, dst.Bounds(), src, b.Min, draw.Over)
	} else {
		xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, b, xdraw.Over, nil)
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, dst, &jpeg.Options{Quality: coverQuality}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// CoverFile picks what to store: the re-encoded JPEG named <id>.jpg, or the original bytes named after their type.
func CoverFile(data []byte, mime, id string) (name string, content []byte) {
	if jpg, err := EncodeCover(data); err == nil {
		return id + ".jpg", jpg
	}
	ext := "jpg"
	switch {
	case strings.Contains(mime, "png"):
		ext = "png"
	case strings.Contains(mime, "gif"):
		ext = "gif"
	case strings.Contains(mime, "webp"):
		ext = "webp"
	}
	return id + "." + ext, data
}

// pixelArea is width times height of an image, or 0 when it cannot be read.
func pixelArea(data []byte) int {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return 0
	}
	return cfg.Width * cfg.Height
}

func bytesReader(b []byte) *bytes.Reader { return bytes.NewReader(b) }
