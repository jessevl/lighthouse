// @file export_test.go
// @description Package internals the external server_test package tests: the log mask.
package server

// MaskTokens is the log mask, for tests.
func MaskTokens(s string) string { return logMask.Mask(s) }
