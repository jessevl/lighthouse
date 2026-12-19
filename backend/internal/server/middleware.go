// @file middleware.go
// @description Global middleware: the admin UI gate, 404 for PocketBase's e-mail password reset, the failed sign-in budget on auth-with-password, no-store headers on the claim link, and security headers.
// Used by: server.Setup. The admin UI path, the reset rule and the security headers are Frameer's go/middleware (kitmw);
// the superuser check stays here because Lighthouse checks the admin UI switch first and answers with its own text.
//
// Content-Security-Policy: scripts only from this origin and the two YouTube hosts that serve the IFrame API
// (WebAssembly may compile, for the speech model; nothing inline, no eval, no objects, no <base>, forms only to ourselves, framed only by ourselves). Pictures,
// media, frames and connections stay open to https: because the frontend talks to Hacker News, Reddit, Invidious and
// YouTube itself and feeds embed pictures from anywhere. Styles allow inline because components set style attributes.
// The dashboard under /_/ is PocketBase's own page and gets none.
package server

import (
	"errors"
	"net/http"
	"path"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	kitmw "github.com/jessevl/frameer/go/middleware"
	"github.com/jessevl/frameer/go/netaddr"
	"github.com/jessevl/frameer/go/ratelimit"

	"lighthouse/internal/config"
	"lighthouse/internal/suite"
)

const contentSecurityPolicy = "default-src 'self'; " +
	"script-src 'self' https://www.youtube.com https://s.ytimg.com; " +
	"style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' https: data: blob:; " +
	"media-src 'self' https: data: blob:; " +
	"font-src 'self' data: https:; " +
	"connect-src 'self' https: data: blob:; " +
	"frame-src 'self' https: blob:; " +
	"worker-src 'self' blob:; " +
	"manifest-src 'self'; " +
	"object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"

const permissionsPolicy = "camera=(), microphone=(self), geolocation=(), interest-cohort=()"

// isPasswordSignIn matches POST /api/collections/{collection}/auth-with-password for every auth collection.
func isPasswordSignIn(method, p string) bool {
	return method == http.MethodPost && strings.HasPrefix(p, "/api/collections/") && path.Base(p) == "auth-with-password"
}

func isClaimPath(p string) bool {
	return strings.HasPrefix(p, "/claim/") || strings.HasPrefix(p, "/api/claim/")
}

// securityMiddleware applies, in order: the admin UI gate, the reset 404, the sign-in budget and the headers.
func securityMiddleware(app core.App, cfg config.Config, failures *ratelimit.AuthFailures, suiteSvc *suite.Service) func(*core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		p := e.Request.URL.Path
		adminUI := kitmw.IsAdminUIPath(p)
		// On a public name (Yard's gate) the dashboard and superuser tokens do not exist, for every client address.
		if (adminUI || e.HasSuperuserAuth()) && suiteSvc.PublicHost(e.Request) {
			return e.NotFoundError("", nil)
		}
		if adminUI && !cfg.AllowAdminUI && !app.IsDev() {
			return e.ForbiddenError("The admin UI is disabled. Set LIGHTHOUSE_ALLOW_ADMIN_UI=true to enable it.", nil)
		}
		// The database admin (PocketBase superuser) is for the home network and the tailnet only: its dashboard, and any
		// request that carries superuser auth, so a token minted at home is no use from outside.
		if (adminUI || e.HasSuperuserAuth()) && !netaddr.IsPrivate(e.RealIP()) {
			return errSuperuserPublic(e)
		}
		// PocketBase's reset by e-mail on every auth collection: a self-hosted install has no mail server, so passwords
		// are reset by Yard or by LIGHTHOUSE_RESET_ADMIN_PASSWORD only.
		if kitmw.IsPasswordResetPath(e.Request.Method, p) {
			return e.NotFoundError("", nil)
		}

		h := e.Response.Header()
		kitmw.SecurityHeaders(h, permissionsPolicy)
		if !adminUI {
			h.Set("Content-Security-Policy", contentSecurityPolicy)
		}
		if isClaimPath(p) {
			// The link is a credential in the address bar: never cached, never sent on as a referrer, never indexed.
			h.Set("Referrer-Policy", "no-referrer")
			h.Set("X-Robots-Tag", "noindex")
			h.Set("Cache-Control", "no-store")
		}

		if !isPasswordSignIn(e.Request.Method, p) {
			return e.Next()
		}
		// Past its failed sign-ins a client is refused before the password is even checked; only wrong ones count.
		client := e.RealIP()
		if wait := failures.Wait(client); wait > 0 {
			return tooMany(e, wait)
		}
		err := e.Next()
		var apiErr *router.ApiError
		if errors.As(err, &apiErr) && (apiErr.Status == http.StatusBadRequest || apiErr.Status == http.StatusUnauthorized) {
			failures.Record(client)
		}
		return err
	}
}
