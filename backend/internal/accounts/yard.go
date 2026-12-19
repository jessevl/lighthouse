// @file yard.go
// @description Lighthouse's accounts contract from Frameer's Go kit `accounts`: the owner hook and the owner's superuser mirror (standalone), and under Yard the database admin, fixed at dbadmin@lighthouse.yard.local, and the managed start that leaves it the only superuser.
// Used by: internal/server (RegisterHooks, ManagedStart, EnsureOwnerSuperuser), internal/suite (the dbadmin push routes), env.go (the start-time owner, LIGHTHOUSE_RESET_ADMIN_PASSWORD under Yard), people.go (FindOwner).
package accounts

import (
	"log/slog"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	kitaccounts "github.com/jessevl/frameer/go/accounts"
)

// DBAdminEmail is the superuser's fixed e-mail address under Yard. It never changes.
const DBAdminEmail = "dbadmin@lighthouse.yard.local"

// ErrDBAdminPassword is a password that is too short or too long for PocketBase.
var ErrDBAdminPassword = kitaccounts.ErrDBAdminPassword

// RegisterHooks binds the owner hooks: the first account is the owner and, standalone, every save of the owner
// mirrors it into the superuser. Managed by Yard nothing mirrors. (The kit's hook skips a person with users.yardSub
// set; Lighthouse keeps Yard's id in users.sub and has no yardSub, so the first account is always the owner.)
func RegisterHooks(app core.App, managed bool) { kitaccounts.RegisterHooks(app, managed) }

// FindOwner returns the owner, or an error when the server has none yet.
func FindOwner(app core.App) (*core.Record, error) { return kitaccounts.FindOwner(app) }

// EnsureOwnerSuperuser creates the owner's superuser at start when none has the owner's e-mail; it never changes one.
func EnsureOwnerSuperuser(app core.App, log *slog.Logger) error {
	return kitaccounts.EnsureOwnerSuperuser(app, log)
}

// DBAdminEnabled reports whether the database admin exists.
func DBAdminEnabled(app core.App) bool { return kitaccounts.DBAdminEnabled(app, DBAdminEmail) }

// SetDBAdmin creates the database admin, or sets its password (which ends its sessions), and returns its e-mail.
func SetDBAdmin(app core.App, password string) (string, error) {
	return kitaccounts.SetDBAdmin(app, DBAdminEmail, password)
}

// RemoveDBAdmin deletes the database admin. It is not an error when there is none.
func RemoveDBAdmin(app core.App) error { return kitaccounts.RemoveDBAdmin(app, DBAdminEmail) }

// ManagedStart runs at every managed start, before the server answers: only the database admin stays a superuser,
// and the users collection signs in with neither OTP nor OAuth2.
func ManagedStart(app core.App, log *slog.Logger) error {
	return kitaccounts.ManagedStart(app, DBAdminEmail, log)
}
