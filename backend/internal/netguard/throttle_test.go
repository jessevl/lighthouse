// @file throttle_test.go
// @description Per-domain pacing: the gap between requests to one domain, the cap on requests in flight, and independence of domains. The pacing is a promise to other people's servers.
package netguard

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestThrottleGap(t *testing.T) {
	var th throttle
	gap := 60 * time.Millisecond
	start := time.Now()
	for i := 0; i < 3; i++ {
		release, err := th.acquire(context.Background(), "a.example", gap, 2)
		if err != nil {
			t.Fatal(err)
		}
		release()
	}
	if el := time.Since(start); el < 2*gap {
		t.Errorf("three requests took %v, want at least %v", el, 2*gap)
	}
}

func TestThrottleDomainsAreIndependent(t *testing.T) {
	var th throttle
	start := time.Now()
	for _, d := range []string{"a.example", "b.example", "c.example"} {
		release, _ := th.acquire(context.Background(), d, time.Second, 2)
		release()
	}
	if el := time.Since(start); el > 500*time.Millisecond {
		t.Errorf("took %v", el)
	}
}

func TestThrottleConcurrencyCap(t *testing.T) {
	var th throttle
	var inflight, peak atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			release, err := th.acquire(context.Background(), "a.example", time.Millisecond, 2)
			if err != nil {
				return
			}
			n := inflight.Add(1)
			for {
				p := peak.Load()
				if n <= p || peak.CompareAndSwap(p, n) {
					break
				}
			}
			time.Sleep(20 * time.Millisecond)
			inflight.Add(-1)
			release()
		}()
	}
	wg.Wait()
	if peak.Load() > 2 {
		t.Errorf("peak %d", peak.Load())
	}
}

func TestThrottleHonoursContext(t *testing.T) {
	var th throttle
	r1, _ := th.acquire(context.Background(), "a.example", time.Hour, 1)
	defer r1()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	if _, err := th.acquire(ctx, "a.example", time.Hour, 1); err == nil {
		t.Error("acquired past the cap")
	}
}
