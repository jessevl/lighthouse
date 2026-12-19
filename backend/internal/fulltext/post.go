// @file post.go
// @description Post-processing of the extracted article: lazy images and relative URLs resolved, the sanitiser, structural container divs flattened, vendor caption containers turned into figcaption, bare images wrapped in figures with captions, and empty elements removed. One parse of the fragment serves all the DOM steps.
// Used by: extract.go.
//
// Empty p, div and span elements are removed in a DOM pass. An image alone in a paragraph becomes a figure in place of
// the paragraph, so that removal cannot take the picture with it.
package fulltext

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"

	"lighthouse/internal/htmlx"
)

var (
	manyNewlines = regexp.MustCompile(`\n{3,}`)

	imgSel      = mustSel(`img`)
	figureSel   = mustSel(`figure`)
	divSel      = mustSel(`div, section`)
	captionSel  = mustSel(`[data-testid*="caption"], [data-testid*="Caption"], .caption, [class*="caption"]`)
	figcapSel   = mustSel(`figcaption`)
	emptyishSel = mustSel(`p, div, span`)
)

// wpCaptionAttrs hold a WordPress image's caption; wpNoiseAttrs are its metadata, dropped from the tag.
var (
	wpCaptionAttrs = []string{"data-image-caption", "data-image-description"}
	wpNoiseAttrs   = []string{
		"data-attachment-id", "data-permalink", "data-orig-file", "data-orig-size", "data-comments-opened",
		"data-image-meta", "data-image-title", "data-image-description", "data-image-caption",
		"data-medium-file", "data-large-file",
	}
)

// blockTags are the children a container div may have and still be flattened into its parent.
var blockTags = map[string]bool{
	"p": true, "h1": true, "h2": true, "h3": true, "h4": true, "h5": true, "h6": true,
	"figure": true, "blockquote": true, "ul": true, "ol": true, "li": true, "pre": true, "table": true,
	"thead": true, "tbody": true, "tr": true, "th": true, "td": true, "hr": true, "dl": true, "dt": true, "dd": true,
	"div": true, "section": true, "aside": true, "details": true, "summary": true, "header": true, "footer": true,
}

// postProcess cleans article HTML for the reader.
func postProcess(content, pageURL string) string {
	content = htmlx.ResolveLazyImages(content)
	content = htmlx.ResolveRelativeURLs(content, pageURL)

	root := parseFragment(content)
	flattenContainerDivs(root)
	normalizeFigureCaptions(root)
	wrapImagesInFigures(root)
	removeEmpty(root)

	out := manyNewlines.ReplaceAllString(innerHTML(root), "\n\n")
	// Sanitise last: the passes above read attributes (captions) that the allowlist drops, and nothing they write
	// may reach the reader unchecked.
	return strings.TrimSpace(htmlx.SanitizeHTML(out))
}

// flattenContainerDivs unwraps divs and sections that only group block children (NatGeo wraps every paragraph
// group and figure in its own), so figures and paragraphs become siblings and the reader can float text around a
// figure. Several passes, because unwrapping one level exposes the next.
func flattenContainerDivs(root *html.Node) {
	for pass := 0; pass < 12; pass++ {
		changed := false
		for _, div := range divSel.MatchAll(root) {
			if div.Parent == nil || !flattenable(div) {
				continue
			}
			parent := div.Parent
			for div.FirstChild != nil {
				c := div.FirstChild
				div.RemoveChild(c)
				parent.InsertBefore(c, div)
			}
			parent.RemoveChild(div)
			changed = true
		}
		if !changed {
			return
		}
	}
}

func flattenable(div *html.Node) bool {
	for c := div.FirstChild; c != nil; c = c.NextSibling {
		if c.Type == html.TextNode && strings.TrimSpace(c.Data) != "" {
			return false // direct text: keep
		}
	}
	kids := elementChildren(div)
	if len(kids) == 0 {
		return false
	}
	for _, k := range kids {
		if !blockTags[k.Data] {
			return false
		}
	}
	return true
}

// normalizeFigureCaptions turns a vendor caption container inside a figure (data-testid or a class naming
// "caption") into a figcaption, so wrapImagesInFigures sees a real one.
func normalizeFigureCaptions(root *html.Node) {
	for _, fig := range figureSel.MatchAll(root) {
		if figcapSel.MatchFirst(fig) != nil {
			continue
		}
		capEl := captionSel.MatchFirst(fig)
		if capEl == nil || capEl == fig {
			continue
		}
		text := strings.TrimSpace(textContent(capEl))
		if utf8.RuneCountInString(text) < 3 {
			remove(capEl)
			continue
		}
		fc := newElement("figcaption", atom.Figcaption, text)
		capEl.Parent.InsertBefore(fc, capEl)
		capEl.Parent.RemoveChild(capEl)
	}
}

// wrapImagesInFigures puts every picture in a figure and gives it a caption from WordPress's caption attribute or
// from meaningful alt text, and drops WordPress's metadata attributes.
func wrapImagesInFigures(root *html.Node) {
	for _, img := range imgSel.MatchAll(root) {
		caption := ""
		for _, a := range wpCaptionAttrs {
			val := attr(img, a)
			if val == "" {
				continue
			}
			// The attribute may itself be HTML ("<p>Illustration of …</p>").
			if t := strings.TrimSpace(textContent(parseFragment(val))); utf8.RuneCountInString(t) > 3 {
				caption = t
				break
			}
		}
		if caption == "" {
			alt := strings.TrimSpace(attr(img, "alt"))
			low := strings.ToLower(alt)
			if utf8.RuneCountInString(alt) > 5 && low != "image" && !strings.HasPrefix(low, "image may contain") && low != "photo" {
				caption = alt
			}
		}
		delAttr(img, wpNoiseAttrs...)

		// Publishers often nest the img several divs inside a figure.
		var fig *html.Node
		for p := img.Parent; p != nil; p = p.Parent {
			if isTag(p, "figure") {
				fig = p
				break
			}
		}
		if fig != nil {
			if caption != "" && figcapSel.MatchFirst(fig) == nil {
				fig.AppendChild(newElement("figcaption", atom.Figcaption, caption))
			}
			continue
		}

		child := img
		if isTag(img.Parent, "a") {
			child = img.Parent
		}
		grand := child.Parent
		if grand == nil {
			continue
		}
		figure := newElement("figure", atom.Figure, "")
		grand.InsertBefore(figure, child)
		grand.RemoveChild(child)
		figure.AppendChild(child)
		if caption != "" {
			figure.AppendChild(newElement("figcaption", atom.Figcaption, caption))
		}
		// A paragraph that held only the picture is replaced by the figure (a figure cannot live in a p).
		if isTag(grand, "p") && grand.Parent != nil && onlyChild(grand, figure) {
			grand.RemoveChild(figure)
			grand.Parent.InsertBefore(figure, grand)
			grand.Parent.RemoveChild(grand)
		}
	}
}

// onlyChild says whether n holds nothing but the element and whitespace.
func onlyChild(n, el *html.Node) bool {
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if c == el {
			continue
		}
		if c.Type == html.TextNode && strings.TrimSpace(c.Data) == "" {
			continue
		}
		return false
	}
	return true
}

// removeEmpty drops p, div and span elements with nothing in them but whitespace, in one pass: an element that
// only becomes empty because its child was removed stays, as with the regular expression it replaces.
func removeEmpty(root *html.Node) {
	for _, el := range emptyishSel.MatchAll(root) {
		empty := true
		for c := el.FirstChild; c != nil; c = c.NextSibling {
			if c.Type != html.TextNode || strings.TrimSpace(c.Data) != "" {
				empty = false
				break
			}
		}
		if empty {
			remove(el)
		}
	}
}
