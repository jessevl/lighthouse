// @file throttle.go
// @description Per-domain pacing for outbound requests: a minimum gap between requests to one domain and a cap on how many are in flight, so no single site is hammered.
// Used by: netguard.Client.ThrottledFetch.
package netguard

import (
	"context"
	"sync"
	"time"
)

type slot struct {
	next     time.Time
	inflight int
	// wake is closed (and replaced) whenever a request finishes, so waiters re-check the cap.
	wake chan struct{}
}

type throttle struct {
	mu        sync.Mutex
	slots     map[string]*slot
	lastSweep time.Time
}

// acquire waits for a free place and the gap for the domain, then returns the release function. Start times are
// reserved, so concurrent callers are spaced a gap apart as well.
func (t *throttle) acquire(ctx context.Context, domain string, gap time.Duration, max int) (func(), error) {
	for {
		t.mu.Lock()
		if t.slots == nil {
			t.slots = map[string]*slot{}
		}
		now := time.Now()
		t.sweep(now)
		s := t.slots[domain]
		if s == nil {
			s = &slot{wake: make(chan struct{})}
			t.slots[domain] = s
		}
		if s.inflight < max {
			start := now
			if s.next.After(start) {
				start = s.next
			}
			s.inflight++
			s.next = start.Add(gap)
			t.mu.Unlock()
			if d := start.Sub(now); d > 0 {
				timer := time.NewTimer(d)
				select {
				case <-timer.C:
				case <-ctx.Done():
					timer.Stop()
					t.release(s)
					return nil, ctx.Err()
				}
			}
			return func() { t.release(s) }, nil
		}
		wake := s.wake
		t.mu.Unlock()
		select {
		case <-wake:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

func (t *throttle) release(s *slot) {
	t.mu.Lock()
	s.inflight--
	close(s.wake)
	s.wake = make(chan struct{})
	t.mu.Unlock()
}

// sweep drops idle domains every ten minutes (called with t.mu held).
func (t *throttle) sweep(now time.Time) {
	if now.Sub(t.lastSweep) < 10*time.Minute {
		return
	}
	t.lastSweep = now
	cutoff := now.Add(-10 * time.Minute)
	for d, s := range t.slots {
		if s.next.Before(cutoff) && s.inflight == 0 {
			delete(t.slots, d)
		}
	}
}
