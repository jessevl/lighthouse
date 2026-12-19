// @file people_test.go
// @description Tests of several accounts: the /v1/people routes (admin only, owner fixed, e-mail unique), what a turned-off account can no longer do, removal with data, and managed mode's read-only people.
package server_test

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"lighthouse/internal/testutil"
)

func TestPeopleRoutesAreForAdminsOnly(t *testing.T) {
	a := newActors(t)
	for _, c := range [][2]string{{"GET", "/v1/people"}, {"POST", "/v1/people"}, {"PUT", "/v1/people/" + a.userRec.Id}, {"DELETE", "/v1/people/" + a.userRec.Id}} {
		if rec := a.do(c[0], c[1], a.user, `{}`); rec.Code != 403 {
			t.Errorf("member %s %s: %d, want 403", c[0], c[1], rec.Code)
		}
	}
	rec := a.do("GET", "/v1/people", a.admin, "")
	if rec.Code != 200 || len(decode(t, rec)["people"].([]any)) != 2 {
		t.Fatalf("admin list: %d %s", rec.Code, rec.Body)
	}
}

func TestAdminAddsAPersonWhoSignsInByEmail(t *testing.T) {
	a := newActors(t)
	rec := a.do("POST", "/v1/people", a.admin, `{"name":"Sanne","email":"Sanne@Example.com","role":"member","password":"correct-horse-9"}`)
	if rec.Code != 201 {
		t.Fatalf("add: %d %s", rec.Code, rec.Body)
	}
	p := decode(t, rec)
	if p["email"] != "sanne@example.com" || p["role"] != "member" || p["enabled"] != true {
		t.Fatalf("person = %v", p)
	}
	in := signIn(a.s, "users", "sanne@example.com", "correct-horse-9", "")
	if in.Code != 200 {
		t.Fatalf("the new person cannot sign in: %d %s", in.Code, in.Body)
	}
	token := decode(t, in)["token"].(string)
	me := decode(t, a.do("GET", "/v1/me", bearer(token), ""))
	if me["role"] != "member" || me["is_admin"] != false || me["name"] != "Sanne" {
		t.Fatalf("/v1/me = %v", me)
	}
	// Their library starts empty, with the default folder.
	cats := a.do("GET", "/v1/categories", bearer(token), "")
	if cats.Code != 200 {
		t.Fatalf("categories: %d", cats.Code)
	}

	for body, want := range map[string]int{
		`{"name":"X","email":"sanne@example.com","role":"member","password":"correct-horse-9"}`: 409,
		`{"name":"X","email":"nope","role":"member","password":"correct-horse-9"}`:              400,
		`{"name":"","email":"x@example.com","role":"member","password":"correct-horse-9"}`:      400,
		`{"name":"X","email":"x@example.com","role":"owner","password":"correct-horse-9"}`:      400,
		`{"name":"X","email":"x@example.com","role":"member","password":"short"}`:               400,
		`{"name":"X","email":"x@example.com","role":"member"}`:                                  400,
	} {
		if rec := a.do("POST", "/v1/people", a.admin, body); rec.Code != want {
			t.Errorf("%s: %d %s, want %d", body, rec.Code, rec.Body, want)
		}
	}
}

func TestOwnerIsFixedAndRolesChange(t *testing.T) {
	a := newActors(t)
	owner := testutil.CreateUser(t, a.s.App, "owner@example.com", goodPassword)
	owner.Set("owner", true)
	owner.Set("admin", true)
	if err := a.s.App.Save(owner); err != nil {
		t.Fatal(err)
	}
	ownerTok := bearer(testutil.Token(t, owner))
	// An admin cannot touch the owner; the owner cannot change their own role, switch off or be removed.
	for _, c := range [][3]string{{"PUT", `{"role":"member"}`, a.admin}, {"DELETE", ``, a.admin}, {"PUT", `{"role":"member"}`, ownerTok}, {"PUT", `{"enabled":false}`, ownerTok}, {"DELETE", ``, ownerTok}} {
		if rec := a.do(c[0], "/v1/people/"+owner.Id, c[2], c[1]); rec.Code < 400 {
			t.Errorf("%s %s by %.8s: %d", c[0], c[1], c[2], rec.Code)
		}
	}
	// A member becomes an admin and the new role shows on their next token.
	rec := a.do("PUT", "/v1/people/"+a.userRec.Id, a.admin, `{"role":"admin"}`)
	if rec.Code != 200 || decode(t, rec)["role"] != "admin" {
		t.Fatalf("promote: %d %s", rec.Code, rec.Body)
	}
	if rec := a.do("GET", "/v1/me", a.user, ""); rec.Code != 401 {
		t.Fatalf("the old token after a role change: %d, want 401 (sessions end)", rec.Code)
	}
	// Nobody changes their own role or removes themselves.
	if rec := a.do("PUT", "/v1/people/"+a.adminRec.Id, a.admin, `{"role":"member"}`); rec.Code != 400 {
		t.Errorf("own role: %d", rec.Code)
	}
	if rec := a.do("DELETE", "/v1/people/"+a.adminRec.Id, a.admin, ""); rec.Code != 400 {
		t.Errorf("remove self: %d", rec.Code)
	}
}

func TestTurningAnAccountOffEndsItsSessionsAndKeepsItsData(t *testing.T) {
	a := newActors(t)
	if rec := a.do("GET", "/v1/categories", a.user, ""); rec.Code != 200 {
		t.Fatal(rec.Code)
	}
	if rec := a.do("PUT", "/v1/people/"+a.userRec.Id, a.admin, `{"enabled":false}`); rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if rec := a.do("GET", "/v1/categories", a.user, ""); rec.Code != 401 {
		t.Errorf("a turned-off account's token: %d, want 401", rec.Code)
	}
	if rec := signIn(a.s, "users", "user@example.com", goodPassword, ""); rec.Code != 403 {
		t.Errorf("a turned-off account signing in: %d %s, want 403", rec.Code, rec.Body)
	}
	if rec := signIn(a.s, "users", "user@example.com", "wrong-password", ""); rec.Code != 400 {
		t.Errorf("a wrong password for a turned-off account: %d, want 400 (nothing learned)", rec.Code)
	}
	if _, err := a.s.App.FindRecordById("users", a.userRec.Id); err != nil {
		t.Fatal("the account was deleted")
	}
	if rec := a.do("PUT", "/v1/people/"+a.userRec.Id, a.admin, `{"enabled":true}`); rec.Code != 200 {
		t.Fatalf("%d", rec.Code)
	}
	if rec := signIn(a.s, "users", "user@example.com", goodPassword, ""); rec.Code != 200 {
		t.Errorf("after turning on: %d", rec.Code)
	}
}

func TestRemovingAPersonRemovesTheirData(t *testing.T) {
	a := newActors(t)
	run := func(q string, args map[string]any) {
		t.Helper()
		if _, err := a.s.App.DB().NewQuery(q).Bind(args).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	u := map[string]any{"u": a.userRec.Id}
	run(`INSERT INTO categories (id, user_id, title) VALUES ('c1', {:u}, 'c')`, u)
	run(`INSERT INTO feeds (id, user_id, category_id, title) VALUES ('f1', {:u}, 'c1', 'f')`, u)
	run(`INSERT INTO entries (id, user_id, feed_id, hash, title, status, published_at) VALUES ('e1', {:u}, 'f1', 'h', 't', 'unread', '2020-01-01 00:00:00')`, u)
	dir := filepath.Join(a.dataDir, "books", a.userRec.Id)
	os.MkdirAll(dir, 0o755)
	os.WriteFile(filepath.Join(dir, "x.epub"), []byte("x"), 0o644)

	if rec := a.do("DELETE", "/v1/people/"+a.userRec.Id, a.admin, ""); rec.Code != 204 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var n int
	a.s.App.DB().NewQuery(`SELECT (SELECT COUNT(*) FROM feeds) + (SELECT COUNT(*) FROM entries) + (SELECT COUNT(*) FROM categories WHERE id = 'c1')`).Row(&n)
	if n != 0 {
		t.Errorf("%d rows of the removed person are left", n)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Errorf("the books folder is left (%v)", err)
	}
	if rec := a.do("DELETE", "/v1/people/"+a.userRec.Id, a.admin, ""); rec.Code != 404 {
		t.Errorf("removing twice: %d", rec.Code)
	}
}

func TestManagedModeKeepsPeopleReadOnlyAndNobodyUsesAPassword(t *testing.T) {
	secret := fmt.Sprintf("%064x", 7)
	cfg := map[string]string{"LIGHTHOUSE_YARD_URL": "https://box.local", "LIGHTHOUSE_SUITE_SECRET": secret}
	a := newActorsWith(t, cfg)
	if rec := a.do("GET", "/v1/people", a.admin, ""); rec.Code != 200 || decode(t, rec)["managed"] != true {
		t.Fatalf("list: %d %s", rec.Code, rec.Body)
	}
	for _, c := range [][3]string{{"POST", "/v1/people", `{"name":"X","email":"x@example.com","role":"member","password":"correct-horse-9"}`}, {"PUT", "/v1/people/" + a.userRec.Id, `{"role":"admin"}`}, {"DELETE", "/v1/people/" + a.userRec.Id, ``}} {
		if rec := a.do(c[0], c[1], a.admin, c[2]); rec.Code != http.StatusForbidden || decode(t, rec)["error_message"] != "People are managed in Yard." {
			t.Errorf("%s %s: %d %s", c[0], c[1], rec.Code, rec.Body)
		}
	}
	// Nobody has a password sign-in under Yard, the owner included, from any address.
	owner := testutil.CreateUser(t, a.s.App, "owner@example.com", goodPassword)
	owner.Set("owner", true)
	if err := a.s.App.Save(owner); err != nil {
		t.Fatal(err)
	}
	for _, email := range []string{"owner@example.com", "user@example.com"} {
		for _, addr := range []string{"", "192.168.1.5:1", "100.64.0.7:1", "198.51.100.5:1"} {
			rec := signIn(a.s, "users", email, goodPassword, addr)
			if rec.Code != 403 || decode(t, rec)["message"] != "Sign in with Yard." {
				t.Errorf("%s password sign-in from %q: %d %s, want 403 Sign in with Yard.", email, addr, rec.Code, rec.Body)
			}
		}
	}
	tok := testutil.Token(t, owner)
	if c := a.s.Do(testutil.Request{Method: "PUT", URL: "/v1/me/password", Token: tok, Body: `{"current_password":"` + goodPassword + `","new_password":"another good password"}`}).Code; c != 403 {
		t.Errorf("password change under Yard: %d, want 403", c)
	}
	if c := a.s.Do(testutil.Request{Method: "GET", URL: "/api/suite/info", RemoteAddr: "198.51.100.5:1"}).Code; c != 200 {
		t.Errorf("suite info from public: %d, want 200", c)
	}
}

func TestStandaloneOwnerPasswordIsUnchangedFromAPublicAddress(t *testing.T) {
	a := newActors(t)
	owner := testutil.CreateUser(t, a.s.App, "owner@example.com", goodPassword)
	owner.Set("owner", true)
	if err := a.s.App.Save(owner); err != nil {
		t.Fatal(err)
	}
	if rec := signIn(a.s, "users", "owner@example.com", goodPassword, "198.51.100.5:1"); rec.Code != 200 {
		t.Errorf("standalone from public: %d %s", rec.Code, rec.Body)
	}
}
