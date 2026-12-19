// @file token.go
// @description Lighthouse's client id in Yard's contract (Yard's docs/api/suite-accounts.md). The sign-in token itself (its keys, claims and every check) is Frameer's Go kit `suitetoken`: New builds the verifier from the derived sign-in key, LIGHTHOUSE_YARD_URL and ClientID, and signin calls it.
// Used by: suite.go (New, signin).
package suite

// ClientID is this app's id in Yard's contract: the `aud` of its sign-in tokens.
const ClientID = "lighthouse"
