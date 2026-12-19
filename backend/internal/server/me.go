// @file me.go
// @description GET /v1/me and PUT /v1/me/password.
// Used by: server.Setup.
//
// The preference fields of /v1/me are Miniflux's and fixed: the app keeps its own settings on the
// device. `username` is the account's e-mail. The password change also answers a fresh `token`, because changing the
// password ends the account's sessions (PocketBase rotates the token key) and the app would otherwise be signed out.
package server

import (
	"encoding/json"
	"net/http"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"

	"lighthouse/internal/accounts"
)

func registerMe(g *router.RouterGroup[*core.RequestEvent], artKey func(userID string) string, yardURL string, managed bool) {
	g.GET("/me", getMe(artKey, yardURL))
	g.PUT("/me/password", putPassword(managed))
}

func getMe(artKey func(string) string, yardURL string) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		u := e.Auth
		return e.JSON(http.StatusOK, map[string]any{
			"id":                       u.Id,
			"username":                 u.Email(),
			"name":                     u.GetString("name"),
			"email":                    u.Email(),
			"role":                     accounts.RoleOf(u),
			"is_admin":                 accounts.IsAdmin(u),
			"theme":                    "system_serif",
			"language":                 "en_US",
			"timezone":                 "Europe/Amsterdam",
			"entry_sorting_direction":  "desc",
			"entry_sorting_order":      "published_at",
			"stylesheet":               "",
			"google_id":                "",
			"openid_connect_id":        "",
			"entries_per_page":         100,
			"keyboard_shortcuts":       true,
			"show_reading_time":        true,
			"categories_sorting_order": "title",
			"mark_read_on_view":        false,
			"media_playback_rate":      1,
			"art_key":                  artKey(u.Id),
			"yard_url":                 yardURL, // "" unless Yard manages the accounts
		})
	}
}

// touchLastLogin records a sign-in at most every five minutes.
func touchLastLogin(app core.App, user *core.Record) {
	now := time.Now().UTC()
	if prev, err := time.Parse("2006-01-02 15:04:05", user.GetString("last_login_at")); err == nil && now.Sub(prev) < 5*time.Minute {
		return
	}
	_, _ = app.DB().NewQuery(`UPDATE users SET last_login_at = {:t} WHERE id = {:id}`).
		Bind(map[string]any{"t": now.Format("2006-01-02 15:04:05"), "id": user.Id}).Execute()
}

// putPassword changes the signed-in person's password. Under Yard (managed) nobody has a password to change.
func putPassword(managed bool) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		if managed {
			return e.ForbiddenError(accounts.MsgSignInWithYard, nil)
		}
		return changePassword(e)
	}
}

func changePassword(e *core.RequestEvent) error {
	var body struct {
		Current string `json:"current_password"`
		New     string `json:"new_password"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(e.Response, e.Request.Body, 8<<10)).Decode(&body); err != nil {
		return Error(e, http.StatusBadRequest, "Invalid JSON body")
	}
	if body.Current == "" || body.New == "" {
		return Error(e, http.StatusBadRequest, "current_password and new_password are required")
	}
	if !accounts.ValidPassword(body.New) {
		return Error(e, http.StatusBadRequest, "New password must be 8 characters to 72 bytes")
	}
	user, err := e.App.FindRecordById("users", e.Auth.Id)
	if err != nil {
		return Error(e, http.StatusUnauthorized, "User no longer exists")
	}
	if !user.ValidatePassword(body.Current) {
		return Error(e, http.StatusUnauthorized, "Current password is incorrect")
	}
	accounts.SetPassword(user, body.New)
	if err := e.App.Save(user); err != nil {
		return e.InternalServerError("", err)
	}
	token, err := user.NewAuthToken()
	if err != nil {
		return e.InternalServerError("", err)
	}
	e.App.Logger().Info("Password changed", "user", user.Email())
	return e.JSON(http.StatusOK, map[string]any{"ok": true, "token": token})
}
