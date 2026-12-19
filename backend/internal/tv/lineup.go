// @file lineup.go
// @description The TV lineup: a curated list of free channels in English, mostly documentary (nature, history and
// science, travel and motoring), a few news channels, a slow, cosy shelf (a fireplace, the sea, Bob Ross, smooth jazz), and concerts (full-length concert films, jazz, classical music, opera and ballet). Each names its channel in iptv-org's index (github.com/iptv-org/iptv) and the hosts its stream
// may come from: the broadcaster's own servers or the free, ad-supported (FAST) services that carry it (Tubi, Amagi,
// Wurl, Xumo, Samsung TV Plus, Rakuten). iptv-org also lists re-streams of pay channels from unknown servers; a
// stream whose host is not on its channel's list is never offered, so the lineup only ever plays what the rights
// holder gives away. Pay channels without a free official stream (Discovery Channel, National Geographic, CNN's
// linear channel) are left out for that reason. Each pick may name its programme guide in i.mjh.nz's XMLTV files
// ("SamsungTVPlus/gb#GBBC300003UQ": the file, then the channel's id in it), chosen on the platform the stream comes
// from where there is one, so what the guide says is what is on screen (guide.go).
// A pick may instead (or as well) name its channel on Samsung TV Plus or the Roku Channel (Via, in the same form as
// Guide): the server asks i.mjh.nz's redirect service (jmp2.uk) where that channel plays now and keeps the answer
// only when it is one of the service's own playout hosts (samsung, roku), so the viewer's device fetches the picture
// from the service itself, under the service's own rules for where it may be watched. Services whose redirect hands
// out a session made for somewhere else (Pluto TV's are made for a US address) are not used: that would get round
// where the service lets its channels be watched. The Roku Channel's streams are encrypted (AES-128), which browsers'
// own HLS players other than Safari's do not play, so no pick uses it today; the stream check leaves encrypted
// streams out (service.go).
// Used by: resolve.go, service.go, guide.go.
package tv

import "regexp"

// Group is the shelf a channel sits on.
type Group string

const (
	Nature    Group = "nature"
	Knowledge Group = "knowledge"
	Travel    Group = "travel"
	News      Group = "news"
	Cosy      Group = "cosy"
	Concerts  Group = "concerts"
)

// Pick is one channel of the lineup.
type Pick struct {
	// ID is the channel's id in iptv-org's index ("BBCEarth.uk").
	ID string
	// Name is how the app names it (iptv-org's names can carry a country or a feed).
	Name  string
	Group Group
	// Hosts are the stream hosts allowed for this channel.
	Hosts []*regexp.Regexp
	// Languages are the feed languages wanted, in ISO 639-3 (default English).
	Languages []string
	// Guide is the channel in i.mjh.nz's XMLTV files, "<file>#<channel id>"; empty when no guide has it (then Via's).
	Guide string
	// Via is the channel on Samsung TV Plus or the Roku Channel, in the same form ("Roku/all#<id>"), when its stream
	// comes through the service's redirect rather than iptv-org's index.
	Via string
}

// guideRef is the guide the pick reads: its own, else the one of the service it plays from.
func (p Pick) guideRef() string {
	if p.Guide != "" {
		return p.Guide
	}
	return p.Via
}

func hosts(patterns ...string) []*regexp.Regexp {
	out := make([]*regexp.Regexp, len(patterns))
	for i, p := range patterns {
		out[i] = regexp.MustCompile(`(?i)^` + p + `$`)
	}
	return out
}

// The FAST services' playout hosts, shared by many channels.
var (
	amagi       = `[a-z0-9.-]+\.amagi\.tv`
	tubi        = `aegis-cloudfront-\d+\.tubi\.video`
	wurl        = `[a-z0-9.-]+\.wurl\.(tv|com)`
	mediatailor = `[0-9a-f]{32}\.mediatailor\.[a-z0-9-]+\.amazonaws\.com`
)

// The playout hosts Samsung TV Plus and the Roku Channel redirect to: their own, the FAST playout services above, and
// the CloudFront distributions channels are delivered from (only ever reached through the service's own redirect).
var (
	samsung = hosts(`sis-global\.prod\.samsungtv\.plus`, `d[a-z0-9]+\.cloudfront\.net`, amagi, wurl, mediatailor)
	roku    = hosts(`[a-z0-9-]+\.delivery\.roku\.com`)
)

// Lineup is the channel list, in the order the app shows it within each shelf.
var Lineup = []Pick{
	{ID: "BBCEarth.uk", Name: "BBC Earth", Group: Nature, Hosts: hosts(amagi, tubi), Guide: "PlutoTV/us#656535fc2c46f30008870fae"},
	{ID: "WildEarth.za", Name: "WildEarth", Group: Nature, Hosts: hosts(amagi), Guide: "Plex/ca#647f8d22a2fc3fadb4721685-60d4edddb2fdec002c141135"},
	{ID: "LoveNature.ca", Name: "Love Nature", Group: Nature, Hosts: hosts(tubi), Guide: "PlutoTV/us#66df8a29b25d2b0008fc5fe0"},
	{ID: "WaterBear.ch", Name: "WaterBear", Group: Nature, Hosts: hosts(amagi), Guide: "SamsungTVPlus/gb#GBBC300003UQ"},
	{ID: "RealWild.uk", Name: "Real Wild", Group: Nature, Hosts: hosts(amagi), Guide: "SamsungTVPlus/gb#GBBB1000005IO"},
	{ID: "NatureTime.ca", Name: "NatureTime", Group: Nature, Hosts: hosts(amagi), Guide: "SamsungTVPlus/gb#GB2100004H5"},
	{ID: "LoveThePlanet.es", Name: "Love The Planet", Group: Nature, Hosts: hosts(amagi), Guide: "SamsungTVPlus/gb#GBBD500001F5"},
	{ID: "INWILD.nl", Name: "INWILD", Group: Nature, Hosts: hosts(amagi), Guide: "SamsungTVPlus/gb#GBBA220000751"},
	{ID: "TerraMaterWILD.de", Name: "Terra Mater WILD", Group: Nature, Hosts: samsung, Via: "SamsungTVPlus/gb#GB700006X7"},
	{ID: "MagellanTVWildest", Name: "MagellanTV Wildest", Group: Nature, Hosts: samsung, Via: "SamsungTVPlus/ca#CAAJ3400017AE"},
	{ID: "EvolutionEarth", Name: "Evolution Earth", Group: Nature, Hosts: samsung, Via: "SamsungTVPlus/gb#GB2700003KS"},
	{ID: "WildPlanet", Name: "Wild Planet", Group: Nature, Hosts: samsung, Via: "SamsungTVPlus/gb#GBBB5000002PL"},

	{ID: "HistoryHit.uk", Name: "History Hit", Group: Knowledge, Hosts: hosts(amagi), Guide: "Plex/ca#647f8d22a2fc3fadb4721685-5f74cf83ffbe690040689f50"},
	{ID: "Wonder.uk", Name: "Wonder", Group: Knowledge, Hosts: hosts(amagi), Guide: "Plex/ca#647f8d22a2fc3fadb4721685-5f74cf83ffbe690040689f4d"},
	{ID: "DocumentaryPlus.us", Name: "Documentary+", Group: Knowledge, Hosts: hosts(mediatailor), Guide: "Plex/ca#647f8d22a2fc3fadb4721685-614e286b2bac097ffd6fd6ab"},
	{ID: "AutenticHistory.de", Name: "Autentic History", Group: Knowledge, Hosts: hosts(wurl), Guide: "SamsungTVPlus/gb#GB3200005SO"},
	{ID: "InWonder.nl", Name: "InWonder", Group: Knowledge, Hosts: hosts(amagi), Guide: "SamsungTVPlus/us#USBA300023G8"},
	{ID: "CNAOriginals.sg", Name: "CNA Originals", Group: Knowledge, Hosts: hosts(amagi)},
	{ID: "WedoBigStories.ch", Name: "Wedo Big Stories", Group: Knowledge, Hosts: hosts(amagi)},
	{ID: "CNNOriginals.us", Name: "CNN Originals", Group: Knowledge, Hosts: hosts(amagi), Guide: "PlutoTV/us#66e0b4536ad04d0008fff4b2"},
	{ID: "BloombergOriginals.us", Name: "Bloomberg Originals", Group: Knowledge, Hosts: hosts(`(www\.)?bloomberg\.com`, tubi, wurl), Guide: "Plex/ca#647f8d22a2fc3fadb4721685-6598b92d3c32e5b40440d6c2"},
	{ID: "SpaceLivepoweredbysen.uk", Name: "Space Live", Group: Knowledge, Hosts: samsung, Via: "SamsungTVPlus/gb#GB3800007C5"},
	{ID: "NHKWorldJapan.jp", Name: "NHK World", Group: Knowledge, Hosts: hosts(`[a-z0-9-]+\.hls\.nhkworld\.jp`)},

	{ID: "TopGear.uk", Name: "Top Gear", Group: Travel, Hosts: hosts(tubi, amagi), Guide: "PlutoTV/us#636adc255bcf470007d6e0e2"},
	{ID: "Motorvision.de", Name: "Motorvision", Group: Travel, Hosts: hosts(`[a-z0-9.-]+\.otteravision\.com`)},
	{ID: "AdventureEarth.de", Name: "Adventure Earth", Group: Travel, Hosts: hosts(wurl, mediatailor), Guide: "Plex/ca#647f8d22a2fc3fadb4721685-6533e27abd43e1c8b1865154"},
	{ID: "AutenticTravel.de", Name: "Autentic Travel", Group: Travel, Hosts: hosts(wurl, mediatailor), Guide: "SamsungTVPlus/gb#GB3200006AZ"},
	{ID: "INTRAVEL.nl", Name: "INTRAVEL", Group: Travel, Hosts: hosts(amagi), Guide: "SamsungTVPlus/gb#GB400003BM"},
	{ID: "OutsideTV.us", Name: "Outside TV", Group: Travel, Hosts: hosts(amagi), Guide: "SamsungTVPlus/us#USAJ3504707A"},
	{ID: "RedBullTV.at", Name: "Red Bull TV", Group: Travel, Hosts: hosts(mediatailor, wurl), Guide: "Roku/all#c5e8a74546771de365652cd053f73351"},
	{ID: "DroneTV.us", Name: "DroneTV", Group: Travel, Hosts: hosts(wurl)},
	{ID: "PBSTravel.us", Name: "PBS Travel", Group: Travel, Hosts: samsung, Via: "SamsungTVPlus/ca#CA13000084U"},

	{ID: "SkyNews.uk", Name: "Sky News", Group: News, Hosts: samsung, Via: "SamsungTVPlus/de#DE3400001N1"},
	{ID: "BBCNews.uk", Name: "BBC News", Group: News, Hosts: hosts(`vs-hls-push-ww-live\.akamaized\.net`), Guide: "PlutoTV/us#65d92a8c8b24c80008e285c0"},
	{ID: "AlJazeera.qa", Name: "Al Jazeera English", Group: News, Hosts: hosts(`[a-z0-9-]+\.getaj\.net`), Guide: "SamsungTVPlus/gb#GB2300005ML"},
	{ID: "DW.de", Name: "DW", Group: News, Hosts: hosts(`dwamdstream\d+\.akamaized\.net`, amagi), Guide: "SamsungTVPlus/gb#GB1300001RX"},
	{ID: "France24.fr", Name: "France 24", Group: News, Hosts: hosts(`live\.france24\.com`, amagi), Guide: "Plex/ca#647f8d22a2fc3fadb4721685-678fe7959407a53556d3e8eb"},
	{ID: "EuronewsEnglish.fr", Name: "Euronews", Group: News, Hosts: hosts(`cdn-euronews\.akamaized\.net`), Guide: "Plex/au#697140a85d851f5e69414688-60089d90f682a3002c348299"},
	{ID: "ReutersTV.us", Name: "Reuters", Group: News, Hosts: hosts(amagi), Guide: "SamsungTVPlus/gb#GBBD4900001RG"},

	{ID: "FireplaceVibes", Name: "Fireplace", Group: Cosy, Hosts: samsung, Via: "SamsungTVPlus/gb#GB2200001N2"},
	{ID: "OceanVibes", Name: "Ocean", Group: Cosy, Hosts: samsung, Via: "SamsungTVPlus/gb#GB180001295"},
	{ID: "StingrayNaturescape.ca", Name: "Naturescape", Group: Cosy, Hosts: samsung, Via: "SamsungTVPlus/ca#CAAJ3400003T7"},
	{ID: "TheBobRossChannel.us", Name: "Bob Ross", Group: Cosy, Hosts: samsung, Via: "SamsungTVPlus/us#USBD700012OA"},
	{ID: "StingraySmoothJazz.ca", Name: "Smooth Jazz", Group: Cosy, Hosts: samsung, Via: "SamsungTVPlus/ca#CABD1200031NL"},
	{ID: "XITEJustChill", Name: "Just Chill", Group: Cosy, Hosts: samsung, Via: "SamsungTVPlus/ca#CABB2600004RZ"},

	{ID: "QelloConcertsbyStingray.ca", Name: "Qello Concerts", Group: Concerts, Hosts: samsung, Via: "SamsungTVPlus/ca#CA400004SM"},
	{ID: "StingrayDJAZZ.ca", Name: "Stingray DJAZZ", Group: Concerts, Hosts: samsung, Via: "SamsungTVPlus/ca#CA400002ZK"},
	{ID: "QwestTVJazzBeyond.fr", Name: "Qwest TV Jazz & Beyond", Group: Concerts, Hosts: hosts(amagi)},
	{ID: "StingrayClassica.ca", Name: "Stingray Classica", Group: Concerts, Hosts: samsung, Via: "SamsungTVPlus/ca#CA400005W4"},
}
