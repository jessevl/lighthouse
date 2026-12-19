// @file main.go
// @description Lighthouse entry point: loads config and wires PocketBase, migrations and the server package.
// Pattern from Drift's and Harbour's cmd/<app>/main.go.
//
// Only wiring lives here; feature code goes under backend/internal/<area>/.
package main

import (
	"log"
	"os"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/plugins/migratecmd"

	"lighthouse/internal/config"
	"lighthouse/internal/server"

	// Migrations register themselves in init().
	_ "lighthouse/migrations"
)

// Version is set at build time with -ldflags "-X main.Version=...".
var Version = "dev"

func main() {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		log.Fatal(err)
	}
	// `go run` builds into the temp dir; treat it as development so automigrate and the admin UI work out of the box.
	cfg.Dev = cfg.Dev || strings.HasPrefix(os.Args[0], os.TempDir())

	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDev: cfg.Dev, DefaultDataDir: cfg.PocketBaseDir()})

	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{
		Dir:         "migrations",
		Automigrate: cfg.Dev,
	})

	feedSvc := server.Setup(app, cfg, Version)
	// The scheduler runs only in the real server; stopping it waits for work in flight.
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		feedSvc.Start()
		return e.Next()
	})
	app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error {
		feedSvc.Stop()
		return e.Next()
	})

	// PORT and HOST decide where `serve` listens unless an address is given.
	if len(os.Args) == 2 && os.Args[1] == "serve" {
		os.Args = append(os.Args, "--http="+cfg.Addr())
	}

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}
