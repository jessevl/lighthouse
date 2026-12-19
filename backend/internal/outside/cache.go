// @file cache.go
// @description A small in-memory TTL cache with a size bound and coalescing of concurrent loads of one key, for the outside services' answers.
// Used by: comments.go, internal/sponsorblock, internal/podcasts.
//
// Failures are not cached (the caller decides what a failure means); only successful loads are kept. When full, the
// oldest entry goes. It lives in memory only: a restart starts empty, which is fine for data that expires in minutes
// or hours.
package outside

import (
	"errors"
	"sync"
	"time"
)

// Cache holds values of type V by string key.
type Cache[V any] struct {
	// TTL is how long an entry is served. Max bounds the number of entries.
	TTL time.Duration
	Max int
	// Now is the clock (tests).
	Now func() time.Time

	mu      sync.Mutex
	entries map[string]cacheEntry[V]
	order   []string
	flight  map[string]*call[V]
}

type cacheEntry[V any] struct {
	at time.Time
	v  V
}

type call[V any] struct {
	done chan struct{}
	v    V
	err  error
}

func (c *Cache[V]) now() time.Time {
	if c.Now != nil {
		return c.Now()
	}
	return time.Now()
}

// Get returns a fresh entry.
func (c *Cache[V]) Get(key string) (V, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[key]
	if !ok || c.now().Sub(e.at) >= c.TTL {
		var zero V
		return zero, false
	}
	return e.v, true
}

// Put stores a value.
func (c *Cache[V]) Put(key string, v V) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.putLocked(key, v)
}

func (c *Cache[V]) putLocked(key string, v V) {
	if c.entries == nil {
		c.entries = map[string]cacheEntry[V]{}
	}
	if _, exists := c.entries[key]; !exists {
		c.order = append(c.order, key)
	}
	c.entries[key] = cacheEntry[V]{at: c.now(), v: v}
	for c.Max > 0 && len(c.entries) > c.Max && len(c.order) > 0 {
		delete(c.entries, c.order[0])
		c.order = c.order[1:]
	}
}

// Len is the number of entries (including expired ones not yet evicted).
func (c *Cache[V]) Len() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.entries)
}

// Clear empties the cache.
func (c *Cache[V]) Clear() {
	c.mu.Lock()
	c.entries, c.order = nil, nil
	c.mu.Unlock()
}

// Do returns the cached value for key, or runs load once (concurrent callers for the same key wait for that one
// call) and caches its result when it succeeds.
func (c *Cache[V]) Do(key string, load func() (V, error)) (V, error) {
	if v, ok := c.Get(key); ok {
		return v, nil
	}
	c.mu.Lock()
	if c.flight == nil {
		c.flight = map[string]*call[V]{}
	}
	if f, ok := c.flight[key]; ok {
		c.mu.Unlock()
		<-f.done
		return f.v, f.err
	}
	f := &call[V]{done: make(chan struct{})}
	c.flight[key] = f
	c.mu.Unlock()

	// Whatever load does, waiting callers are released and the key is free again.
	f.err = errors.New("outside: load did not finish")
	defer func() {
		c.mu.Lock()
		delete(c.flight, key)
		if f.err == nil {
			c.putLocked(key, f.v)
		}
		c.mu.Unlock()
		close(f.done)
	}()
	f.v, f.err = load()
	return f.v, f.err
}
