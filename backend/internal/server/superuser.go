// @file superuser.go
// @description Keeps the PocketBase superuser (the owner's mirror, the database admin) off public addresses: from outside the home network and the tailnet a superuser cannot sign in, ask for a one-time code, or use a token (checked in securityMiddleware), and the dashboard under /_/ is closed too.
// Used by: internal/server (Setup). The same rule is in every app of the suite. Behind your own proxy set LIGHTHOUSE_TRUSTED_PROXY_HEADERS, or every client looks like the proxy (a private address).
package server

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/jessevl/frameer/go/netaddr"

	"lighthouse/internal/suite"
)

const superuserPublicMessage = "The database admin is only available from your home network."

func errSuperuserPublic(e *core.RequestEvent) error {
	return e.ForbiddenError(superuserPublicMessage, nil)
}

// guardSuperuserAuth refuses every superuser sign-in (password, one-time code, refresh, OAuth2) and one-time-code
// request that comes from a public address. The client address is RealIP, which honours the trusted proxy headers.
func guardSuperuserAuth(app core.App, suiteSvc *suite.Service) {
	app.OnRecordAuthRequest(core.CollectionNameSuperusers).BindFunc(func(e *core.RecordAuthRequestEvent) error {
		if suiteSvc.PublicHost(e.Request) {
			return e.NotFoundError("", nil)
		}
		if !netaddr.IsPrivate(e.RealIP()) {
			return errSuperuserPublic(e.RequestEvent)
		}
		return e.Next()
	})
	app.OnRecordRequestOTPRequest(core.CollectionNameSuperusers).BindFunc(func(e *core.RecordCreateOTPRequestEvent) error {
		if suiteSvc.PublicHost(e.Request) {
			return e.NotFoundError("", nil)
		}
		if !netaddr.IsPrivate(e.RealIP()) {
			return errSuperuserPublic(e.RequestEvent)
		}
		return e.Next()
	})
}
