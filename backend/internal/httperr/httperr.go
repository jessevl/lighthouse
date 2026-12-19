// @file httperr.go
// @description HTTP-status errors that library code returns and the /v1 handlers turn into {error_message} bodies.
// Used by: internal/netguard, internal/feeds and its route handlers.
//
// Library packages cannot import internal/server (it imports them), so they return an *Error and the handler layer
// maps it with As. Anything else a library returns is a plain error and becomes a 500 (or a handler-specific message).
package httperr

import "errors"

// Error carries the HTTP status and the message sent to the client as {"error_message": ...}.
type Error struct {
	Status  int
	Message string
}

func (e *Error) Error() string { return e.Message }

// New returns an Error with the given status.
func New(status int, message string) *Error { return &Error{Status: status, Message: message} }

// BadRequest is 400.
func BadRequest(message string) *Error { return New(400, message) }

// NotFound is 404.
func NotFound(message string) *Error { return New(404, message) }

// Conflict is 409 (a duplicate).
func Conflict(message string) *Error { return New(409, message) }

// As finds an *Error in err's chain.
func As(err error) (*Error, bool) {
	var e *Error
	if errors.As(err, &e) {
		return e, true
	}
	return nil, false
}
