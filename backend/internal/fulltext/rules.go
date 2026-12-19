// @file rules.go
// @description The data the extractor works from: per-site CSS rules, consent cookies and referers, the selectors stripped before extraction, and the standfirst selectors. Kept as plain tables so a site fix is a one-line change.
// Used by: extract.go (rules, noise, dek), fetch.go (cookies, referers).
//
// The per-site rules are based on Miniflux's scraper rules,
// https://github.com/miniflux/v2/blob/main/internal/reader/scraper/rules.go (Apache License 2.0, Copyright The
// Miniflux Authors; miniflux-LICENSE.txt), changed for this extractor; the additions after the Miniflux list (Dutch news sites, The Atlantic, Wired, The Verge, NatGeo) are
// Lighthouse's own.
package fulltext

// predefinedRules maps a domain (without "www.") to the CSS selectors that hold its article, comma separated and
// tried in order.
var predefinedRules = map[string]string{
	"arstechnica.com":      `div.post-content`,
	"bbc.co.uk":            `div.vxp-column--single, div.story-body__inner, ul.gallery-images__list`,
	"bleepingcomputer.com": `.articleBody`,
	"blog.cloudflare.com":  `div.post-content`,
	"cbc.ca":               `.story-content`,
	"darkreading.com":      `div.ArticleBase-Body`,
	"developpez.com":       `div[itemprop=articleBody]`,
	"dilbert.com":          `span.comic-title-name, img.img-comic`,
	"explosm.net":          `div#comic`,
	"financialsamurai.com": `article`,
	"francetvinfo.fr":      `.text`,
	"github.com":           `article.entry-content`,
	"heise.de":             `header .article-content__lead, header .article-image, div.article-layout__content.article-content`,
	"igen.fr":              `section.corps`,
	"ikiwiki.iki.fi":       `.page.group`,
	"ilpost.it":            `.entry-content`,
	"ing.dk":               `section.body`,
	"lapresse.ca":          `.amorce, .entry`,
	"lemonde.fr":           `article`,
	"lepoint.fr":           `.art-text`,
	"lesjoiesducode.fr":    `.blog-post-content img`,
	"lesnumeriques.com":    `.text`,
	"linux.com":            `div.content, div[property]`,
	"mac4ever.com":         `div[itemprop=articleBody]`,
	"monwindows.com":       `.blog-post-body`,
	"npr.org":              `#storytext`,
	"oneindia.com":         `.io-article-body`,
	"opensource.com":       `div[property]`,
	"openingsource.org":    `article.suxing-popup-gallery`,
	"osnews.com":           `div.newscontent1`,
	"phoronix.com":         `div.content`,
	"pitchfork.com":        `#main-content`,
	"pseudo-sciences.org":  `#art_main`,
	"quantamagazine.org":   `.outer--content, figure, script`,
	"raywenderlich.com":    `article`,
	"royalroad.com":        `.author-note-portlet,.chapter-content`,
	"slate.fr":             `.field-items`,
	"smbc-comics.com":      `div#cc-comicbody, div#aftercomic`,
	"swordscomic.com":      `img#comic-image, div#info-frame.tab-content-area`,
	"techcrunch.com":       `div.entry-content`,
	"theoatmeal.com":       `div#comic`,
	// The Atlantic's Next.js rewrite uses hashed CSS-module class names that
	// rotate on every deploy; the data-flatplan-* attributes are stable.
	"theatlantic.com": `section[data-flatplan-body]`,
	"theregister.com": `#top-col-story h2, #body`,
	// Wired (Condé Nast) uses CSS-in-JS randomised class names that rotate on deploy;
	// data-testid attributes are stable. BodyWrapper targets the actual article prose.
	"theverge.com":       `h2.inline:nth-child(2),h2.duet--article--dangerously-set-cms-markup,figure.w-full,div.duet--article--article-body-component`,
	"wired.com":          `[data-testid="BodyWrapper"]`,
	"wired.co.uk":        `[data-testid="BodyWrapper"]`,
	"turnoff.us":         `article.post-content`,
	"universfreebox.com": `#corps_corps`,
	"version2.dk":        `section.body`,
	"vnexpress.net":      `.detail-new p.description, article.fck_detail`,
	"wdwnt.com":          `div.entry-content`,
	"webtoons.com":       `.viewer_img,p.author_text`,
	"zeit.de":            `.summary, .article-body`,
	"zdnet.com":          `div.storyBody`,
	// Additional Dutch news sites
	"tweakers.net":           `.articleContent`,
	"nos.nl":                 `.article-body__content, [data-article-content], .contentBody`,
	"nu.nl":                  `.block-content .block-wrapper`,
	"rtlnieuws.nl":           `.article__body`,
	"ad.nl":                  `article .article__body`,
	"telegraaf.nl":           `section.ArticleBodyBlocks`,
	"volkskrant.nl":          `article .article__body`,
	"nrc.nl":                 `.article__content`,
	"trouw.nl":               `article .article__body`,
	"nationalgeographic.com": `[data-testid="prism-article-body"]`,
	"nationalgeographic.org": `[data-testid="prism-article-body"]`}

// siteCookie answers a site's cookie notice, so the server gets the page instead of the notice. The first entry whose domain the host contains wins,
// so the order is part of the data.
type siteCookie struct{ domain, cookie string }

var siteCookies = []siteCookie{
	{"tweakers.net", "TNet-Consent=YES; tweakers_cookies_v2=1"},
	{"ad.nl", "didomi_token=yes"},
	{"telegraaf.nl", "didomi_token=yes"},
	{"volkskrant.nl", "didomi_token=yes"},
	// nrc.nl uses subscriber session auth, see subscriberCookies in fetch.go.
	{"nu.nl", "nmt_closed_cookiebar=1"},
	{"nos.nl", "npo_cc=30"},
	{"trouw.nl", "didomi_token=yes"},
	{"rtlnieuws.nl", "didomi_token=yes"},
	{"theguardian.com", "GU_TK=1"},
}

// siteReferers are the Referer headers some sites expect.
var siteReferers = []siteCookie{
	{"tweakers.net", "https://tweakers.net/"},
	{"arstechnica.com", "https://arstechnica.com/"},
}

// removeSelectors are stripped from the page before the selector rules run, so a rule's innerHTML is free of
// related-content blocks, share widgets and paywall chrome that live inside the article container. Readability
// runs on a separate, untouched parse: it needs nav, header and footer to score blocks.
var removeSelectors = []string{
	`script`, `style`, `noscript`, `iframe[src*="ads"]`,
	`nav`, `footer`, `header:not(article header)`,
	`.sidebar`, `.comment`, `.comments`, `.social-share`, `.share-buttons`,
	`.related-articles`, `.related-posts`, `.recommended`,
	`.newsletter-signup`, `.newsletter`, `.subscribe`,
	`.popup`, `.modal`, `.overlay`,
	`.cookie-banner`, `.cookie-consent`, `.consent-banner`,
	`.advertisement`, `.ad-container`, `.ad-slot`, `.ad-wrapper`,
	`.promo`, `.sponsored`,
	`.menu`, `.navigation`,
	`[role="complementary"]`, `[role="navigation"]`,
	`[aria-label="advertisement"]`,
	// Accessibility skip-links (WordPress and other CMS frameworks)
	`.skip-link`, `.screen-reader-text`, `[class*="skip-link"]`, `[class*="screen-reader"]`,
	`a[href="#content"]`, `a[href="#main"]`, `a[href="#main-content"]`,
	// Third-party social sharing widgets
	`[class*="sharedaddy"]`, `[id*="sharedaddy"]`, // Jetpack (WordPress.com)
	`[class*="addthis"]`, `[id*="addthis"]`, // AddThis
	`[class*="addtoany"]`, `[id*="addtoany"]`, // AddToAny
	`[class*="shareaholic"]`,                        // Shareaholic
	`[class*="share-this"]`, `[class*="sharethis"]`, // ShareThis
	`[class*="social-sharing"]`, `[class*="post-sharing"]`, `[class*="entry-share"]`,
	`#gateway-content`, `#standalone-footer`,
	`[data-testid="meter-paywall"]`, `[data-testid="paywall"]`,
	`[data-testid="RegGate"]`, `[data-testid="gateway"]`,
	`[class*="Paywall"]`, `[class*="paywall"]`,
	`[class*="Gateway"]`, `[class*="gateway"]`,
	// Wired (Condé Nast) – article header contains duplicate title/byline/hero image,
	// action bar has save/share buttons, and paywall inline barriers should all go
	`[data-testid="SplitScreenContentHeaderWrapper"]`,
	`[data-testid="ContentHeaderWrapper"]`,
	`[data-testid="action-bar-wrapper"]`,
	`[data-testid*="PaywallInline"]`,
	`[data-testid*="PaywallBarrier"]`,
	// Wired mid-article ad + promo slots injected as empty divs (JS fills them client-side)
	`[role="presentation"][aria-hidden="true"]`,
	// NRC.nl Bison design-system web components
	`dmt-icon`,
	`dmt-util-bar`,
	`dmt-share-widget`,
	`dmt-inline-article-widget`,
	`[data-testid="photoviewer-children-figure"] > span`,
	// NatGeo – expand-image buttons and related chrome inside article figures
	`[data-testid="prism-ImageViewer_ExpandButton"]`,
	`[data-testid="prism-editors-note"]`,
	`[data-testid="prism-tags"]`,
	`[data-testid="prism-share"]`,
	// NatGeo – "You May Also Like" related-content blocks
	`[data-testid="prism-card-grid"]`,
	`[data-testid="prism-collection"]`,
	// Generic "load more" / pagination controls
	`[class*="load-more"]`, `[id*="load-more"]`,
	`[class*="loadmore"]`, `[id*="loadmore"]`,
	// Print / reading-progress chrome
	`[class*="progress-bar"]`, `[id*="progress-bar"]`,
	`[class*="reading-progress"]`,
	// Ars Technica gallery navigation chrome
	// Block-pixel SVG arrows that Ars uses as left/right gallery toggles;
	// without Tailwind CSS they render as large block-level SVG elements.
	`.ars-gallery-caption-arrow`,
	// Ars Technica has separate mobile/desktop caption copies using Tailwind
	// responsive classes (md:hidden = mobile-only). Strip the mobile copy to
	// prevent duplicate caption text when Tailwind CSS is not applied.
	`.ars-gallery-caption`,
}

// dekSelectors are tried in order for an article standfirst; the first with a text of 16 to 499 characters wins.
var dekSelectors = []string{
	// Wired / Condé Nast: data-testid is stable even when class names rotate.
	`[data-testid*="Dek"]`, `[data-testid*="dek"]`,
	// New York Times: article-summary holds the standfirst.
	`[data-testid="article-summary"]`, `[data-testid="article-header-summary"]`,
	// Generic semantic names used by many CMSes.
	`.article-standfirst`, `.standfirst`,
	`.article-dek`, `.article-deck`, `.dek`, `.deck`,
	`.article-summary`, `.article-subtitle`, `.article-intro`,
	`.entry-summary`, `.intro`, `.lead`,
	`[itemprop="description"]`,
}

// fallbackSelectors are the broad containers tried when neither a rule nor Readability found an article.
var fallbackSelectors = []string{
	`.post-content`, `.entry-content`, `.article-body`, `.story-body`,
	`article`, `main`, `[role="main"]`, `#content`,
}

// consentDomains are consent and privacy gates a redirect must not be followed to: the page behind them is lost
// once the gate is followed. Entries without a dot (privacy-gate) are matched as substrings of the whole URL.
var consentDomains = []string{
	"myprivacy.dpgmedia.nl",
	"consent.google.com",
	"consent.youtube.com",
	"consent.google.nl",
	"privacy-gate",
	"cookie-consent",
	"cookiewall",
	"consentmanager.net",
	"cdn.privacy-mgmt.com",
	"sourcepoint.theguardian.com",
	"accounts.google.com/consent",
}

// consentWallSites show a consent wall to browser agents; for them the bot agent is used straight away (the
// sites serve crawlers without it); the cookie alone is not enough, because the server checks the agent first.
var consentWallSites = []string{
	"tweakers.net",
	// Other DPG Media sites.
	"ad.nl",
	"volkskrant.nl",
	"trouw.nl",
}
