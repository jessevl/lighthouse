// @file service_test.go
// @description Lighthouse's own settings: its seeded defaults, ModuleEnabled and its secret keys (sealed at rest, masked in reads). The store itself (nesting, update, cache, scopes, validation, unreadable secrets) is tested in Frameer's Go kit, `settings`.
package settings_test

import (
	"strings"
	"testing"

	"lighthouse/internal/settings"
	"lighthouse/internal/testutil"
)

func newService(t *testing.T) *settings.Service {
	t.Helper()
	app := testutil.NewApp(t)
	svc := settings.New(app, "test-secret")
	if err := svc.Seed(); err != nil {
		t.Fatal(err)
	}
	return svc
}

func TestGetSeededSetting(t *testing.T) {
	svc := newService(t)
	if v, ok := svc.Get("scheduler.interval_minutes", settings.SystemScope); !ok || v != float64(60) {
		t.Fatalf("got %v %v", v, ok)
	}
	if svc.Int("scheduler.interval_minutes", 0) != 60 {
		t.Fatal("Int")
	}
	if _, ok := svc.Get("nonexistent.key", settings.SystemScope); ok {
		t.Fatal("found a key that does not exist")
	}
	if !svc.Bool("modules.books.enabled", false) {
		t.Fatal("books default")
	}
}

func TestModuleEnabled(t *testing.T) {
	svc := newService(t)
	if !svc.ModuleEnabled("books") {
		t.Fatal("Books is on by default on a new install")
	}
	if svc.ModuleEnabled("nrc") || svc.ModuleEnabled("archive_today") || svc.ModuleEnabled("nothing") {
		t.Fatal("others are off")
	}
	svc.Update(map[string]any{"modules.books.enabled": false}, settings.SystemScope)
	if svc.ModuleEnabled("books") {
		t.Fatal("still on after turning it off")
	}
	// Only a real true counts.
	svc.Update(map[string]any{"modules.books.enabled": "true"}, settings.SystemScope)
	if svc.ModuleEnabled("books") {
		t.Fatal(`"true" (a string) enabled the module`)
	}
}

func TestSecretIsSealedAtRestMaskedInReadsAndOpenedForTheServer(t *testing.T) {
	app := testutil.NewApp(t)
	svc := settings.New(app, "test-secret")
	svc.Seed()
	if got := svc.All(settings.SystemScope)["modules.nrc.password"]; got != "" {
		t.Fatalf("unset secret reads %v, want empty", got)
	}
	if err := svc.Update(map[string]any{"modules.nrc.password": "hunter2"}, settings.SystemScope); err != nil {
		t.Fatal(err)
	}
	var raw string
	app.DB().NewQuery(`SELECT value FROM settings WHERE key = 'modules.nrc.password'`).Row(&raw)
	if strings.Contains(raw, "hunter2") {
		t.Fatalf("stored in clear: %s", raw)
	}
	if got := svc.All(settings.SystemScope)["modules.nrc.password"]; got != settings.Mask {
		t.Fatalf("read = %v, want the mask", got)
	}
	if svc.String("modules.nrc.password") != "hunter2" {
		t.Fatal("the server cannot read its own secret")
	}
	// Clearing stores an empty string, which is not sealed and reads as unset.
	svc.Update(map[string]any{"modules.nrc.password": ""}, settings.SystemScope)
	if svc.String("modules.nrc.password") != "" || svc.All(settings.SystemScope)["modules.nrc.password"] != "" {
		t.Fatal("clear failed")
	}
}
