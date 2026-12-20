// @file server.go
// @description Setup wires hooks, middleware and routes onto a PocketBase app; cmd/lighthouse calls it once.
// Used by: cmd/lighthouse, internal/testutil callers.
//
// OnServe order: the owner from the environment, the password reset, the owner's superuser, PocketBase's settings
// (public URL, trusted proxy headers), then middleware and routes.
package server

import (
	"fmt"
	"strings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/jessevl/frameer/go/ratelimit"
	kitstatic "github.com/jessevl/frameer/go/static"

	"lighthouse/internal/accounts"
	"lighthouse/internal/artwork"
	"lighthouse/internal/books"
	"lighthouse/internal/compass"
	"lighthouse/internal/config"
	"lighthouse/internal/edition"
	"lighthouse/internal/feeds"
	"lighthouse/internal/fulltext"
	"lighthouse/internal/media"
	"lighthouse/internal/netguard"
	"lighthouse/internal/outside"
	"lighthouse/internal/podcasts"
	"lighthouse/internal/settings"
	"lighthouse/internal/setup"
	"lighthouse/internal/sponsorblock"
	"lighthouse/internal/suite"
	"lighthouse/internal/tv"
)

// Option adjusts what Setup wires; tests use them.
type Option func(*options)

type options struct {
	retention func() error
	outside   Outside
}

// Outside configures the calls to fixed outside services (Hacker News, Reddit, SponsorBlock, iTunes, iptv-org). The zero value
// is the production setup; tests point the hosts at stub servers and the client at no pacing.
type Outside struct {
	Client           *outside.Client
	Hosts            outside.Hosts
	SponsorBlockHost string
	ITunesHost       string
	// YouTubeHost is the origin of the YouTube probes and comments ("" for https://www.youtube.com).
	YouTubeHost string
	// TVHost is the base of iptv-org's API, the TV lineup's index ("" for tv.DefaultHost); TVGuideHost serves the
	// programme guides' XMLTV files ("" for tv.DefaultGuideHost).
	TVHost      string
	TVGuideHost string
	// TVJumpHost is the redirect service the Samsung TV Plus and Roku Channel picks play through ("" for
	// tv.DefaultJumpHost).
	TVJumpHost string
	Now        func() time.Time
}

// WithOutside overrides the outside services (tests).
func WithOutside(o Outside) Option { return func(opts *options) { opts.outside = o } }

// WithRetention replaces the retention cleanup run by POST /v1/settings/cleanup (tests; default: the feed engine's own).
func WithRetention(fn func() error) Option { return func(o *options) { o.retention = fn } }

// Setup registers Lighthouse's hooks and, on serve, its start-up work, middleware and routes. It returns the feed
// engine, which cmd/lighthouse starts and stops (tests leave it stopped: no scheduler, no outside traffic).
func Setup(app core.App, cfg config.Config, version string, opts ...Option) *feeds.Service {
	var o options
	for _, opt := range opts {
		opt(&o)
	}
	cfgSettings := settings.New(app, cfg.SecretKey)
	// One outbound client for everything: the pacing of a domain is shared by feeds, directory lookups and comments.
	client := netguard.New()
	client.AllowPrivate = func() bool { return cfg.AllowPrivateNetworkFeeds }
	out := o.outside
	if out.Client == nil {
		out.Client = outside.NewClient(client)
	}
	if out.Hosts == (outside.Hosts{}) {
		out.Hosts = outside.DefaultHosts
	}
	directory := podcasts.NewDirectory(out.Client)
	directory.Host = out.ITunesHost
	feedSvc := feeds.NewService(app, client, feeds.SystemSettings{Store: cfgSettings})
	feedSvc.Directory = directory
	extractor := fulltext.New(client, cfgSettings, app.Logger())
	feedSvc.Extractor = extractor
	cfgSettings.OnUpdate(func(_ string, keys []string) {
		for _, k := range keys {
			if strings.HasPrefix(k, "modules.nrc.") {
				extractor.InvalidateNRC() // new credentials: sign in again
			}
		}
	})
	feedSvc.Media = media.New(out.Client.Guard, out.YouTubeHost, app.Logger())
	// Compass, the suite's AI companion: optional; without it every other route works the same and the AI routes say
	// "unavailable".
	ai := compass.New(app, cfgSettings, feedSvc, cfg.DataDir, cfg.CompassURL, cfg.CompassToken)
	feedSvc.AfterIngest = ai.Wake
	feedSvc.AfterCleanup = func() {
		if err := ai.Cleanup(); err != nil {
			app.Logger().Error("compass cleanup failed", "error", err)
		}
	}
	// Today's editions, bound by the server at 06:00 in each person's zone; Compass writes their lines at once.
	editions := edition.New(app, app.Logger())
	editions.OnBound = ai.Wake
	ai.Editions = editions
	feedSvc.Companions = append(feedSvc.Companions, ai, editions)
	cfgSettings.OnUpdate(func(_ string, keys []string) {
		for _, k := range keys {
			if strings.HasPrefix(k, "compass.") || strings.HasPrefix(k, "speech.voice") {
				ai.Client.Forget()
				ai.Wake()
				return
			}
		}
	})
	retention := o.retention
	if retention == nil {
		retention = func() error { feedSvc.RunRetentionCleanup(); return nil }
	}

	logMask.Register(app)
	accounts.RegisterHooks(app, cfg.Managed())
	accounts.RegisterGuards(app, cfg.Managed())
	failures := ratelimit.NewAuthFailures()
	claim := setup.New(cfg, failures)
	suiteSvc := suite.New(app, cfg, failures)
	guardSuperuserAuth(app, suiteSvc)

	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		// First: nothing may read or fill the books folder before it is known to be this instance's.
		if err := checkFilesMarker(app, cfg.DataDir); err != nil {
			return fmt.Errorf("files marker: %w", err)
		}
		log := app.Logger()
		suite.LogMode(cfg, log)
		if err := accounts.CreateOwnerFromEnv(app, cfg, log); err != nil {
			return fmt.Errorf("initial owner: %w", err)
		}
		if err := accounts.ResetPassword(app, cfg, log, cfg.Managed()); err != nil {
			return fmt.Errorf("reset admin password: %w", err)
		}
		if cfg.Managed() {
			// Under Yard the database admin is its own account, off until Yard switches it on: no other superuser stays.
			if err := accounts.ManagedStart(app, log); err != nil {
				return fmt.Errorf("managed accounts: %w", err)
			}
			// PocketBase would make a temporary installer superuser and print a /_/ link when none exists: never under Yard.
			se.InstallerFunc = nil
		} else if err := accounts.EnsureOwnerSuperuser(app, log); err != nil {
			return fmt.Errorf("owner superuser: %w", err)
		}
		if err := applySettings(app, cfg); err != nil {
			return fmt.Errorf("settings: %w", err)
		}
		if err := cfgSettings.Seed(); err != nil {
			return fmt.Errorf("seed settings: %w", err)
		}
		// The backfill runs beside the server; the app waits for it before it shuts down, so it never reads a closed
		// database (a test's cleanup closes it right after the test, which panicked in CI).
		var backfill sync.WaitGroup
		backfill.Add(1)
		go func() {
			defer backfill.Done()
			if n, err := feeds.MarkUnnamedDue(app); err != nil {
				log.Warn("unnamed feeds backfill failed", "error", err)
			} else if n > 0 {
				log.Info("feeds without a name are due for a check", "feeds", n)
			}
			if _, err := books.BackfillSeries(app, cfg.DataDir, cfgSettings); err != nil {
				log.Warn("book series backfill failed", "error", err)
			}
			if _, err := books.BackfillCovers(app, cfg.DataDir, cfgSettings); err != nil {
				log.Warn("book covers backfill failed", "error", err)
			}
		}()
		app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error {
			backfill.Wait()
			return e.Next()
		})

		// Security first, so even the health response carries the headers.
		se.Router.Bind(forgetDeadTokenMiddleware())
		se.Router.BindFunc(securityMiddleware(app, cfg, failures, suiteSvc))
		se.Router.GET("/health", health(app, version, cfgSettings, cfg.DataDir, feedSvc.Running))
		claim.RegisterRoutes(se.Router)
		registerSuiteApps(se.Router, cfg.SuiteApps)
		suiteSvc.Register(se.Router)
		g := registerV1(se.Router)
		art := &artwork.Routes{App: app, Client: client, DataDir: cfg.DataDir, Secret: cfg.SecretKey}
		art.Register(se.Router)
		if ing, ok := feedSvc.Media.(*media.Ingester); ok {
			ing.WarmArt = art.Warm
		}
		registerMe(g, art.Key, managedYardURL(cfg), cfg.Managed())
		(&peopleRoutes{managed: cfg.Managed(), yardURL: cfg.YardURL, dataDir: cfg.DataDir}).register(g)
		(&settings.Routes{Svc: cfgSettings, DataDir: cfg.DataDir, RunRetention: retention}).Register(g)
		booksRoutes := &books.Routes{App: app, DataDir: cfg.DataDir, Settings: cfgSettings}
		booksRoutes.Register(g)
		booksRoutes.RegisterPublic(se.Router)
		(&outside.Routes{Comments: outside.NewComments(out.Client, out.Hosts), Dictionary: outside.NewDictionary(out.Client, out.Hosts.Wiktionary)}).Register(g)
		(&sponsorblock.Routes{Client: out.Client, Host: out.SponsorBlockHost, Now: out.Now}).Register(g)
		(&podcasts.Artwork{Client: out.Client, Host: out.ITunesHost, Now: out.Now}).Register(g)
		(&tv.Service{Client: out.Client, Host: out.TVHost, GuideHost: out.TVGuideHost, JumpHost: out.TVJumpHost, Now: out.Now}).Register(g)
		feedSvc.RegisterRoutes(g)
		ai.Register(g)
		editions.Register(g)
		(&media.Routes{QueueChanged: ai.Wake, App: app, Comments: &media.Comments{HTTP: out.Client.Guard, Host: out.YouTubeHost, Now: out.Now}, Search: &media.YouTubeSearch{HTTP: out.Client.Guard, Host: out.YouTubeHost, Now: out.Now}, Avatars: &media.ChannelAvatars{Probes: &media.YouTubeProbes{HTTP: out.Client.Guard, Host: out.YouTubeHost}, Now: out.Now}, Files: feedSvc.HTTP}).Register(g)
		// Last, so every route above wins; the app answers what is left.
		se.Router.Any("/{path...}", kitstatic.Fallback(kitstatic.BuildFS(cfg.FrontendDir), apiPrefixes))
		return se.Next()
	})
	return feedSvc
}

// managedYardURL is Yard's address when it manages the accounts, "" when it does not.
func managedYardURL(cfg config.Config) string {
	if cfg.Managed() {
		return cfg.YardURL
	}
	return ""
}
