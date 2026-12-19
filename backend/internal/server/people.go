// @file people.go
// @description The /v1/people routes (Settings, People): an admin lists the people of this server, adds one with an initial password, changes a name, e-mail or role, turns an account off or on, and removes one with its data. The owner is fixed. Under Yard (managed mode) the list stays and every change answers 403: people are managed in Yard.
// Used by: server.Setup.
package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"

	"lighthouse/internal/accounts"
)

type peopleRoutes struct {
	managed bool
	yardURL string
	dataDir string
}

func (p *peopleRoutes) register(g *router.RouterGroup[*core.RequestEvent]) {
	g.GET("/people", p.list).BindFunc(requireAdmin)
	g.POST("/people", p.add).BindFunc(requireAdmin, p.notManaged)
	g.PUT("/people/{id}", p.change).BindFunc(requireAdmin, p.notManaged)
	g.DELETE("/people/{id}", p.remove).BindFunc(requireAdmin, p.notManaged)
}

// requireAdmin admits the owner and the admins.
func requireAdmin(e *core.RequestEvent) error {
	if !accounts.IsAdmin(e.Auth) {
		return Error(e, http.StatusForbidden, "Admin access required")
	}
	return e.Next()
}

func (p *peopleRoutes) notManaged(e *core.RequestEvent) error {
	if p.managed {
		return Error(e, http.StatusForbidden, "People are managed in Yard.")
	}
	return e.Next()
}

func personBody(a accounts.Person) map[string]any {
	return map[string]any{
		"id": a.ID, "name": a.Name, "email": a.Email, "role": a.Role, "enabled": a.Enabled,
		"linked": a.Sub != "", "last_login_at": a.LastLogin, "created_at": a.Created,
	}
}

func (p *peopleRoutes) list(e *core.RequestEvent) error {
	people, err := accounts.List(e.App)
	if err != nil {
		return err
	}
	out := make([]map[string]any, 0, len(people))
	for _, a := range people {
		out = append(out, personBody(a))
	}
	return e.JSON(http.StatusOK, map[string]any{"people": out, "managed": p.managed, "yard_url": p.yardURL})
}

// accountError answers a refusal of the accounts package.
func accountError(e *core.RequestEvent, err error) error {
	switch {
	case errors.Is(err, accounts.ErrEmailUsed):
		return Error(e, http.StatusConflict, "Another account already uses this e-mail.")
	case errors.Is(err, accounts.ErrOwner):
		return Error(e, http.StatusForbidden, "The owner can't be changed or removed.")
	case errors.Is(err, accounts.ErrInvalid):
		return Error(e, http.StatusBadRequest, strings.TrimPrefix(err.Error(), accounts.ErrInvalid.Error()+": "))
	}
	return err
}

func (p *peopleRoutes) add(e *core.RequestEvent) error {
	var body struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Role     string `json:"role"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, 8<<10)).Decode(&body); err != nil {
		return Error(e, http.StatusBadRequest, "Invalid JSON body")
	}
	if body.Password == "" {
		return Error(e, http.StatusBadRequest, "Give the person an initial password")
	}
	user, err := accounts.Create(e.App, accounts.NewInput{Name: body.Name, Email: body.Email, Role: body.Role, Password: body.Password})
	if err != nil {
		return accountError(e, err)
	}
	e.App.Logger().Info("Person added", "by", e.Auth.Email(), "person", user.Email(), "role", accounts.RoleOf(user))
	return e.JSON(http.StatusCreated, personBody(accounts.PersonOf(user)))
}

// target finds the account the path names. Another admin may be changed by an admin; the owner only by the owner.
func (p *peopleRoutes) target(e *core.RequestEvent) (*core.Record, error) {
	user, err := e.App.FindRecordById("users", e.Request.PathValue("id"))
	if err != nil {
		return nil, Error(e, http.StatusNotFound, "No such person")
	}
	if user.GetBool("owner") && !e.Auth.GetBool("owner") {
		return nil, Error(e, http.StatusForbidden, "The owner can't be changed or removed.")
	}
	return user, nil
}

func (p *peopleRoutes) change(e *core.RequestEvent) error {
	user, err := p.target(e)
	if err != nil {
		return err
	}
	var body struct {
		Name    *string `json:"name"`
		Email   *string `json:"email"`
		Role    *string `json:"role"`
		Enabled *bool   `json:"enabled"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, 8<<10)).Decode(&body); err != nil {
		return Error(e, http.StatusBadRequest, "Invalid JSON body")
	}
	if user.Id == e.Auth.Id && (body.Role != nil && *body.Role != accounts.RoleOf(user) || body.Enabled != nil && !*body.Enabled) {
		return Error(e, http.StatusBadRequest, "You can't change your own role or turn yourself off")
	}
	if err := accounts.Apply(e.App, user, accounts.Update{Name: body.Name, Email: body.Email, Role: body.Role, Enabled: body.Enabled}); err != nil {
		return accountError(e, err)
	}
	return e.JSON(http.StatusOK, personBody(accounts.PersonOf(user)))
}

func (p *peopleRoutes) remove(e *core.RequestEvent) error {
	user, err := p.target(e)
	if err != nil {
		return err
	}
	if user.Id == e.Auth.Id {
		return Error(e, http.StatusBadRequest, "You can't remove yourself")
	}
	if err := accounts.Remove(e.App, p.dataDir, user); err != nil {
		return accountError(e, err)
	}
	e.App.Logger().Info("Person removed", "by", e.Auth.Email(), "person", user.Email())
	return e.NoContent(http.StatusNoContent)
}
