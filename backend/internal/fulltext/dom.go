// @file dom.go
// @description Small DOM helpers over x/net/html and cascadia: innerHTML, textContent, selector queries with the selectors compiled once, and fragment parsing and rendering. They give the extractor the DOM operations it needs.
// Used by: extract.go, post.go, archive.go, nrc.go.
package fulltext

import (
	"strings"

	"github.com/andybalholm/cascadia"
	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// mustSel compiles a selector that is part of the program's tables; a typo fails the tests, not a request.
func mustSel(s string) cascadia.Selector {
	sel, err := cascadia.Compile(s)
	if err != nil {
		panic("fulltext: bad selector " + s + ": " + err.Error())
	}
	return sel
}

func mustSels(list []string) []cascadia.Selector {
	out := make([]cascadia.Selector, len(list))
	for i, s := range list {
		out[i] = mustSel(s)
	}
	return out
}

// innerHTML renders a node's children.
func innerHTML(n *html.Node) string {
	var b strings.Builder
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		renderNode(&b, c)
	}
	return b.String()
}

var voidTags = map[string]bool{
	"area": true, "base": true, "basefont": true, "bgsound": true, "br": true, "col": true, "embed": true,
	"frame": true, "hr": true, "img": true, "input": true, "keygen": true, "link": true, "meta": true,
	"param": true, "source": true, "track": true, "wbr": true,
}

var rawTextTags = map[string]bool{
	"iframe": true, "noembed": true, "noframes": true, "noscript": true, "plaintext": true, "script": true,
	"style": true, "xmp": true,
}

var (
	textEscaper = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", "\u00a0", "&nbsp;")
	attrEscaper = strings.NewReplacer("&", "&amp;", `"`, "&quot;", "\u00a0", "&nbsp;")
)

// renderNode serialises a node the way a browser's innerHTML does: only & < > are escaped in text, so quotes and
// apostrophes stay readable (x/net/html's own renderer writes them as &#34; and &#39;).
func renderNode(b *strings.Builder, n *html.Node) {
	switch n.Type {
	case html.TextNode:
		if n.Parent != nil && n.Parent.Type == html.ElementNode && rawTextTags[n.Parent.Data] {
			b.WriteString(n.Data)
		} else {
			b.WriteString(textEscaper.Replace(n.Data))
		}
	case html.CommentNode:
		b.WriteString("<!--" + n.Data + "-->")
	case html.DoctypeNode:
		b.WriteString("<!DOCTYPE " + n.Data + ">")
	case html.DocumentNode:
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			renderNode(b, c)
		}
	case html.ElementNode:
		b.WriteString("<" + n.Data)
		for _, a := range n.Attr {
			b.WriteByte(' ')
			if a.Namespace != "" {
				b.WriteString(a.Namespace + ":")
			}
			b.WriteString(a.Key + `="` + attrEscaper.Replace(a.Val) + `"`)
		}
		if voidTags[n.Data] && n.FirstChild == nil {
			b.WriteString("/>")
			return
		}
		b.WriteByte('>')
		// The parser drops a newline right after <pre>, so one that is data must be written twice.
		if (n.Data == "pre" || n.Data == "listing" || n.Data == "textarea") && n.FirstChild != nil &&
			n.FirstChild.Type == html.TextNode && strings.HasPrefix(n.FirstChild.Data, "\n") {
			b.WriteByte('\n')
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			renderNode(b, c)
		}
		b.WriteString("</" + n.Data + ">")
	}
}

// textContent is the text of a node and everything under it (comments excluded, as in the DOM).
func textContent(n *html.Node) string {
	var b strings.Builder
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.TextNode {
			b.WriteString(n.Data)
			return
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(n)
	return b.String()
}

func attr(n *html.Node, key string) string {
	for _, a := range n.Attr {
		if a.Key == key {
			return a.Val
		}
	}
	return ""
}

func setAttr(n *html.Node, key, val string) {
	for i := range n.Attr {
		if n.Attr[i].Key == key {
			n.Attr[i].Val = val
			return
		}
	}
	n.Attr = append(n.Attr, html.Attribute{Key: key, Val: val})
}

func delAttr(n *html.Node, keys ...string) {
	out := n.Attr[:0]
	for _, a := range n.Attr {
		drop := false
		for _, k := range keys {
			if a.Key == k {
				drop = true
				break
			}
		}
		if !drop {
			out = append(out, a)
		}
	}
	n.Attr = out
}

func remove(n *html.Node) {
	if n.Parent != nil {
		n.Parent.RemoveChild(n)
	}
}

func isTag(n *html.Node, name string) bool {
	return n != nil && n.Type == html.ElementNode && n.Data == name
}

func newElement(tag string, a atom.Atom, text string) *html.Node {
	el := &html.Node{Type: html.ElementNode, DataAtom: a, Data: tag}
	if text != "" {
		el.AppendChild(&html.Node{Type: html.TextNode, Data: text})
	}
	return el
}

// parseFragment parses markup as the children of a <body>, the way innerHTML does.
func parseFragment(markup string) *html.Node {
	body := &html.Node{Type: html.ElementNode, DataAtom: atom.Body, Data: "body"}
	nodes, err := html.ParseFragment(strings.NewReader(markup), body)
	if err != nil {
		return body
	}
	for _, n := range nodes {
		body.AppendChild(n)
	}
	return body
}

// elementChildren lists a node's element children.
func elementChildren(n *html.Node) []*html.Node {
	var out []*html.Node
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if c.Type == html.ElementNode {
			out = append(out, c)
		}
	}
	return out
}

func compileSel(s string) (cascadia.Selector, error) { return cascadia.Compile(s) }
