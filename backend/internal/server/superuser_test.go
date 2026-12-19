package server_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"lighthouse/internal/testutil"
)

const publicAddr = "203.0.113.9:4000"

func superuserServer(t *testing.T, env map[string]string) *testutil.Server {
	t.Helper()
	s := newServer(t, env)
	testutil.CreateUser(t, s.App, "jelle@example.com", goodPassword)
	// The owner is the first user; the mirror exists once the owner does.
	if _, err := s.App.FindAuthRecordByEmail("_superusers", "jelle@example.com"); err != nil {
		t.Fatalf("no owner superuser: %v", err)
	}
	return s
}

func superuserSignIn(s *testutil.Server, addr string, headers map[string]string) int {
	body, _ := json.Marshal(map[string]string{"identity": "jelle@example.com", "password": goodPassword})
	return s.Do(testutil.Request{Method: http.MethodPost, URL: "/api/collections/_superusers/auth-with-password", Body: string(body), RemoteAddr: addr, Headers: headers}).Code
}

func TestSuperuserSignInOnlyFromHome(t *testing.T) {
	s := superuserServer(t, map[string]string{})
	if code := superuserSignIn(s, publicAddr, nil); code != 403 {
		t.Errorf("public sign-in: %d, want 403", code)
	}
	for _, addr := range []string{homeAddr, "127.0.0.1:1", "[::1]:1", "100.101.102.103:1", "10.0.0.7:1", "[fd00::5]:1"} {
		if code := superuserSignIn(s, addr, nil); code != 200 {
			t.Errorf("sign-in from %s: %d, want 200", addr, code)
		}
	}
	// By collection id too.
	rec := s.Do(testutil.Request{Method: "POST", URL: "/api/collections/pbc_3142635823/auth-with-password", Body: `{"identity":"jelle@example.com","password":"` + goodPassword + `"}`, RemoteAddr: publicAddr})
	if rec.Code != 403 {
		t.Errorf("by id: %d, want 403", rec.Code)
	}
	rec = s.Do(testutil.Request{Method: "POST", URL: "/api/collections/_superusers/request-otp", Body: `{"email":"jelle@example.com"}`, RemoteAddr: publicAddr})
	if rec.Code == 200 || rec.Code == 204 {
		t.Errorf("public OTP request: %d", rec.Code)
	}
}

func TestSuperuserTokenIsRefusedFromPublicAddresses(t *testing.T) {
	s := superuserServer(t, map[string]string{})
	token := bearer(superuserToken(t, s))
	rec := s.Do(testutil.Request{Method: "GET", URL: "/api/collections/users/records", Token: token, RemoteAddr: publicAddr})
	if rec.Code != 403 || !contains(rec.Body.String(), "only available from your home network") {
		t.Errorf("public superuser token: %d %s", rec.Code, rec.Body)
	}
	if rec := s.Do(testutil.Request{Method: "GET", URL: "/api/collections/users/records", Token: token, RemoteAddr: homeAddr}); rec.Code != 200 {
		t.Errorf("home superuser token: %d", rec.Code)
	}
}

func TestNormalUsersAreUnaffectedFromPublicAddresses(t *testing.T) {
	s := superuserServer(t, map[string]string{})
	if code := signIn(s, "users", "jelle@example.com", goodPassword, publicAddr).Code; code != 200 {
		t.Errorf("user sign-in from public: %d", code)
	}
	user, _ := s.App.FindAuthRecordByEmail("users", "jelle@example.com")
	if rec := s.Do(testutil.Request{Method: "GET", URL: "/v1/me", Token: bearer(testutil.Token(t, user)), RemoteAddr: publicAddr}); rec.Code != 200 {
		t.Errorf("user token from public: %d", rec.Code)
	}
}

func TestAdminUIIsRefusedFromPublicAddresses(t *testing.T) {
	s := newServer(t, map[string]string{"LIGHTHOUSE_ALLOW_ADMIN_UI": "true"})
	rec := s.Do(testutil.Request{Method: "GET", URL: "/_/", RemoteAddr: publicAddr})
	if rec.Code != 403 || !contains(rec.Body.String(), "home network") {
		t.Errorf("public dashboard: %d %s", rec.Code, rec.Body)
	}
}

func TestSuperuserRuleFollowsTheTrustedProxyHeader(t *testing.T) {
	s := superuserServer(t, map[string]string{"LIGHTHOUSE_TRUSTED_PROXY_HEADERS": "X-Forwarded-For"})
	// The proxy itself is on the home network; the header says who really asked.
	if code := superuserSignIn(s, "172.18.0.2:1", map[string]string{"X-Forwarded-For": "198.51.100.7"}); code != 403 {
		t.Errorf("public client behind the proxy: %d, want 403", code)
	}
	if code := superuserSignIn(s, "172.18.0.2:1", map[string]string{"X-Forwarded-For": "192.168.1.9"}); code != 200 {
		t.Errorf("home client behind the proxy: %d, want 200", code)
	}
	// Without the setting the header is not trusted: a forged one cannot make a public client look local.
	plain := superuserServer(t, map[string]string{})
	if code := superuserSignIn(plain, publicAddr, map[string]string{"X-Forwarded-For": "192.168.1.9"}); code != 403 {
		t.Errorf("forged header: %d, want 403", code)
	}
}
