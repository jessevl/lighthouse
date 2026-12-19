// @file suite_test.go
// @description Tests GET /api/suite/apps: the variable's parsing, the empty list, and the sign-in rule.
package server_test

import (
	"reflect"
	"testing"

	"lighthouse/internal/testutil"
)

func suiteIDs(t *testing.T, env map[string]string) []string {
	t.Helper()
	s := newServer(t, env)
	user := testutil.CreateUser(t, s.App, "reader@example.com", goodPassword)
	rec := s.Get("/api/suite/apps", bearer(testutil.Token(t, user)))
	if rec.Code != 200 {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
	}
	ids := []string{}
	for _, a := range decode(t, rec)["apps"].([]any) {
		ids = append(ids, a.(map[string]any)["id"].(string)+"="+a.(map[string]any)["url"].(string))
	}
	return ids
}

func TestSuiteAppsParsing(t *testing.T) {
	got := suiteIDs(t, map[string]string{"LIGHTHOUSE_SUITE_APPS": "Drift=https://drift.home, Bad, =https://x.test, Ftp=ftp://x.test, Harbour=http://harbour.home:8080,Nope="})
	want := []string{"drift=https://drift.home", "harbour=http://harbour.home:8080"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestSuiteAppsUnsetIsEmpty(t *testing.T) {
	if got := suiteIDs(t, map[string]string{}); len(got) != 0 {
		t.Errorf("got %v, want none", got)
	}
}

func TestSuiteAppsNeedsSignIn(t *testing.T) {
	s := newServer(t, map[string]string{"LIGHTHOUSE_SUITE_APPS": "Drift=https://drift.home"})
	if rec := s.Get("/api/suite/apps", ""); rec.Code != 401 {
		t.Errorf("signed out: %d, want 401", rec.Code)
	}
}
