// @file secrets_test.go
// @description Tests that the settings secrets still open what Lighthouse sealed before it used the Frameer kit's secretbox and settings store: the key label must never change.
package settings

import (
	"testing"

	"ganigeorgiev.com/pocketbase/dbx"

	"lighthouse/internal/testutil"
)

func TestSecretsOpenWhatLighthouseSealedBefore(t *testing.T) {
	// Sealed by Lighthouse's own internal/secretbox before it moved to the Frameer kit: the label must stay "lighthouse settings secret v1".
	const sealed = "5gtvL0FimWuatyElnCZ2e7lObQdqjwNhgKPk5M/sbNx4HOmM/bpPaQ=="
	if got, err := secrets.Open(sealed, "lighthouse-test-secret-key"); err != nil || got != "nrc-password" {
		t.Fatalf("got %q, %v", got, err)
	}
}

func TestServiceOpensASecretStoredBeforeTheKit(t *testing.T) {
	// The same value as stored in the settings collection by Lighthouse's own store before it used the kit's.
	app := testutil.NewApp(t)
	svc := New(app, "lighthouse-test-secret-key")
	if err := svc.Seed(); err != nil {
		t.Fatal(err)
	}
	const sealed = "5gtvL0FimWuatyElnCZ2e7lObQdqjwNhgKPk5M/sbNx4HOmM/bpPaQ=="
	if _, err := app.DB().NewQuery(`UPDATE settings SET value = {:v} WHERE scope = 'system' AND key = 'modules.nrc.password'`).
		Bind(dbx.Params{"v": `"` + sealed + `"`}).Execute(); err != nil {
		t.Fatal(err)
	}
	// Written behind the service's back: drop its cache as the dashboard's hooks would.
	svc = New(app, "lighthouse-test-secret-key")
	if got := svc.String("modules.nrc.password"); got != "nrc-password" {
		t.Fatalf("got %q", got)
	}
	if got := svc.All(SystemScope)["modules.nrc.password"]; got != Mask {
		t.Fatalf("read = %v, want the mask", got)
	}
}
