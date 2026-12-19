// @file guards.go
// @description The sign-in rules every account route obeys: a disabled account never gets a token (password, refresh or Yard), and under Yard nobody signs in with a password, the owner included.
// Used by: internal/server (Setup binds them).
package accounts

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// MsgDisabled and MsgSignInWithYard are the answers of the two refusals.
const (
	MsgDisabled       = "This account is turned off. Ask the person who runs this server."
	MsgSignInWithYard = "Sign in with Yard."
)

// RegisterGuards binds the sign-in rules. managed is the suite mode: no password sign-in for anyone.
func RegisterGuards(app core.App, managed bool) {
	app.OnRecordAuthWithPasswordRequest("users").BindFunc(func(e *core.RecordAuthWithPasswordRequestEvent) error {
		if managed {
			return e.ForbiddenError(MsgSignInWithYard, nil)
		}
		// Only a right password learns that the account is turned off.
		if e.Record != nil && e.Record.GetBool("disabled") && e.Record.ValidatePassword(e.Password) {
			return e.ForbiddenError(MsgDisabled, nil)
		}
		return e.Next()
	})
	// Every other way to a token (a refresh, Yard) passes here.
	app.OnRecordAuthRequest("users").BindFunc(func(e *core.RecordAuthRequestEvent) error {
		if e.Record != nil && e.Record.GetBool("disabled") {
			return e.ForbiddenError(MsgDisabled, nil)
		}
		return e.Next()
	})
}
