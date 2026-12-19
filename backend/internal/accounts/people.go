// @file people.go
// @description The people of one Lighthouse server: roles (owner, admin, member), adding, changing, disabling and removing an account, and the upsert that Yard's push and sign-in make from a person record. One module, so the People routes and the suite routes keep the same rules.
// Used by: internal/server (people routes, sign-in guards), internal/suite.
//
// A role is two stored facts: `owner` (hidden, the first user) and `admin`. The owner is always an admin. A disabled
// account keeps its data and its row; saving it with a new token key ends its sessions. Removing an account deletes
// every row of its own through the collections' cascades and its books folder. The e-mail is the sign-in name and is
// unique; `name` is what the person is called in the app.
package accounts

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"net/mail"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Roles, the words of the suite contract.
const (
	RoleOwner  = "owner"
	RoleAdmin  = "admin"
	RoleMember = "member"
)

// Errors the callers turn into answers. Their messages are safe to show.
var (
	ErrInvalid   = errors.New("invalid person")
	ErrEmailUsed = errors.New("another account already uses this e-mail")
	ErrOwner     = errors.New("the owner cannot be changed or removed")
	ErrNoOwner   = errors.New("this server has no owner yet")
	ErrNotFound  = errors.New("no such person")
	// ErrLookup wraps a read by sub that failed for another reason than "none" (a busy or broken database).
	ErrLookup = errors.New("find by sub")
)

// Person is an account as the People list and the suite routes show it.
type Person struct {
	ID        string
	Sub       string
	Name      string
	Email     string
	Role      string
	Enabled   bool
	LastLogin string
	Created   string
}

// RoleOf names the role an account has.
func RoleOf(u *core.Record) string {
	switch {
	case u.GetBool("owner"):
		return RoleOwner
	case u.GetBool("admin"):
		return RoleAdmin
	}
	return RoleMember
}

// IsAdmin reports whether the account may change the server's settings and people (the owner and admins).
func IsAdmin(u *core.Record) bool { return u.GetBool("owner") || u.GetBool("admin") }

// PersonOf describes an account.
func PersonOf(u *core.Record) Person {
	return Person{
		ID: u.Id, Sub: u.GetString("sub"), Name: u.GetString("name"), Email: u.Email(), Role: RoleOf(u),
		Enabled: !u.GetBool("disabled"), LastLogin: u.GetString("last_login_at"), Created: u.GetString("created"),
	}
}

// List returns every account, the owner first, then by name.
func List(app core.App) ([]Person, error) {
	recs, err := app.FindAllRecords("users")
	if err != nil {
		return nil, fmt.Errorf("list people: %w", err)
	}
	out := make([]Person, 0, len(recs))
	for _, r := range recs {
		out = append(out, PersonOf(r))
	}
	rank := func(p Person) int {
		switch p.Role {
		case RoleOwner:
			return 0
		case RoleAdmin:
			return 1
		}
		return 2
	}
	sortPeople(out, rank)
	return out, nil
}

func sortPeople(p []Person, rank func(Person) int) {
	for i := 1; i < len(p); i++ {
		for j := i; j > 0; j-- {
			a, b := p[j-1], p[j]
			if rank(a) < rank(b) || rank(a) == rank(b) && strings.ToLower(a.Name) <= strings.ToLower(b.Name) {
				break
			}
			p[j-1], p[j] = b, a
		}
	}
}

// NormalizeEmail trims and lowercases an address and checks it (at most 254 characters).
func NormalizeEmail(raw string) (string, error) {
	e := strings.ToLower(strings.TrimSpace(raw))
	if e == "" || len(e) > 254 {
		return "", fmt.Errorf("%w: enter a valid e-mail address", ErrInvalid)
	}
	a, err := mail.ParseAddress(e)
	if err != nil || a.Address != e || !strings.Contains(e[strings.LastIndex(e, "@"):], ".") {
		return "", fmt.Errorf("%w: enter a valid e-mail address", ErrInvalid)
	}
	return e, nil
}

// NormalizeName trims a name and checks it (1 to 80 characters).
func NormalizeName(raw string) (string, error) {
	n := strings.TrimSpace(raw)
	if n == "" || utf8.RuneCountInString(n) > 80 {
		return "", fmt.Errorf("%w: the name must be 1 to 80 characters", ErrInvalid)
	}
	return n, nil
}

// ValidRole reports whether r is a role an account can be given by an admin (the owner is never given).
func ValidRole(r string) bool { return r == RoleAdmin || r == RoleMember }

func emailUsedBy(app core.App, email, exceptID string) bool {
	other, err := app.FindAuthRecordByEmail("users", email)
	return err == nil && other.Id != exceptID
}

// randomPassword is a password nobody is told: the account of a person who signs in with Yard.
func randomPassword() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// NewInput is what Create takes. An empty Password makes an account with a password nobody knows (Yard's people).
type NewInput struct {
	Name, Email, Role, Password, Sub string
}

// Create adds an account with its default folder. Name, e-mail and role are checked here.
func Create(app core.App, in NewInput) (*core.Record, error) {
	name, err := NormalizeName(in.Name)
	if err != nil {
		return nil, err
	}
	email, err := NormalizeEmail(in.Email)
	if err != nil {
		return nil, err
	}
	if !ValidRole(in.Role) {
		return nil, fmt.Errorf("%w: the role is admin or member", ErrInvalid)
	}
	pw := in.Password
	if pw == "" {
		if pw, err = randomPassword(); err != nil {
			return nil, err
		}
	} else if !ValidPassword(pw) {
		return nil, fmt.Errorf("%w: the password must be %d characters to %d bytes", ErrInvalid, MinPasswordChars, MaxPasswordBytes)
	}
	if emailUsedBy(app, email, "") {
		return nil, ErrEmailUsed
	}
	col, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		return nil, fmt.Errorf("find users collection: %w", err)
	}
	var user *core.Record
	err = app.RunInTransaction(func(tx core.App) error {
		user = core.NewRecord(col)
		user.SetEmail(email)
		SetPassword(user, pw)
		user.SetVerified(true)
		user.Set("name", name)
		user.Set("admin", in.Role == RoleAdmin)
		user.Set("sub", in.Sub)
		if err := tx.Save(user); err != nil {
			return fmt.Errorf("create %s: %w", email, err)
		}
		return CreateDefaultFolder(tx, user.Id)
	})
	if err != nil {
		return nil, err
	}
	return user, nil
}

// Update is a change to an account; nil fields stay as they are.
type Update struct {
	Name    *string
	Email   *string
	Role    *string // admin or member; the owner's role is fixed
	Enabled *bool
}

// Apply changes an account. The owner's role and access never change (ErrOwner); an e-mail another account uses is
// ErrEmailUsed. Disabling, a role change and an e-mail change end the account's sessions.
func Apply(app core.App, user *core.Record, up Update) error {
	endSessions := false
	if up.Name != nil {
		n, err := NormalizeName(*up.Name)
		if err != nil {
			return err
		}
		user.Set("name", n)
	}
	if up.Email != nil {
		e, err := NormalizeEmail(*up.Email)
		if err != nil {
			return err
		}
		if e != user.Email() {
			if emailUsedBy(app, e, user.Id) {
				return ErrEmailUsed
			}
			user.SetEmail(e)
			endSessions = true
		}
	}
	owner := user.GetBool("owner")
	if up.Role != nil {
		if !ValidRole(*up.Role) {
			return fmt.Errorf("%w: the role is admin or member", ErrInvalid)
		}
		if owner {
			return ErrOwner
		}
		if want := *up.Role == RoleAdmin; want != user.GetBool("admin") {
			user.Set("admin", want)
			endSessions = true // the next token shows the new role
		}
	}
	if up.Enabled != nil {
		if owner && !*up.Enabled {
			return ErrOwner
		}
		if *up.Enabled == user.GetBool("disabled") {
			user.Set("disabled", !*up.Enabled)
			endSessions = true
		}
	}
	if endSessions {
		user.RefreshTokenKey()
	}
	if err := app.Save(user); err != nil {
		return fmt.Errorf("save %s: %w", user.Email(), err)
	}
	return nil
}

// Remove deletes an account and everything it owns: its rows go through the collections' cascades and its books
// folder is removed. The owner cannot be removed.
func Remove(app core.App, dataDir string, user *core.Record) error {
	if user.GetBool("owner") {
		return ErrOwner
	}
	id := user.Id
	err := app.RunInTransaction(func(tx core.App) error {
		// Feeds first: a feed's category is a required reference that does not cascade, so the folders could not go
		// before the feeds that sit in them. A feed takes its entries, progress, queue rows and highlights with it.
		feeds, err := tx.FindRecordsByFilter("feeds", "user_id = {:u}", "", 0, 0, dbx.Params{"u": id})
		if err != nil {
			return fmt.Errorf("find feeds of %s: %w", id, err)
		}
		for _, f := range feeds {
			if err := tx.Delete(f); err != nil {
				return fmt.Errorf("delete feed %s: %w", f.Id, err)
			}
		}
		// Their own settings (the scope is a string, not a relation, so nothing cascades).
		prefs, err := tx.FindRecordsByFilter("settings", "scope = {:s}", "", 0, 0, dbx.Params{"s": "user:" + id})
		if err != nil {
			return fmt.Errorf("find settings of %s: %w", id, err)
		}
		for _, r := range prefs {
			if err := tx.Delete(r); err != nil {
				return fmt.Errorf("delete setting %s: %w", r.Id, err)
			}
		}
		return tx.Delete(user)
	})
	if err != nil {
		return fmt.Errorf("delete %s: %w", id, err)
	}
	if id != "" && !strings.ContainsAny(id, `/\.`) {
		if err := os.RemoveAll(filepath.Join(dataDir, "books", id)); err != nil {
			app.Logger().Warn("removed account's books folder could not be deleted", "user", id, "error", err)
		}
	}
	return nil
}

// FindBySub finds the account linked to a Yard person id: ErrNotFound when there is none, any other error when the
// read failed (never taken for "none", so a busy database can't make a known person look new).
func FindBySub(app core.App, sub string) (*core.Record, error) {
	if sub == "" {
		return nil, ErrNotFound
	}
	r, err := app.FindFirstRecordByData("users", "sub", sub)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	} else if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrLookup, err)
	}
	return r, nil
}

// ErrOwnerTaken is a second owner with a different sub.
var ErrOwnerTaken = errors.New("this server already has an owner linked to another Yard person")

// UpsertFromYard makes the account of a Yard person the way PUT /api/suite/people/{sub} says: it finds the account
// by sub; with none and role owner it links the existing owner; otherwise it creates an account no password opens.
// A name, e-mail, role and enabled flag from Yard replace the stored ones (the owner keeps owner and stays enabled).
func UpsertFromYard(app core.App, sub, name, email, role string, enabled bool) (*core.Record, error) {
	if role != RoleOwner && !ValidRole(role) {
		return nil, fmt.Errorf("%w: the role is owner, admin or member", ErrInvalid)
	}
	user, err := FindBySub(app, sub)
	if err != nil && !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	if err != nil {
		if role == RoleOwner {
			owner, ferr := FindOwner(app)
			if ferr != nil {
				return nil, ErrNoOwner
			}
			if owner.GetString("sub") != "" {
				return nil, ErrOwnerTaken
			}
			// Linking changes nothing but the link: the owner keeps the e-mail and name it has.
			owner.Set("sub", sub)
			if err := app.Save(owner); err != nil {
				return nil, fmt.Errorf("link owner: %w", err)
			}
			return owner, nil
		} else {
			// Validate before creating, so a bad body creates nothing.
			if _, err := NormalizeName(name); err != nil {
				return nil, err
			}
			if _, err := NormalizeEmail(email); err != nil {
				return nil, err
			}
			created, err := Create(app, NewInput{Name: name, Email: email, Role: role, Sub: sub})
			if err != nil {
				return nil, err
			}
			if !enabled {
				if err := Apply(app, created, Update{Enabled: &enabled}); err != nil {
					return nil, err
				}
			}
			return created, nil
		}
	}
	if user.GetBool("owner") && role != RoleOwner {
		return nil, ErrOwner
	}
	up := Update{Name: &name, Email: &email, Enabled: &enabled}
	if role != RoleOwner {
		up.Role = &role
	}
	if user.GetBool("owner") {
		up.Enabled = nil
	}
	if err := Apply(app, user, up); err != nil {
		return nil, err
	}
	return user, nil
}
