// @file hash.go
// @description SHA-256 hex of a string, the entry deduplication hash. It must never change: stored entries are recognised by it.
// Used by: internal/feeds (RSS source, icon fetcher).
package feedkit

import (
	"crypto/sha256"
	"encoding/hex"
)

// ContentHash returns the lowercase hex SHA-256 of input.
func ContentHash(input string) string {
	sum := sha256.Sum256([]byte(input))
	return hex.EncodeToString(sum[:])
}
