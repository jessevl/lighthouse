// @file suite_accounts_test.go
// @description Tests of the suite routes under Yard (Yard's docs/api/suite-accounts.md): info, push auth, roles, people upsert/list/delete, the sign-in token's every refusal, a replayed jti, a disabled person, and the standalone 404s.
package server_test

import (
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jessevl/frameer/go/suitetoken"
	"github.com/jessevl/frameer/go/suitetoken/suitetokentest"

	"lighthouse/internal/accounts"
	"lighthouse/internal/testutil"
)

const (
	suiteSecret = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"
	yardURL     = "https://box.local"
)

func managedServer(t *testing.T) *testutil.Server {
	t.Helper()
	return newServer(t, map[string]string{"LIGHTHOUSE_YARD_URL": yardURL, "LIGHTHOUSE_SUITE_SECRET": suiteSecret})
}

func suiteKeys(t *testing.T) (push string, signin []byte) {
	t.Helper()
	keys, err := suitetoken.Derive(suiteSecret)
	if err != nil {
		t.Fatal(err)
	}
	return keys.Push, keys.Signin
}

func pushDo(s *testutil.Server, push, method, url, body string) *httptest.ResponseRecorder {
	return s.Do(testutil.Request{Method: method, URL: url, Body: body, Headers: map[string]string{"Authorization": "Suite " + push}})
}

// mint signs a token the way Yard does; mutate changes the claims or header first.
func mint(t *testing.T, key []byte, alg string, mutate func(claims map[string]any)) string {
	t.Helper()
	now := time.Now().Unix()
	claims := map[string]any{"iss": yardURL, "aud": "lighthouse", "sub": "sub-sanne", "iat": now, "exp": now + 120,
		"nonce": "n-1", "jti": fmt.Sprintf("jti-%d", time.Now().UnixNano()), "name": "Sanne", "email": "sanne@example.com", "role": "member"}
	if mutate != nil {
		mutate(claims)
	}
	token, err := suitetokentest.SignWithHeader(map[string]string{"alg": alg, "typ": "JWT"}, claims, key)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func signinDo(s *testutil.Server, token, nonce string) *httptest.ResponseRecorder {
	b, _ := json.Marshal(map[string]string{"idToken": token, "nonce": nonce})
	return s.Do(testutil.Request{Method: http.MethodPost, URL: "/api/suite/signin", Body: string(b), RemoteAddr: fmt.Sprintf("192.0.2.%d:1", time.Now().UnixNano()%250+1)})
}

func TestSuiteInfoAndPushAuth(t *testing.T) {
	s := managedServer(t)
	push, _ := suiteKeys(t)
	info := decode(t, s.Get("/api/suite/info", ""))
	if info["managed"] != true || info["yardUrl"] != yardURL || info["clientId"] != "lighthouse" {
		t.Fatalf("info = %v", info)
	}
	for _, auth := range []string{"", "Suite wrong", "Bearer " + push, "Suite"} {
		rec := s.Do(testutil.Request{Method: "GET", URL: "/api/suite/roles", Headers: map[string]string{"Authorization": auth}})
		if rec.Code != 401 {
			t.Errorf("roles with %q: %d, want 401", auth, rec.Code)
		}
	}
	rec := pushDo(s, push, "GET", "/api/suite/roles", "")
	roles := decode(t, rec)["roles"].(map[string]any)
	if rec.Code != 200 || len(roles) != 2 {
		t.Fatalf("roles: %d %s", rec.Code, rec.Body)
	}
	for _, r := range []string{"admin", "member"} {
		if d, _ := roles[r].(string); d == "" || len(d) > 80 {
			t.Errorf("role %s description %q", r, d)
		}
	}
}

func TestSuitePeopleUpsertListDelete(t *testing.T) {
	s := managedServer(t)
	push, _ := suiteKeys(t)
	owner := testutil.CreateUser(t, s.App, "owner@example.com", goodPassword)
	owner.Set("owner", true)
	s.App.Save(owner)

	put := func(sub, body string) *httptest.ResponseRecorder {
		return pushDo(s, push, "PUT", "/api/suite/people/"+sub, body)
	}
	rec := put("sub-1", `{"name":"Sanne","email":"sanne@example.com","role":"admin","enabled":true}`)
	if rec.Code != 200 || decode(t, rec)["role"] != "admin" || decode(t, rec)["sub"] != "sub-1" {
		t.Fatalf("create: %d %s", rec.Code, rec.Body)
	}
	if rec := put("sub-1", `{"name":"Sanne V","email":"sanne@example.com","role":"member","enabled":false}`); rec.Code != 200 || decode(t, rec)["enabled"] != false || decode(t, rec)["role"] != "member" {
		t.Fatalf("update: %d %s", rec.Code, rec.Body)
	}
	if rec := put("sub-2", `{"name":"X","email":"sanne@example.com","role":"member","enabled":true}`); rec.Code != 409 || decode(t, rec)["data"].(map[string]any)["email"] == nil {
		t.Fatalf("e-mail clash: %d %s", rec.Code, rec.Body)
	}
	for _, body := range []string{`{"name":"X","email":"x@example.com","role":"boss"}`, `{"name":"X","email":"not-mail","role":"member"}`, `{"name":"","email":"x@example.com","role":"member"}`} {
		if rec := put("sub-3", body); rec.Code != 400 {
			t.Errorf("%s: %d, want 400", body, rec.Code)
		}
	}
	if _, err := s.App.FindAuthRecordByEmail("users", "x@example.com"); err == nil {
		t.Error("a refused body created an account")
	}
	// Owner: linked once, a second owner is a conflict, the owner cannot be demoted or removed.
	if rec := put("sub-own", `{"name":"Jelle","email":"other@example.com","role":"owner","enabled":true}`); rec.Code != 200 || decode(t, rec)["email"] != "owner@example.com" {
		t.Fatalf("link owner: %d %s", rec.Code, rec.Body)
	}
	if rec := put("sub-own2", `{"name":"Jelle","email":"o2@example.com","role":"owner","enabled":true}`); rec.Code != 409 {
		t.Errorf("second owner: %d", rec.Code)
	}
	if rec := put("sub-own", `{"name":"Jelle","email":"owner@example.com","role":"member","enabled":true}`); rec.Code != 409 {
		t.Errorf("demote owner: %d", rec.Code)
	}
	if rec := pushDo(s, push, "DELETE", "/api/suite/people/sub-own?data=delete", ""); rec.Code != 409 {
		t.Errorf("delete owner: %d", rec.Code)
	}

	list := decode(t, pushDo(s, push, "GET", "/api/suite/people", ""))["people"].([]any)
	if len(list) != 2 {
		t.Fatalf("people = %v", list)
	}
	if rec := pushDo(s, push, "DELETE", "/api/suite/people/sub-1?data=keep", ""); rec.Code != 204 {
		t.Errorf("delete: %d", rec.Code)
	}
	if rec := pushDo(s, push, "DELETE", "/api/suite/people/sub-1", ""); rec.Code != 204 {
		t.Errorf("delete unknown: %d, want 204", rec.Code)
	}
	if _, err := s.App.FindAuthRecordByEmail("users", "sanne@example.com"); err == nil {
		t.Error("the removed person is still there")
	}
}

func TestSuiteSignInVerifiesEveryRule(t *testing.T) {
	s := managedServer(t)
	push, key := suiteKeys(t)
	owner := testutil.CreateUser(t, s.App, "owner@example.com", goodPassword)
	owner.Set("owner", true)
	s.App.Save(owner)

	good := mint(t, key, "HS256", nil)
	rec := signinDo(s, good, "n-1")
	if rec.Code != 200 {
		t.Fatalf("good token: %d %s", rec.Code, rec.Body)
	}
	body := decode(t, rec)
	tok, _ := body["token"].(string)
	if tok == "" || body["record"] == nil {
		t.Fatalf("not PocketBase's sign-in answer: %s", rec.Body)
	}
	if me := decode(t, s.Get("/v1/me", bearer(tok))); me["email"] != "sanne@example.com" || me["role"] != "member" {
		t.Fatalf("/v1/me = %v", me)
	}
	if rec := signinDo(s, good, "n-1"); rec.Code != 401 {
		t.Errorf("replay: %d, want 401", rec.Code)
	}
	cases := map[string]string{
		"alg none":     mint(t, key, "none", nil),
		"HS384":        mint(t, key, "HS384", nil),
		"RS256":        mint(t, key, "RS256", nil),
		"wrong aud":    mint(t, key, "HS256", func(c map[string]any) { c["aud"] = "drift" }),
		"wrong iss":    mint(t, key, "HS256", func(c map[string]any) { c["iss"] = "https://evil.example" }),
		"expired":      mint(t, key, "HS256", func(c map[string]any) { c["exp"] = time.Now().Unix() - 10 }),
		"iat ahead":    mint(t, key, "HS256", func(c map[string]any) { c["iat"] = time.Now().Add(15 * time.Minute).Unix() }),
		"wrong nonce":  mint(t, key, "HS256", func(c map[string]any) { c["nonce"] = "other" }),
		"no jti":       mint(t, key, "HS256", func(c map[string]any) { delete(c, "jti") }),
		"wrong key":    mint(t, []byte("not the key not the key not the key"), "HS256", nil),
		"the push key": mint(t, []byte(push), "HS256", nil),
		// suitetoken's stricter rules (4d): iat required, exp at most 10 minutes ahead, the sub checked in the token.
		"no iat":            mint(t, key, "HS256", func(c map[string]any) { delete(c, "iat") }),
		"exp 30 min out":    mint(t, key, "HS256", func(c map[string]any) { c["exp"] = time.Now().Add(30 * time.Minute).Unix() }),
		"bad sub (was 400)": mint(t, key, "HS256", func(c map[string]any) { c["sub"] = "sub/sanne" }),
	}
	hexKey, _ := hex.DecodeString(push)
	cases["the push key bytes"] = mint(t, hexKey, "HS256", nil)
	for name, token := range cases {
		if rec := signinDo(s, token, "n-1"); rec.Code != 401 {
			t.Errorf("%s: %d %s, want 401", name, rec.Code, rec.Body)
		}
	}
	// A padded token (the 32-byte signature takes one "=") was accepted before 4d.
	padded := mint(t, key, "HS256", nil) + "="
	for name, token := range map[string]string{"not a JWT": "abc", "two parts": "a.b", "bad base64": "!!.!!.!!", "padded": padded} {
		if rec := signinDo(s, token, "n-1"); rec.Code != 400 {
			t.Errorf("%s: %d, want 400", name, rec.Code)
		}
	}
	if rec := s.Do(testutil.Request{Method: "POST", URL: "/api/suite/signin", Body: `{}`}); rec.Code != 400 {
		t.Errorf("empty body: %d", rec.Code)
	}

	// A person turned off in Yard gets 403, and a token never turns them back on.
	if rec := pushDo(s, push, "PUT", "/api/suite/people/sub-sanne", `{"name":"Sanne","email":"sanne@example.com","role":"member","enabled":false}`); rec.Code != 200 {
		t.Fatal(rec.Code)
	}
	if rec := signinDo(s, mint(t, key, "HS256", nil), "n-1"); rec.Code != 403 {
		t.Errorf("disabled: %d %s, want 403", rec.Code, rec.Body)
	}
	if rec := s.Get("/v1/me", bearer(tok)); rec.Code != 401 {
		t.Errorf("the session of a person turned off: %d, want 401", rec.Code)
	}
	// The token's role heals a missed push.
	pushDo(s, push, "PUT", "/api/suite/people/sub-sanne", `{"name":"Sanne","email":"sanne@example.com","role":"member","enabled":true}`)
	rec = signinDo(s, mint(t, key, "HS256", func(c map[string]any) { c["role"] = "admin"; c["name"] = "Sanne V" }), "n-1")
	if rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if me := decode(t, s.Get("/v1/me", bearer(decode(t, rec)["token"].(string)))); me["role"] != "admin" || me["name"] != "Sanne V" {
		t.Errorf("not healed from the token: %v", me)
	}
}

// A disabled person is refused before anything is written, so a sign-in neither
// turns them back on nor refreshes their profile from the token; a read that fails is a 500, never a new person.
func TestSuiteSignInRefusesADisabledPersonBeforeTheUpsert(t *testing.T) {
	s := managedServer(t)
	push, key := suiteKeys(t)
	owner := testutil.CreateUser(t, s.App, "owner@example.com", goodPassword)
	owner.Set("owner", true)
	s.App.Save(owner)
	if rec := pushDo(s, push, "PUT", "/api/suite/people/sub-sanne", `{"name":"Sanne","email":"sanne@example.com","role":"member","enabled":false}`); rec.Code != 200 {
		t.Fatal(rec.Code, rec.Body)
	}
	token := mint(t, key, "HS256", func(c map[string]any) { c["name"] = "Sanne V"; c["email"] = "sanne.v@example.com"; c["role"] = "admin" })
	if rec := signinDo(s, token, "n-1"); rec.Code != 403 {
		t.Fatalf("disabled: %d %s, want 403", rec.Code, rec.Body)
	}
	u, err := s.App.FindFirstRecordByData("users", "sub", "sub-sanne")
	if err != nil {
		t.Fatal(err)
	}
	if !u.GetBool("disabled") || u.GetString("name") != "Sanne" || u.Email() != "sanne@example.com" || accounts.RoleOf(u) != "member" {
		t.Errorf("a refused sign-in changed the account: disabled %v, name %q, e-mail %q, role %q", u.GetBool("disabled"), u.GetString("name"), u.Email(), accounts.RoleOf(u))
	}

	// Reads by sub fail from here on (the column is gone): sign-in and removal answer 500, and nothing is created.
	if _, err := s.App.DB().NewQuery("ALTER TABLE users RENAME COLUMN sub TO subGone").Execute(); err != nil {
		t.Fatal(err)
	}
	before, _ := s.App.CountRecords("users")
	if rec := signinDo(s, mint(t, key, "HS256", func(c map[string]any) { c["sub"] = "sub-new"; c["email"] = "new@example.com" }), "n-1"); rec.Code != 500 {
		t.Errorf("sign-in with a failing read: %d %s, want 500", rec.Code, rec.Body)
	}
	if rec := pushDo(s, push, "DELETE", "/api/suite/people/sub-sanne", ""); rec.Code != 500 {
		t.Errorf("removal with a failing read: %d %s, want 500", rec.Code, rec.Body)
	}
	if rec := pushDo(s, push, "PUT", "/api/suite/people/sub-new", `{"name":"New","email":"new@example.com","role":"member","enabled":true}`); rec.Code != 500 {
		t.Errorf("push with a failing read: %d %s, want 500", rec.Code, rec.Body)
	}
	if after, _ := s.App.CountRecords("users"); after != before {
		t.Errorf("a failing read made accounts: %d, then %d", before, after)
	}
}

func TestSuiteRoutesAreAbsentWhenStandalone(t *testing.T) {
	s := newServer(t, map[string]string{})
	if info := decode(t, s.Get("/api/suite/info", "")); info["managed"] != false || info["yardUrl"] != nil {
		t.Fatalf("info = %v", info)
	}
	for _, c := range [][2]string{{"GET", "/api/suite/roles"}, {"GET", "/api/suite/dbadmin"}, {"PUT", "/api/suite/dbadmin"}, {"DELETE", "/api/suite/dbadmin"}, {"GET", "/api/suite/people"}, {"PUT", "/api/suite/people/x"}, {"DELETE", "/api/suite/people/x"}, {"POST", "/api/suite/signin"}} {
		if rec := s.Do(testutil.Request{Method: c[0], URL: c[1], Body: `{}`, Headers: map[string]string{"Authorization": "Suite abc"}}); rec.Code != 404 {
			t.Errorf("%s %s: %d, want 404", c[0], c[1], rec.Code)
		}
	}
}

func TestOnlyASecretStaysStandalone(t *testing.T) {
	s := newServer(t, map[string]string{"LIGHTHOUSE_SUITE_SECRET": suiteSecret})
	if info := decode(t, s.Get("/api/suite/info", "")); info["managed"] != false {
		t.Fatalf("info = %v", info)
	}
}

func superuserCount(t *testing.T, s *testutil.Server) int {
	t.Helper()
	n, err := s.App.CountRecords("_superusers")
	if err != nil {
		t.Fatal(err)
	}
	return int(n)
}

func TestManagedOwnerMakesNoSuperuser(t *testing.T) {
	s := managedServer(t)
	owner := testutil.CreateUser(t, s.App, "owner@example.com", goodPassword)
	if !owner.GetBool("owner") {
		t.Fatal("the first user is not the owner")
	}
	if n := superuserCount(t, s); n != 0 {
		t.Fatalf("%d superusers after the owner was made, want none", n)
	}
	if code := superuserSignIn(s, homeAddr, nil); code == 200 {
		t.Error("the owner's password opens the database admin under Yard")
	}
}

func TestSuiteDBAdminRoutes(t *testing.T) {
	s := managedServer(t)
	push, _ := suiteKeys(t)
	const email = "dbadmin@lighthouse.yard.local"
	const pw = "a long enough password"
	for _, h := range []string{"", "Suite " + fmt.Sprintf("%064x", 1), "Bearer " + push} {
		for _, m := range []string{"GET", "PUT", "DELETE"} {
			if rec := s.Do(testutil.Request{Method: m, URL: "/api/suite/dbadmin", Body: `{"password":"` + pw + `"}`, Headers: map[string]string{"Authorization": h}}); rec.Code != 401 {
				t.Errorf("%s dbadmin with %q: %d, want 401", m, h, rec.Code)
			}
		}
	}
	if superuserCount(t, s) != 0 {
		t.Fatal("a refused call made a superuser")
	}
	if got := decode(t, pushDo(s, push, "GET", "/api/suite/dbadmin", "")); got["enabled"] != false || got["email"] != email {
		t.Errorf("GET before: %v", got)
	}
	if rec := pushDo(s, push, "PUT", "/api/suite/dbadmin", `{"password":"short"}`); rec.Code != 400 {
		t.Errorf("short password: %d, want 400", rec.Code)
	}
	rec := pushDo(s, push, "PUT", "/api/suite/dbadmin", `{"password":"`+pw+`"}`)
	if rec.Code != 200 || decode(t, rec)["email"] != email {
		t.Fatalf("PUT: %d %s", rec.Code, rec.Body)
	}
	if got := decode(t, pushDo(s, push, "GET", "/api/suite/dbadmin", "")); got["enabled"] != true {
		t.Errorf("GET after: %v", got)
	}
	login := func(addr, password string) int {
		body, _ := json.Marshal(map[string]string{"identity": email, "password": password})
		return s.Do(testutil.Request{Method: http.MethodPost, URL: "/api/collections/_superusers/auth-with-password", Body: string(body), RemoteAddr: addr}).Code
	}
	if c := login(homeAddr, pw); c != 200 {
		t.Errorf("database admin sign-in at home: %d", c)
	}
	if c := login(publicAddr, pw); c != 403 {
		t.Errorf("database admin sign-in from a public address: %d, want 403", c)
	}
	if rec := pushDo(s, push, "PUT", "/api/suite/dbadmin", `{"password":"another long password"}`); rec.Code != 200 {
		t.Fatalf("PUT again: %d", rec.Code)
	}
	if login(homeAddr, pw) == 200 || login(homeAddr, "another long password") != 200 {
		t.Error("the second PUT did not replace the password")
	}
	for i := 0; i < 2; i++ {
		if rec := pushDo(s, push, "DELETE", "/api/suite/dbadmin", ""); rec.Code != 204 {
			t.Errorf("DELETE %d: %d, want 204", i, rec.Code)
		}
	}
	if superuserCount(t, s) != 0 {
		t.Error("DELETE left the superuser")
	}
}
