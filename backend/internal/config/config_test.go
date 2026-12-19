// @file config_test.go
// @description Tests the environment mapping: required SECRET_KEY, the development default, PORT and HOST, the data directories, the proxy switches, and the retired ADMIN_* variables having no effect.
package config

import (
	"strings"
	"testing"
)

func load(t *testing.T, env map[string]string) Config {
	t.Helper()
	c, err := Load(func(k string) string { return env[k] })
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestSecretKeyIsRequiredOutsideDevelopment(t *testing.T) {
	if _, err := Load(func(string) string { return "" }); err == nil {
		t.Error("no SECRET_KEY must stop the start")
	}
	for _, env := range []map[string]string{{"LIGHTHOUSE_DEV": "true"}, {"NODE_ENV": "development"}} {
		if c := load(t, env); c.SecretKey != DevSecretKey || !c.Dev {
			t.Errorf("%v: %+v", env, c)
		}
	}
	if c := load(t, map[string]string{"LIGHTHOUSE_DEV": "true", "SECRET_KEY": "mine"}); c.SecretKey != "mine" {
		t.Error("a given key must win in development")
	}
	if _, err := Load(func(k string) string { return map[string]string{"NODE_ENV": "production"}[k] }); err == nil {
		t.Error("production without SECRET_KEY must stop")
	}
}

func TestAddressAndDirectories(t *testing.T) {
	c := load(t, map[string]string{"SECRET_KEY": "k"})
	if c.Addr() != "0.0.0.0:3011" || c.DataDir != "./data" || c.PocketBaseDir() != "data/pb_data" {
		t.Errorf("defaults: %s %s %s", c.Addr(), c.DataDir, c.PocketBaseDir())
	}
	c = load(t, map[string]string{"SECRET_KEY": "k", "PORT": "8080", "HOST": "127.0.0.1", "DATA_DIR": "/d"})
	if c.Addr() != "127.0.0.1:8080" || c.PocketBaseDir() != "/d/pb_data" {
		t.Errorf("set: %s %s", c.Addr(), c.PocketBaseDir())
	}
	if _, err := Load(func(k string) string { return map[string]string{"SECRET_KEY": "k", "PORT": "x"}[k] }); err == nil {
		t.Error("a bad PORT must stop the start")
	}
}

func TestSwitchesAndRetiredVariables(t *testing.T) {
	c := load(t, map[string]string{"SECRET_KEY": "k", "ALLOW_PRIVATE_NETWORK_FEEDS": "true", "LIGHTHOUSE_ALLOW_ADMIN_UI": "1",
		"LIGHTHOUSE_PUBLIC_URL": "https://l.example/", "ADMIN_USERNAME": "admin", "ADMIN_PASSWORD": "changeme"})
	if !c.AllowPrivateNetworkFeeds || !c.AllowAdminUI || c.PublicURL != "https://l.example" {
		t.Errorf("%+v", c)
	}
	if c.AdminEmail != "" || c.AdminPassword != "" {
		t.Error("ADMIN_USERNAME and ADMIN_PASSWORD are not read and must not create an account")
	}
	if c := load(t, map[string]string{"SECRET_KEY": "k", "LIGHTHOUSE_TRUSTED_PROXY_HEADERS": "X-Real-IP, X-Forwarded-For"}); len(c.ProxyHeaders()) != 2 {
		t.Errorf("%v", c.ProxyHeaders())
	}
}

func TestYardMisconfigurationRefusesToStart(t *testing.T) {
	good := strings.Repeat("ab", 32)
	for name, env := range map[string]map[string]string{
		"url without secret": {"LIGHTHOUSE_DEV": "true", "LIGHTHOUSE_YARD_URL": "https://box.local"},
		"short secret":       {"LIGHTHOUSE_DEV": "true", "LIGHTHOUSE_YARD_URL": "https://box.local", "LIGHTHOUSE_SUITE_SECRET": "abcd"},
		"non-hex secret":     {"LIGHTHOUSE_DEV": "true", "LIGHTHOUSE_YARD_URL": "https://box.local", "LIGHTHOUSE_SUITE_SECRET": strings.Repeat("zz", 32)},
		"secret alone, bad":  {"LIGHTHOUSE_DEV": "true", "LIGHTHOUSE_SUITE_SECRET": "abcd"},
	} {
		if _, err := Load(func(k string) string { return env[k] }); err == nil {
			t.Errorf("%s: Load accepted it, the app would fall back to password sign-in", name)
		}
	}
	if c := load(t, map[string]string{"LIGHTHOUSE_DEV": "true", "LIGHTHOUSE_YARD_URL": "https://box.local", "LIGHTHOUSE_SUITE_SECRET": good}); !c.Managed() {
		t.Error("a valid pair must be managed")
	}
}
