// @file jsonv.go
// @description A JSON reader that keeps the order of an object's keys, plus small accessors for untyped documents. YouTube's answers are walked depth first and the first match wins, as it did in JavaScript where object keys keep their insertion order; Go's maps do not, so the documents are decoded into an ordered object.
// Used by: the YouTube comments parser.
package media

import (
	"bytes"
	"encoding/json"
	"errors"
	"math"
	"strconv"
)

// object is a JSON object with its keys in document order.
type object struct {
	keys []string
	m    map[string]any
}

func (o *object) get(k string) any {
	if o == nil {
		return nil
	}
	return o.m[k]
}

const maxDepth = 200

// parseOrdered decodes one JSON document; objects become *object, arrays []any, numbers float64.
func parseOrdered(data []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(data))
	v, err := decodeValue(dec, 0)
	if err != nil {
		return nil, err
	}
	if _, err := dec.Token(); err == nil {
		return nil, errors.New("trailing data")
	}
	return v, nil
}

func decodeValue(dec *json.Decoder, depth int) (any, error) {
	if depth > maxDepth {
		return nil, errors.New("too deep")
	}
	tok, err := dec.Token()
	if err != nil {
		return nil, err
	}
	d, ok := tok.(json.Delim)
	if !ok {
		return tok, nil
	}
	if d == '{' {
		o := &object{m: map[string]any{}}
		for dec.More() {
			kt, err := dec.Token()
			if err != nil {
				return nil, err
			}
			k, _ := kt.(string)
			v, err := decodeValue(dec, depth+1)
			if err != nil {
				return nil, err
			}
			if _, dup := o.m[k]; !dup {
				o.keys = append(o.keys, k)
			}
			o.m[k] = v
		}
		_, err := dec.Token()
		return o, err
	}
	arr := []any{}
	for dec.More() {
		v, err := decodeValue(dec, depth+1)
		if err != nil {
			return nil, err
		}
		arr = append(arr, v)
	}
	_, err = dec.Token()
	return arr, err
}

// obj returns v as an object, nil when it is not one.
func obj(v any) *object { o, _ := v.(*object); return o }

// list returns v as an array, nil when it is not one.
func list(v any) []any { a, _ := v.([]any); return a }

// at follows object keys from v; nil as soon as the path leaves the document.
func at(v any, keys ...string) any {
	for _, k := range keys {
		o := obj(v)
		if o == nil {
			return nil
		}
		v = o.m[k]
	}
	return v
}

// first returns the first value that is not nil (JavaScript's ??).
func first(vals ...any) any {
	for _, v := range vals {
		if v != nil {
			return v
		}
	}
	return nil
}

func isString(v any) (string, bool) { s, ok := v.(string); return s, ok }

// text is JavaScript's String(v ?? ”): strings as they are, numbers and booleans written out, anything else empty.
func text(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case float64:
		if t == math.Trunc(t) && math.Abs(t) < 1e15 {
			return strconv.FormatInt(int64(t), 10)
		}
		return strconv.FormatFloat(t, 'g', -1, 64)
	case bool:
		return strconv.FormatBool(t)
	}
	return ""
}

// truthy is JavaScript's truthiness for the values a document holds.
func truthy(v any) bool {
	switch t := v.(type) {
	case nil:
		return false
	case bool:
		return t
	case float64:
		return t != 0
	case string:
		return t != ""
	}
	return true
}

// walk visits every object of the tree depth first, in document order; visit returning true stops the walk.
func walk(node any, visit func(*object) bool, depth int) bool {
	if depth > 60 {
		return false
	}
	switch n := node.(type) {
	case *object:
		if visit(n) {
			return true
		}
		for _, k := range n.keys {
			if walk(n.m[k], visit, depth+1) {
				return true
			}
		}
	case []any:
		for _, v := range n {
			if walk(v, visit, depth+1) {
				return true
			}
		}
	}
	return false
}
