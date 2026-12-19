/**
 * @file addModel.ts
 * @description The Add dialog's model with no React: which tab an alias opens, how a typed address reads (a subreddit or something to resolve), the words on a candidate (cadence, destination, button) and the mapping from the form state to the `createFeed` payload.
 * The dialog has a scope, the section it was opened from (Feeds, Listen or Watch). The scope orders the ways in (its own way first, then the OPML file, so both are in view without scrolling) and decides what an OPML import makes: articles in the file's folders, or shows or channels that only Listen or Watch list.
 * Used by: SubscribeDialog, AddPreview.
 */
import type { Arrival, ContentFetchPolicy, CreateFeedRequest, FeedKind, ResolveCandidate } from '@/types/api';

export type AddTab = 'link' | 'find' | 'opml';

/** What `openAddFeed(categoryId, tab)` may pass. The other names are aliases. */
export type AddTabName = AddTab | 'rss' | 'youtube' | 'reddit' | 'podcasts';

export function tabFor(name: AddTabName | undefined): AddTab {
  if (name === 'find' || name === 'podcasts') return 'find';
  if (name === 'opml') return 'opml';
  return 'link';
}

/** The ways in: what the Add dialog can take. Each shows its clay object; all but the book pick one of the three panes. */
export type WayId = 'website' | 'podcast' | 'youtube' | 'subreddit' | 'opml' | 'book';

export interface Way {
  id: WayId;
  name: string;
  line: string;
  /** The clay object on the card. */
  object: 'letterbox' | 'radio' | 'tv' | 'noticeboard' | 'letterCrate' | 'bookStack';
  /** The pane it opens; the book opens none, it chooses a file. */
  tab: AddTab | null;
  /** The address field's placeholder while this way is picked. */
  placeholder?: string;
}

export const WAYS: readonly Way[] = [
  { id: 'website', name: 'A website', line: 'A blog, a newspaper or its feed', object: 'letterbox', tab: 'link', placeholder: 'A site, a feed, a podcast or a YouTube channel' },
  { id: 'podcast', name: 'A podcast', line: 'Find a show, or paste its link', object: 'radio', tab: 'find' },
  { id: 'youtube', name: 'A YouTube channel', line: 'Or a playlist; new videos land in Watch', object: 'tv', tab: 'link', placeholder: 'Paste a YouTube channel, playlist or video link' },
  { id: 'subreddit', name: 'A subreddit', line: 'r/name, with its discussion', object: 'noticeboard', tab: 'link', placeholder: 'r/name' },
  { id: 'opml', name: 'Your OPML file', line: 'Bring your feeds from another reader', object: 'letterCrate', tab: 'opml' },
  { id: 'book', name: 'A book', line: 'Upload an EPUB to Books', object: 'bookStack', tab: null },
];

/** The section the dialog was opened from. */
export type AddScope = 'feeds' | 'listen' | 'watch';

/** Listen and Watch are their own scopes; every other view (Today, the reader, Feeds, Read later) adds feeds. */
export function scopeFor(mediaType: string | undefined): AddScope {
  return mediaType === 'listen' ? 'listen' : mediaType === 'watch' ? 'watch' : 'feeds';
}

/** The scope's own way: the card that comes first and is picked when the dialog opens plainly. */
const OWN_WAY: Record<AddScope, WayId> = { feeds: 'website', listen: 'podcast', watch: 'youtube' };

/** What an OPML import makes in each scope. */
export const OPML_KIND: Record<AddScope, FeedKind> = { feeds: 'articles', listen: 'show', watch: 'channel' };

/** The OPML card's line and the words around its pane, by scope. */
export const OPML_COPY: Record<AddScope, { line: string; footer: string; arrive: string }> = {
  feeds: {
    line: 'Bring your feeds from another reader',
    footer: 'Folders in the file become folders here.',
    arrive: 'Their items arrive over the next few minutes. Find them under Feeds, Listen and Watch.',
  },
  listen: {
    line: 'Bring your shows from another podcast app',
    footer: 'Every feed in the file becomes a show in Listen.',
    arrive: 'Their episodes arrive over the next few minutes. Find them under Shows.',
  },
  watch: {
    line: 'Bring your channels from another app',
    footer: 'Every feed in the file becomes a channel in Watch.',
    arrive: 'Their videos arrive over the next few minutes. Find them under Channels.',
  },
};

/** The way an alias opens on; a plain open ('link' or nothing) picks the scope's own way. */
export function wayFor(name: AddTabName | undefined, scope: AddScope = 'feeds'): WayId {
  if (name === 'youtube') return 'youtube';
  if (name === 'reddit') return 'subreddit';
  if (name === 'find' || name === 'podcasts') return 'podcast';
  if (name === 'opml') return 'opml';
  if (name === 'rss') return 'website';
  return OWN_WAY[scope];
}

/** The pane a way opens (the book opens none: the link pane stays). */
export function tabOfWay(id: WayId): AddTab {
  return WAYS.find((w) => w.id === id)?.tab ?? 'link';
}

/** The ways on offer, in the scope's order: its own way, the OPML file, then the rest; the book only where Books is on. */
export function waysFor(booksOn: boolean, scope: AddScope = 'feeds'): readonly Way[] {
  const first: WayId[] = [OWN_WAY[scope], 'opml'];
  const rank = (w: Way) => (first.includes(w.id) ? first.indexOf(w.id) : first.length);
  return [...WAYS]
    .sort((a, b) => rank(a) - rank(b))
    .filter((w) => booksOn || w.id !== 'book')
    .map((w) => (w.id === 'opml' ? { ...w, line: OPML_COPY[scope].line } : w));
}

/** A subreddit typed as `r/name`, `/r/name` or a reddit.com address; null for anything else. */
export function parseSubreddit(input: string): string | null {
  const v = input.trim();
  const m = /^(?:(?:https?:\/\/)?(?:www\.|old\.|new\.)?reddit\.com)?\/?r\/([A-Za-z0-9_]{2,21})(?:[/?#].*)?$/i.exec(v);
  return m ? m[1] : null;
}

/** Looks like something worth asking the server about: a host with a dot, an @handle or a subreddit. */
export function worthResolving(value: string): boolean {
  const v = value.trim();
  if (parseSubreddit(v)) return true;
  return v.length >= 4 && (/^@[\w.-]+$/.test(v) || /\.[a-z]{2,}/i.test(v));
}

export function isAppleLink(input: string): boolean {
  return /^(?:https?:\/\/)?podcasts\.apple\.com(?:[/?#]|$)/i.test(input.trim());
}

/** The candidate for a subreddit, made here (the existing Reddit path: a feed of articles). */
export function subredditCandidate(name: string, feedUrl: string): ResolveCandidate {
  return {
    feed_url: feedUrl,
    title: `r/${name}`,
    kind: 'articles',
    site_url: `https://www.reddit.com/r/${name}/`,
    artwork_url: '',
    description: 'Posts from this subreddit.',
  };
}

export const KIND_LABEL: Record<FeedKind, string> = { articles: 'Articles', show: 'Show', channel: 'Channel' };

/** The Find a show result as a candidate, so it opens the same preview. */
export function candidateFromSearch(r: {
  title: string;
  author: string;
  feed_url: string;
  artwork_url: string;
  genre: string;
  episodes: number;
  subscribed_feed_id?: string | null;
}): ResolveCandidate {
  return {
    feed_url: r.feed_url,
    title: r.title,
    kind: 'show',
    site_url: '',
    artwork_url: r.artwork_url,
    description: [r.author, r.genre].filter(Boolean).join(' · '),
    episodes: r.episodes,
    subscribed_feed_id: r.subscribed_feed_id ?? null,
  };
}

/** "About 2 videos a week", from the feed's dates; null when it could not say. */
export function cadenceText(perWeek: number | undefined, kind: FeedKind): string | null {
  if (!perWeek || perWeek <= 0) return null;
  const noun = kind === 'channel' ? 'video' : kind === 'show' ? 'episode' : 'story';
  const plural = kind === 'articles' ? 'stories' : `${noun}s`;
  if (perWeek < 1) return perWeek >= 0.5 ? `About one ${noun} every two weeks` : `Less than one ${noun} a week`;
  const n = Math.round(perWeek);
  if (n >= 14) {
    const day = Math.round(n / 7);
    return `About ${day} ${day === 1 ? noun : plural} a day`;
  }
  return `About ${n} ${n === 1 ? noun : plural} a week`;
}

/** The facts line under a candidate's description: cadence, length, count. */
export function factsLine(c: ResolveCandidate): string {
  const parts: string[] = [];
  const cadence = cadenceText(c.per_week, c.kind);
  if (cadence) parts.push(cadence);
  if (c.kind === 'show' && c.avg_minutes && c.avg_minutes > 0) parts.push(`about ${Math.round(c.avg_minutes)} min`);
  if (c.kind === 'show' && c.episodes && c.episodes > 0) parts.push(`${c.episodes} ${c.episodes === 1 ? 'episode' : 'episodes'}`);
  if (c.kind === 'channel') parts.push('Shorts left out');
  return parts.join(' · ');
}

export interface ArrivalOption {
  value: Arrival;
  label: string;
}

/** Up next for shows, Watch later for channels (the queue behind `up_next`). */
export function arrivalOptions(kind: FeedKind): ArrivalOption[] {
  return [
    { value: 'up_next', label: kind === 'channel' ? 'Watch later' : 'Up next' },
    { value: 'new', label: 'New' },
    { value: 'library', label: 'Library' },
  ];
}

export function arrivalLabel(kind: FeedKind, arrival: Arrival): string {
  return arrivalOptions(kind).find((o) => o.value === arrival)?.label ?? 'New';
}

export interface AddForm {
  arrival: Arrival;
  /** Show only: put the latest episode in Up next. */
  latest: boolean;
  /** Show only: a serial, from episode 1 and oldest first. */
  serial: boolean;
  folderId: string | null;
  policy: ContentFetchPolicy;
}

/** Only one of the two start choices can be on: turning one on turns the other off. */
export function toggleStart(form: AddForm, which: 'latest' | 'serial'): AddForm {
  return which === 'latest' ? { ...form, latest: !form.latest, serial: false } : { ...form, serial: !form.serial, latest: false };
}

/** The `createFeed` request for one candidate and the form. `folderId` is the folder an article goes into. */
export function buildCreatePayload(c: ResolveCandidate, form: AddForm, folderId: string | null = form.folderId): CreateFeedRequest {
  if (c.kind === 'articles') {
    return {
      feed_url: c.feed_url,
      kind: 'articles',
      ...(folderId != null ? { category_id: folderId } : {}),
      content_fetch_policy: form.policy,
    };
  }
  if (c.kind === 'channel') {
    return { feed_url: c.feed_url, kind: 'channel', media: { arrival: form.arrival }, start: 'none' };
  }
  return {
    feed_url: c.feed_url,
    kind: 'show',
    media: { arrival: form.arrival, ...(form.serial ? { play_order: 'oldest' as const } : {}) },
    start: form.serial ? 'oldest' : form.latest ? 'latest' : 'none',
  };
}

/** The primary button's words for what will be added. */
export function primaryLabel(chosen: ResolveCandidate[]): string {
  if (chosen.length === 0) return 'Add';
  if (chosen.length > 1) return `Add ${chosen.length}`;
  const [c] = chosen;
  if (c.kind === 'show') return 'Add to Listen';
  if (c.kind === 'channel') return 'Add to Watch';
  return `Follow ${c.title}`;
}

/** Where a candidate's new items land, for the checklist: "folder Tech", "Up next", "New". */
export function destinationText(c: ResolveCandidate, form: AddForm, folderTitle: string): string {
  if (c.kind === 'articles') return folderTitle ? `folder ${folderTitle}` : 'a folder';
  return arrivalLabel(c.kind, form.arrival);
}

/** The one show or channel in what was added, to offer opening it; null when there is not exactly one. */
export function openable(added: Array<{ candidate: ResolveCandidate; feedId: string }>): { kind: 'show' | 'channel'; feedId: string; title: string } | null {
  const media = added.filter((a) => a.candidate.kind !== 'articles');
  if (media.length !== 1) return null;
  const { candidate, feedId } = media[0];
  return { kind: candidate.kind as 'show' | 'channel', feedId, title: candidate.title };
}
