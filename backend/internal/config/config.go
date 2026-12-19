// @file config.go
// @description Runtime configuration for Lighthouse, read from environment variables. Load returns a value that callers pass down (no package singleton), so tests never share state.
// Used by: cmd/lighthouse, internal/server, internal/accounts, internal/setup.
//
// The first account comes from the setup claim or from
// LIGHTHOUSE_ADMIN_EMAIL and LIGHTHOUSE_ADMIN_PASSWORD (docs/api/setup.md, Yard's accounts contract).
package config

import (
	"errors"
	"fmt"
	"net"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// DevSecretKey is the SECRET_KEY used in development only; Load refuses to start without a real one otherwise.
const DevSecretKey = "dev-secret-do-not-use-in-production"

// Development account created on an empty database when neither the claim nor LIGHTHOUSE_ADMIN_* applies.
const (
	DevAdminEmail    = "admin@lighthouse.local"
	DevAdminPassword = "changeme"
)

var setupTokenPattern = regexp.MustCompile(`^[0-9a-fA-F]{64}$`)

// Config holds every setting read from the environment.
type Config struct {
	// Dev (LIGHTHOUSE_DEV=true or NODE_ENV=development) turns on automigrate, the admin UI, the development
	// SECRET_KEY and the development owner.
	Dev bool
	// SecretKey (SECRET_KEY) seals secrets at rest (the NRC password, later slices). Never logged.
	SecretKey string
	// DataDir (DATA_DIR) holds pb_data (PocketBase), books and cache, .
	DataDir string
	// Host and Port (HOST, PORT) map to PocketBase's serve address.
	Host string
	Port string
	// PublicURL (LIGHTHOUSE_PUBLIC_URL, no trailing slash) is the address people use.
	PublicURL string
	// AllowAdminUI (LIGHTHOUSE_ALLOW_ADMIN_UI) exposes PocketBase's dashboard (/_/) outside development.
	AllowAdminUI bool
	// AllowPrivateNetworkFeeds (ALLOW_PRIVATE_NETWORK_FEEDS) lets feeds live on private addresses. Stored for the
	// feed slices; nothing reads it yet.
	AllowPrivateNetworkFeeds bool
	// SetupToken (LIGHTHOUSE_SETUP_TOKEN, 64 hex characters) is Yard's one-time token. Never logged. Empty: no claim.
	SetupToken string
	// TrustedProxyHeaders (LIGHTHOUSE_TRUSTED_PROXY_HEADERS) lists the headers PocketBase reads the client address from.
	// TRUST_PROXY (true or a number of proxies) is a shorter switch that means X-Forwarded-For here.
	TrustedProxyHeaders string
	// AdminEmail and AdminPassword create the owner on an empty database when no setup token is set.
	AdminEmail    string
	AdminPassword string
	// ResetAdminPassword (not trimmed, 8 characters to 72 bytes) sets the password of ResetAdminEmail's account, or of
	// the owner, at start. Removed again by the person afterwards.
	ResetAdminPassword string
	ResetAdminEmail    string
	// SuiteApps (LIGHTHOUSE_SUITE_APPS) lists the other suite apps for the rail's app switcher: "Name=https://address"
	// pairs, comma-separated. Yard writes it for the apps it installs. Parsed by internal/server (suite.go).
	SuiteApps string
	// YardURL (LIGHTHOUSE_YARD_URL, no trailing slash) and SuiteSecret (LIGHTHOUSE_SUITE_SECRET, 64 hex characters) put
	// the app under Yard's accounts (Yard's docs/api/suite.md): both set is managed, anything else standalone. The secret is
	// never logged.
	YardURL     string
	SuiteSecret string
	// CompassURL (LIGHTHOUSE_COMPASS_URL) and CompassToken (LIGHTHOUSE_COMPASS_TOKEN) point at Compass, the suite's AI
	// companion (Yard fills them). Set, they win over Settings, Compass, whose fields then show filled and locked.
	CompassURL   string
	CompassToken string
	// FrontendDir (FRONTEND_DIR) is where the built app is served from.
	FrontendDir string
}

// Load reads the configuration through getenv (os.Getenv in production). It returns an error, never echoing a
// secret, for a configuration that must stop the start.
func Load(getenv func(string) string) (Config, error) {
	get := func(k string) string { return strings.TrimSpace(getenv(k)) }
	dev := envBool(get("LIGHTHOUSE_DEV")) || get("NODE_ENV") == "development"
	cfg := Config{
		Dev:                      dev,
		SecretKey:                get("SECRET_KEY"),
		DataDir:                  or(get("DATA_DIR"), "./data"),
		Host:                     or(get("HOST"), "0.0.0.0"),
		Port:                     or(get("PORT"), "3011"),
		PublicURL:                strings.TrimRight(get("LIGHTHOUSE_PUBLIC_URL"), "/"),
		AllowAdminUI:             envBool(get("LIGHTHOUSE_ALLOW_ADMIN_UI")),
		AllowPrivateNetworkFeeds: envBool(get("ALLOW_PRIVATE_NETWORK_FEEDS")),
		SetupToken:               get("LIGHTHOUSE_SETUP_TOKEN"),
		TrustedProxyHeaders:      get("LIGHTHOUSE_TRUSTED_PROXY_HEADERS"),
		AdminEmail:               strings.ToLower(get("LIGHTHOUSE_ADMIN_EMAIL")),
		AdminPassword:            getenv("LIGHTHOUSE_ADMIN_PASSWORD"),
		ResetAdminPassword:       getenv("LIGHTHOUSE_RESET_ADMIN_PASSWORD"),
		ResetAdminEmail:          strings.ToLower(get("LIGHTHOUSE_RESET_ADMIN_EMAIL")),
		SuiteApps:                get("LIGHTHOUSE_SUITE_APPS"),
		YardURL:                  strings.TrimRight(get("LIGHTHOUSE_YARD_URL"), "/"),
		SuiteSecret:              strings.ToLower(get("LIGHTHOUSE_SUITE_SECRET")),
		FrontendDir:              or(get("FRONTEND_DIR"), "./public"),
		CompassURL:               strings.TrimRight(get("LIGHTHOUSE_COMPASS_URL"), "/"),
		CompassToken:             get("LIGHTHOUSE_COMPASS_TOKEN"),
	}
	if trust := get("TRUST_PROXY"); cfg.TrustedProxyHeaders == "" && trustProxyOn(trust) {
		cfg.TrustedProxyHeaders = "X-Forwarded-For"
	}

	if cfg.SecretKey == "" {
		if !dev {
			return cfg, errors.New("SECRET_KEY must be set. Generate one with: openssl rand -hex 32")
		}
		cfg.SecretKey = DevSecretKey
	}
	if cfg.SetupToken != "" && !setupTokenPattern.MatchString(cfg.SetupToken) {
		return cfg, errors.New("LIGHTHOUSE_SETUP_TOKEN must be 64 hex characters (32 random bytes)")
	}
	if cfg.SuiteSecret != "" && !setupTokenPattern.MatchString(cfg.SuiteSecret) {
		return cfg, errors.New("LIGHTHOUSE_SUITE_SECRET must be 64 hex characters (32 random bytes)")
	}
	if cfg.YardURL != "" && cfg.SuiteSecret == "" {
		return cfg, errors.New("LIGHTHOUSE_YARD_URL is set but LIGHTHOUSE_SUITE_SECRET is not: set both to be managed by Yard, or neither")
	}
	if _, err := strconv.Atoi(cfg.Port); err != nil {
		return cfg, fmt.Errorf("PORT %q is not a number", cfg.Port)
	}
	return cfg, nil
}

// Managed reports whether Yard manages the accounts: LIGHTHOUSE_YARD_URL and LIGHTHOUSE_SUITE_SECRET are both set.
func (c Config) Managed() bool { return c.YardURL != "" && c.SuiteSecret != "" }

// Addr is the address PocketBase serves on.
func (c Config) Addr() string { return net.JoinHostPort(c.Host, c.Port) }

// PocketBaseDir is PocketBase's data directory, inside DATA_DIR so books and cache sit beside it.
func (c Config) PocketBaseDir() string { return filepath.Join(c.DataDir, "pb_data") }

// ProxyHeaders is TrustedProxyHeaders as a list, blanks dropped.
func (c Config) ProxyHeaders() []string {
	var out []string
	for _, p := range strings.Split(c.TrustedProxyHeaders, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

// trustProxyOn reads TRUST_PROXY: true, yes or a positive number. PocketBase cannot count proxies, so
// any of them means "read X-Forwarded-For from the right".
func trustProxyOn(v string) bool {
	v = strings.ToLower(v)
	if v == "true" || v == "yes" {
		return true
	}
	n, err := strconv.Atoi(v)
	return err == nil && n > 0
}

func envBool(v string) bool {
	b, err := strconv.ParseBool(v)
	return err == nil && b
}

func or(v, def string) string {
	if v == "" {
		return def
	}
	return v
}
