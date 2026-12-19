// @file service.go
// @description Service: the feed engine's one object. It holds the app, the outbound client, the settings reader and the two seams (Extractor, MediaIngester), runs the scheduler loop, and tracks background work so tests and shutdown can wait for it.
// Used by: internal/server (Setup builds one, starts it on serve, stops it on terminate), the routes in this package, tests.
//
// Background work (the first refresh of a new feed, its icon, an OPML import's refreshes) runs through Go so that
// nothing outlives the process silently: Stop cancels the context all of it runs under and Wait blocks until it ends.
package feeds

import (
	"context"
	"log/slog"
	"sync"
	"sync/atomic"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"lighthouse/internal/netguard"
	"lighthouse/internal/outside"
	"lighthouse/internal/podcasts"
)

// Service is the feed engine. Create it with NewService, then Start it.
type Service struct {
	App       core.App
	HTTP      *netguard.Client
	Settings  Settings
	Extractor Extractor
	Media     MediaIngester
	// Directory is the Apple Podcasts directory behind POST /v1/resolve and GET /v1/podcasts/search.
	Directory *podcasts.Directory
	Log       *slog.Logger
	// AfterIngest, when set, is told that a refresh stored new entries (the Compass worker wakes up). It must not block.
	AfterIngest func()
	// AfterCleanup, when set, runs at the end of each retention cleanup (the Compass tables drop what is gone).
	AfterCleanup func()
	// Companions start and stop with the scheduler (the Compass worker): tests, which never start it, run none.
	Companions []Companion

	// FirstTickDelay and FirstCleanupDelay are how long after Start the first tick and the first retention cleanup
	// run (5 s and 30 s, so start-up work does not collide).
	FirstTickDelay    time.Duration
	FirstCleanupDelay time.Duration

	source *RSSSource

	bg      sync.WaitGroup
	baseCtx context.Context
	cancel  context.CancelFunc

	tickBusy atomic.Bool
	running  atomic.Bool
	loopDone chan struct{}
}

// NewService returns a Service with no-op seams; st is where the engine reads its numbers (SystemSettings). client may be nil in tests that never fetch.
func NewService(app core.App, client *netguard.Client, st Settings) *Service {
	if client == nil {
		client = netguard.New()
	}
	ctx, cancel := context.WithCancel(context.Background())
	return &Service{
		App: app, HTTP: client, Settings: st,
		Extractor: NoopExtractor{}, Media: NoopMedia{}, Directory: podcasts.NewDirectory(outside.NewClient(client)), Log: app.Logger(),
		FirstTickDelay: 5 * time.Second, FirstCleanupDelay: 30 * time.Second,
		source: &RSSSource{HTTP: client}, baseCtx: ctx, cancel: cancel,
	}
}

// Source is the RSS source, for the routes that read a feed's title and site.
func (s *Service) Source() *RSSSource { return s.source }

// Go runs fn in the background under the service's context.
func (s *Service) Go(fn func(ctx context.Context)) {
	s.bg.Add(1)
	go func() {
		defer s.bg.Done()
		defer func() {
			if r := recover(); r != nil {
				s.Log.Error("background task panicked", "panic", r)
			}
		}()
		fn(s.baseCtx)
	}()
}

// Wait blocks until background work started with Go has finished.
func (s *Service) Wait() { s.bg.Wait() }

// Running reports whether the scheduler loop is on.
func (s *Service) Running() bool { return s.running.Load() }

// Companion is background work that runs while the scheduler does.
type Companion interface {
	Start()
	Stop()
}

// Start begins the scheduler: a first tick soon after start, then on the interval, and the retention cleanup on its
// own schedule (the first one 30 s after start). The intervals are read once.
func (s *Service) Start() {
	if !s.running.CompareAndSwap(false, true) {
		return
	}
	interval := time.Duration(settingInt(s.Settings, "scheduler.interval_minutes", 60)) * time.Minute
	cleanup := time.Duration(settingInt(s.Settings, "retention.cleanup_interval_hours", 24)) * time.Hour
	s.Log.Info("Scheduler starting", "interval_minutes", int(interval/time.Minute))
	for _, c := range s.Companions {
		c.Start()
	}
	s.loopDone = make(chan struct{})
	go func() {
		defer close(s.loopDone)
		tick := time.NewTicker(interval)
		clean := time.NewTicker(cleanup)
		defer tick.Stop()
		defer clean.Stop()
		first := time.NewTimer(s.FirstTickDelay)
		firstClean := time.NewTimer(s.FirstCleanupDelay)
		defer first.Stop()
		defer firstClean.Stop()
		for {
			select {
			case <-s.baseCtx.Done():
				return
			case <-first.C:
				s.Tick(s.baseCtx)
			case <-tick.C:
				s.Tick(s.baseCtx)
			case <-firstClean.C:
				s.RunRetentionCleanup()
			case <-clean.C:
				s.RunRetentionCleanup()
			}
		}
	}()
}

// Stop ends the scheduler and cancels background work, then waits for it.
func (s *Service) Stop() {
	s.cancel()
	if s.running.Load() {
		for _, c := range s.Companions {
			c.Stop()
		}
	}
	if s.running.CompareAndSwap(true, false) && s.loopDone != nil {
		<-s.loopDone
	}
	s.bg.Wait()
	s.Log.Info("Scheduler stopped")
}
