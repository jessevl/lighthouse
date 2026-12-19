// @file ssrf.go
// @description The address rules behind every server-side fetch of a URL a user gave us (feeds, full text, icons, discovery, resolve, chapters): the API must never become a way to reach the machine it runs on, its private network or a cloud metadata endpoint.
// Used by: netguard.Client (the dial and the per-hop check), the feeds package and its routes through ValidateFeedURL and AssertPublicURL.
//
// A name is refused when it is a blocked name (localhost, *.localhost, *.local, the metadata names) or an address
// literal in a blocked range, and again after resolution when any address it resolves to is in one: IPv4 0/8, 10/8,
// 100.64/10 (CGNAT), 127/8, 169.254/16, 172.16/12, 192.0.0/24, 192.168/16, 198.18/15, 224/4 and 240/4; IPv6 ::, ::1,
// fc00::/7, fe80::/10, fec0::/10, ff00::/8, and IPv4 embedded in IPv6 (mapped ::ffff:0:0/96, compatible ::/96, NAT64
// 64:ff9b::/96, 6to4 2002::/16) by the IPv4 rules. ALLOW_PRIVATE_NETWORK_FEEDS lets loopback, private, CGNAT and
// unique-local addresses through; link-local (where the metadata endpoints live), unspecified, multicast and the
// metadata names stay refused.
//
// The connected address is checked again in the dialer (see fetch.go), which closes DNS
// rebinding between the check and the connection.
package netguard

import (
	"fmt"
	"net/netip"
	"strconv"
	"strings"
)

// BlockReason says why an address or name is refused: private (the opt-out allows it) or always.
type BlockReason string

const (
	ReasonNone    BlockReason = ""
	ReasonPrivate BlockReason = "private"
	ReasonAlways  BlockReason = "always"
)

// ParseIPv4 parses a dotted quad of decimal octets; ok is false for anything else.
func ParseIPv4(s string) (o [4]int, ok bool) {
	parts := strings.Split(s, ".")
	if len(parts) != 4 {
		return o, false
	}
	for i, p := range parts {
		if p == "" || len(p) > 3 {
			return o, false
		}
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 || n > 255 || strings.ContainsAny(p, "+-") {
			return o, false
		}
		o[i] = n
	}
	return o, true
}

// ParseIPv6 parses an IPv6 address (brackets, a zone id and an embedded dotted IPv4 tail allowed) into eight 16-bit groups.
func ParseIPv6(s string) (g [8]int, ok bool) {
	s = strings.TrimSuffix(strings.TrimPrefix(s, "["), "]")
	if i := strings.IndexByte(s, '%'); i >= 0 {
		s = s[:i]
	}
	if !strings.Contains(s, ":") {
		return g, false
	}
	a, err := netip.ParseAddr(s)
	if err != nil || !a.Is6() {
		return g, false
	}
	b := a.As16()
	for i := 0; i < 8; i++ {
		g[i] = int(b[2*i])<<8 | int(b[2*i+1])
	}
	return g, true
}

func ipv4Reason(o [4]int) BlockReason {
	a, b, c := o[0], o[1], o[2]
	switch {
	case a == 0:
		return ReasonAlways // 0.0.0.0/8, "this network"
	case a == 169 && b == 254:
		return ReasonAlways // link-local, cloud metadata
	case a >= 224:
		return ReasonAlways // multicast 224/4, reserved 240/4, broadcast
	case a == 127, a == 10:
		return ReasonPrivate
	case a == 100 && b >= 64 && b <= 127:
		return ReasonPrivate // CGNAT
	case a == 172 && b >= 16 && b <= 31:
		return ReasonPrivate
	case a == 192 && b == 168:
		return ReasonPrivate
	case a == 192 && b == 0 && c == 0:
		return ReasonPrivate // IETF protocol assignments
	case a == 198 && (b == 18 || b == 19):
		return ReasonPrivate // benchmarking
	}
	return ReasonNone
}

func ipv6Reason(g [8]int) BlockReason {
	embedded := func(hi, lo int) BlockReason {
		return ipv4Reason([4]int{hi >> 8, hi & 0xff, lo >> 8, lo & 0xff})
	}
	zeroTo := func(n int) bool {
		for _, x := range g[:n] {
			if x != 0 {
				return false
			}
		}
		return true
	}
	switch {
	case zeroTo(8):
		return ReasonAlways // ::
	case zeroTo(7) && g[7] == 1:
		return ReasonPrivate // ::1
	case zeroTo(5) && g[5] == 0xffff:
		return embedded(g[6], g[7]) // IPv4-mapped
	case zeroTo(6):
		return embedded(g[6], g[7]) // IPv4-compatible
	case g[0] == 0x64 && g[1] == 0xff9b && g[2] == 0 && g[3] == 0 && g[4] == 0 && g[5] == 0:
		return embedded(g[6], g[7]) // NAT64
	case g[0] == 0x2002:
		return embedded(g[1], g[2]) // 6to4
	}
	first := g[0]
	switch {
	case first&0xff00 == 0xff00:
		return ReasonAlways // multicast
	case first&0xffc0 == 0xfe80:
		return ReasonAlways // link-local
	case first&0xffc0 == 0xfec0:
		return ReasonPrivate // site-local (deprecated)
	case first&0xfe00 == 0xfc00:
		return ReasonPrivate // unique-local
	}
	return ReasonNone
}

// AddressBlockReason says why an IP address (v4 or v6, brackets allowed) is refused, or ReasonNone for a public one.
// Text that is not an address at all is ReasonNone.
func AddressBlockReason(ip string) BlockReason {
	if o, ok := ParseIPv4(ip); ok {
		return ipv4Reason(o)
	}
	if g, ok := ParseIPv6(ip); ok {
		return ipv6Reason(g)
	}
	return ReasonNone
}

// IsBlockedAddress is true when fetching from the address is refused under the setting.
func IsBlockedAddress(ip string, allowPrivate bool) bool {
	r := AddressBlockReason(ip)
	return r == ReasonAlways || (r == ReasonPrivate && !allowPrivate)
}

var metadataNames = map[string]bool{"metadata.google.internal": true, "metadata.goog": true, "metadata": true}

// normalizeHost applies what the WHATWG URL parser does to a host before anyone sees it, so the checks cannot be
// walked around with 2130706433, 0x7f.0.0.1 or 127.1: a host whose last label is a number is an IPv4 address in
// decimal, octal or hex with one to four parts, the last part filling the remaining bytes.
func normalizeHost(host string) string {
	h := strings.ToLower(host)
	parts := strings.Split(h, ".")
	if len(parts) > 1 && parts[len(parts)-1] == "" {
		parts = parts[:len(parts)-1]
	}
	last := parts[len(parts)-1]
	if !endsInNumber(last) || len(parts) > 4 {
		return h
	}
	nums := make([]uint64, len(parts))
	for i, p := range parts {
		n, ok := parseV4Number(p)
		if !ok {
			return h
		}
		nums[i] = n
	}
	var total uint64
	for i := 0; i < len(nums)-1; i++ {
		if nums[i] > 255 {
			return h
		}
		total += nums[i] << (8 * uint(3-i))
	}
	if nums[len(nums)-1] >= uint64(1)<<(8*uint(5-len(nums))) {
		return h
	}
	total += nums[len(nums)-1]
	return fmt.Sprintf("%d.%d.%d.%d", total>>24&255, total>>16&255, total>>8&255, total&255)
}

func endsInNumber(label string) bool {
	if label == "" {
		return false
	}
	if _, err := strconv.ParseUint(label, 10, 64); err == nil {
		return true
	}
	if strings.HasPrefix(label, "0x") {
		rest := label[2:]
		if rest == "" {
			return true
		}
		_, err := strconv.ParseUint(rest, 16, 64)
		return err == nil
	}
	return false
}

func parseV4Number(p string) (uint64, bool) {
	if p == "" {
		return 0, false
	}
	base := 10
	switch {
	case strings.HasPrefix(p, "0x"):
		p, base = p[2:], 16
		if p == "" {
			return 0, true
		}
	case len(p) >= 2 && p[0] == '0':
		p, base = p[1:], 8
	}
	n, err := strconv.ParseUint(p, base, 64)
	return n, err == nil
}

// HostBlockReason says why a URL host is refused before any lookup: a blocked name or a blocked address literal.
func HostBlockReason(hostname string) BlockReason {
	host := strings.TrimSuffix(strings.TrimPrefix(strings.ToLower(hostname), "["), "]")
	host = strings.TrimSuffix(host, ".")
	if metadataNames[host] {
		return ReasonAlways
	}
	if host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") {
		return ReasonPrivate
	}
	if g, ok := ParseIPv6(host); ok {
		return ipv6Reason(g)
	}
	return AddressBlockReason(normalizeHost(host))
}
