// @file suite.go
// @description The app side of Yard's suite accounts (Yard's docs/api/suite-accounts.md): GET /api/suite/info and POST /api/suite/signin are public; GET /api/suite/roles, GET /api/suite/people, PUT and DELETE /api/suite/people/{sub} and GET, PUT and DELETE /api/suite/dbadmin (the database admin), GET and PUT /api/suite/config (the gate's public names) take `Authorization: Suite <push key>` and are for Yard only (push key; Yard's proxy refuses them on public names). Without LIGHTHOUSE_YARD_URL and LIGHTHOUSE_SUITE_SECRET (standalone) info answers {managed:false} and every other route answers 404.
// The gate (its storage, parsing, host matching and the /api/suite/config handlers) is Frameer's Go kit `suite`; this file binds it behind the push key.
// Used by: internal/server (Setup, and PublicHost for the superuser refusal).
//
// The Authorization header of the push routes is not a PocketBase token, so the server's dead-token middleware stashes
// it under StashKey before PocketBase would reject it. Errors keep PocketBase's {status, message, data} shape.
package suite

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	validation "ganigeorgiev.com/pocketbase/ozzo-validation/v4"
	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
	"github.com/jessevl/frameer/go/ratelimit"
	kitsuite "github.com/jessevl/frameer/go/suite"
	"github.com/jessevl/frameer/go/suitetoken"

	"lighthouse/internal/accounts"
	"lighthouse/internal/config"
)

// StashKey is where the dead-token middleware keeps a push route's Authorization header.
const StashKey = "lighthouse.suiteAuthorization"

// Roles, in Lighthouse's words (80 characters at most each).
var roleWords = map[string]string{
	RoleAdmin:  "Server settings, fetching, storage and the people",
	RoleMember: "Their own feeds, books, podcasts and videos",
}

// The role names of the contract, here for the descriptions.
const (
	RoleAdmin  = accounts.RoleAdmin
	RoleMember = accounts.RoleMember
)

// Service holds the managed-mode state of one server.
type Service struct {
	app      core.App
	cfg      config.Config
	dataDir  string
	failures *ratelimit.AuthFailures
	pushKey  string
	verify   *suitetoken.Verifier
}

// New returns the service. A configuration that is not managed gives a service whose routes answer as standalone.
func New(app core.App, cfg config.Config, failures *ratelimit.AuthFailures) *Service {
	s := &Service{app: app, cfg: cfg, dataDir: cfg.DataDir, failures: failures}
	if cfg.Managed() {
		keys, err := suitetoken.Derive(cfg.SuiteSecret)
		if err != nil {
			return s // config.Load checked the hex; a bad value stays standalone
		}
		v, err := suitetoken.NewVerifier(keys.Signin, cfg.YardURL, ClientID)
		if err != nil {
			return s
		}
		s.pushKey, s.verify = keys.Push, v
	}
	return s
}

// LogMode writes the one line the contract asks for when only one of the two variables is set.
func LogMode(cfg config.Config, log interface{ Warn(string, ...any) }) {
	if !cfg.Managed() && (cfg.YardURL != "" || cfg.SuiteSecret != "") {
		log.Warn("LIGHTHOUSE_YARD_URL and LIGHTHOUSE_SUITE_SECRET must both be set to be managed by Yard; running standalone")
	}
}

func (s *Service) managed() bool { return s.verify != nil }

// Register binds the routes.
func (s *Service) Register(r *router.Router[*core.RequestEvent]) {
	if s.managed() {
		kitsuite.ApplyHomeNets(s.app) // the home IPv6 prefixes Yard pushed, into memory for netaddr.IsPrivate
	}
	r.GET("/api/suite/info", s.info)
	r.POST("/api/suite/signin", s.signin)
	r.GET("/api/suite/roles", s.roles).BindFunc(s.requirePush)
	r.GET("/api/suite/config", kitsuite.HandleConfigGet).BindFunc(s.requirePush)
	r.PUT("/api/suite/config", kitsuite.HandleConfigPut).BindFunc(s.requirePush)
	r.GET("/api/suite/people", s.list).BindFunc(s.requirePush)
	r.PUT("/api/suite/people/{sub}", s.put).BindFunc(s.requirePush)
	r.DELETE("/api/suite/people/{sub}", s.remove).BindFunc(s.requirePush)
	r.GET("/api/suite/dbadmin", s.dbadminGet).BindFunc(s.requirePush)
	r.PUT("/api/suite/dbadmin", s.dbadminPut).BindFunc(s.requirePush)
	r.DELETE("/api/suite/dbadmin", s.dbadminDelete).BindFunc(s.requirePush)
}

func (s *Service) info(e *core.RequestEvent) error {
	if !s.managed() {
		return e.JSON(http.StatusOK, map[string]any{"managed": false})
	}
	out := map[string]any{"managed": true, "yardUrl": s.cfg.YardURL, "clientId": ClientID, "public": false}
	if g := kitsuite.LoadGate(s.app); g.SigninURL != "" && g.IsPublicHost(e.Request) {
		out["yardUrl"], out["public"] = g.SigninURL, true
	}
	return e.JSON(http.StatusOK, out)
}

// PublicHost reports whether a managed Lighthouse got this request on one of its public names. Safe on nil.
func (s *Service) PublicHost(r *http.Request) bool {
	return s != nil && s.managed() && kitsuite.LoadGate(s.app).IsPublicHost(r)
}

// requirePush answers 404 when standalone and 401 unless the push key came as `Authorization: Suite <key>`.
func (s *Service) requirePush(e *core.RequestEvent) error {
	if !s.managed() {
		return e.NotFoundError("", nil)
	}
	header, _ := e.Get(StashKey).(string)
	given, ok := strings.CutPrefix(header, "Suite ")
	a, b := sha256.Sum256([]byte(given)), sha256.Sum256([]byte(s.pushKey))
	if !ok || subtle.ConstantTimeCompare(a[:], b[:]) != 1 {
		e.Response.Header().Set("WWW-Authenticate", "Suite")
		return e.UnauthorizedError("Missing or invalid suite key.", nil)
	}
	return e.Next()
}

func (s *Service) roles(e *core.RequestEvent) error {
	return e.JSON(http.StatusOK, map[string]any{"roles": roleWords})
}

type personJSON struct {
	Sub     *string `json:"sub"`
	Name    string  `json:"name"`
	Email   string  `json:"email"`
	Role    string  `json:"role"`
	Enabled bool    `json:"enabled"`
}

func toJSON(p accounts.Person) personJSON {
	out := personJSON{Name: p.Name, Email: p.Email, Role: p.Role, Enabled: p.Enabled}
	if p.Sub != "" {
		out.Sub = &p.Sub
	}
	return out
}

func (s *Service) list(e *core.RequestEvent) error {
	people, err := accounts.List(s.app)
	if err != nil {
		return e.InternalServerError("", err)
	}
	out := make([]personJSON, 0, len(people))
	for _, p := range people {
		out = append(out, toJSON(p))
	}
	return e.JSON(http.StatusOK, map[string]any{"people": out})
}

func fieldError(field, msg string) error {
	return router.NewBadRequestError("Invalid request.", validation.Errors{field: validation.NewError("validation_invalid", msg)})
}

// fromAccountError maps the accounts package's refusals to the contract's statuses.
func fromAccountError(err error) error {
	switch {
	case errors.Is(err, accounts.ErrEmailUsed):
		return router.NewApiError(http.StatusConflict, "Another account already uses this e-mail.",
			validation.Errors{"email": validation.NewError("validation_not_unique", "Another account already uses this e-mail.")})
	case errors.Is(err, accounts.ErrOwner), errors.Is(err, accounts.ErrOwnerTaken), errors.Is(err, accounts.ErrNoOwner):
		return router.NewApiError(http.StatusConflict, err.Error(), nil)
	case errors.Is(err, accounts.ErrLookup):
		return router.NewInternalServerError("", err)
	case errors.Is(err, accounts.ErrInvalid):
		return router.NewBadRequestError(strings.TrimPrefix(err.Error(), accounts.ErrInvalid.Error()+": "), nil)
	}
	return err
}

func (s *Service) put(e *core.RequestEvent) error {
	sub := e.Request.PathValue("sub")
	if !suitetoken.SubPattern.MatchString(sub) {
		return fieldError("sub", "1 to 64 characters of letters, digits, _ and -.")
	}
	var body struct {
		Name    string `json:"name"`
		Email   string `json:"email"`
		Locale  string `json:"locale"`
		Role    string `json:"role"`
		Enabled *bool  `json:"enabled"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, 8<<10)).Decode(&body); err != nil {
		return router.NewBadRequestError("Invalid JSON body.", nil)
	}
	if body.Role != accounts.RoleOwner && !accounts.ValidRole(body.Role) {
		return fieldError("role", "owner, admin or member.")
	}
	enabled := body.Enabled == nil || *body.Enabled
	user, err := accounts.UpsertFromYard(s.app, sub, body.Name, body.Email, body.Role, enabled)
	if err != nil {
		return fromAccountError(err)
	}
	return e.JSON(http.StatusOK, toJSON(accounts.PersonOf(user)))
}

func (s *Service) remove(e *core.RequestEvent) error {
	// Everything a person has in Lighthouse is their own, so both values of ?data go the same way: the account and its
	// data are removed. data=keep has nothing shared to keep.
	user, err := accounts.FindBySub(s.app, e.Request.PathValue("sub"))
	if errors.Is(err, accounts.ErrNotFound) {
		return e.NoContent(http.StatusNoContent)
	} else if err != nil {
		return e.InternalServerError("", err)
	}
	if err := accounts.Remove(s.app, s.dataDir, user); err != nil {
		return fromAccountError(err)
	}
	return e.NoContent(http.StatusNoContent)
}

// The database admin: the PocketBase superuser, a separate account that exists only while Yard has it on.
func (s *Service) dbadminGet(e *core.RequestEvent) error {
	return e.JSON(http.StatusOK, map[string]any{"enabled": accounts.DBAdminEnabled(s.app), "email": accounts.DBAdminEmail})
}

func (s *Service) dbadminPut(e *core.RequestEvent) error {
	var in struct {
		Password string `json:"password"`
	}
	e.Request.Body = http.MaxBytesReader(e.Response, e.Request.Body, 4<<10)
	if err := json.NewDecoder(e.Request.Body).Decode(&in); err != nil {
		return router.NewBadRequestError("Send {password} as JSON.", nil)
	}
	email, err := accounts.SetDBAdmin(s.app, in.Password)
	if errors.Is(err, accounts.ErrDBAdminPassword) {
		return router.NewBadRequestError(err.Error(), nil)
	} else if err != nil {
		return e.InternalServerError("", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"email": email})
}

func (s *Service) dbadminDelete(e *core.RequestEvent) error {
	if err := accounts.RemoveDBAdmin(s.app); err != nil {
		return e.InternalServerError("", err)
	}
	return e.NoContent(http.StatusNoContent)
}

// signin verifies the token, upserts the person and answers PocketBase's own sign-in response.
func (s *Service) signin(e *core.RequestEvent) error {
	if !s.managed() {
		return e.NotFoundError("", nil)
	}
	client := e.RealIP()
	if wait := s.failures.Wait(client); wait > 0 {
		return ratelimit.TooMany(e, wait, "Too many requests. Please try again later.")
	}
	var body struct {
		IDToken string `json:"idToken"`
		Nonce   string `json:"nonce"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, 8<<10)).Decode(&body); err != nil || body.IDToken == "" {
		return router.NewBadRequestError("Send the idToken and the nonce.", nil)
	}
	// suitetoken checks the sub against the contract's pattern too, so a bad one is a 401 like any other refusal.
	claims, err := s.verify.Verify(body.IDToken, body.Nonce)
	if err != nil {
		s.failures.Record(client)
		// The reason ("expired", "wrong iss") never holds a claim's value; the caller gets one generic answer.
		e.App.Logger().Debug("suite sign-in refused", "reason", err.Error())
		if errors.Is(err, suitetoken.ErrMalformed) {
			return router.NewBadRequestError("The sign-in token is malformed.", nil)
		}
		return router.NewUnauthorizedError("The sign-in token is not valid. Try again.", nil)
	}
	// A disabled account is refused before anything is written, so a refused sign-in changes nothing; a read error
	// that isn't "no such person" is a 500, never taken for a new person.
	stored, err := accounts.FindBySub(s.app, claims.Sub)
	switch {
	case err == nil && stored.GetBool("disabled"):
		return router.NewForbiddenError("You don't have access to Lighthouse. Ask your Yard admin.", nil)
	case err != nil && !errors.Is(err, accounts.ErrNotFound):
		return e.InternalServerError("", err)
	}
	// The same upsert as a push, with the stored on/off state: a token never sets it.
	enabled := true // a new person
	if stored != nil {
		enabled = !stored.GetBool("disabled") // always true here
	}
	user, err := accounts.UpsertFromYard(s.app, claims.Sub, claims.Name, claims.Email, claims.Role, enabled)
	if err != nil {
		return fromAccountError(err)
	}
	if user.GetBool("disabled") { // a second guard: the upsert read the account again
		return router.NewForbiddenError("You don't have access to Lighthouse. Ask your Yard admin.", nil)
	}
	// PocketBase reads the request body again for its own rules; the token has been used, so it is given an empty one.
	e.Request.Body = io.NopCloser(strings.NewReader("{}"))
	e.Request.ContentLength = 2
	return apis.RecordAuthResponse(e, user, "yard", nil)
}
