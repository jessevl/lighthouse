// @file export_test.go
// @description Test hooks into the worker: wake the steps it rests, and read how long a step rests.
package compass

import "time"

// Unrest ends every step's rest, so the next RunOnce tries them all.
func (s *Service) Unrest() { s.worker.rest = map[string]time.Time{} }

// Resting is how much longer a step rests.
func (s *Service) Resting(step string) time.Duration { return time.Until(s.worker.rest[step]) }
