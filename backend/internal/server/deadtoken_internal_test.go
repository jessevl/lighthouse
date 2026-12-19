package server

import "testing"

func TestIsPublicPath(t *testing.T) {
	for p, want := range map[string]bool{
		"/api/claim/abc": true, "/api/claim/abc/accept": true, "/api/claimx": false,
		"/api/collections/users/auth-with-password": true, "/api/collections/users/auth-refresh": false,
		"/api/collections/users/records": false, "/api/collections/users/records/auth-methods": false, "/api/v1/me": false,
	} {
		if got := isPublicPath(p); got != want {
			t.Errorf("isPublicPath(%q) = %v, want %v", p, got, want)
		}
	}
}

func TestSuiteRoutesAndTheirHeaders(t *testing.T) {
	for p, want := range map[string]bool{"/api/suite/info": true, "/api/suite/signin": true, "/api/suite/people": false, "/api/suite/roles": false, "/api/suite/apps": false} {
		if got := isPublicPath(p); got != want {
			t.Errorf("isPublicPath(%q) = %v, want %v", p, got, want)
		}
	}
	for p, want := range map[string]bool{"/api/suite/people": true, "/api/suite/people/abc": true, "/api/suite/roles": true, "/api/suite/dbadmin": true, "/api/suite/config": true, "/api/suite/info": false, "/api/suite/apps": false, "/v1/people": false} {
		if got := isPushPath(p); got != want {
			t.Errorf("isPushPath(%q) = %v, want %v", p, got, want)
		}
	}
}
