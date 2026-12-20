/**
 * Lighthouse API Types
 * The entry, feed and category shapes follow the Miniflux API (https://miniflux.app/docs/api.html).
 */

export interface User {
  id: string;
  /** Key for the resized-artwork address (lib/art); absent on a session saved without it. */
  art_key?: string;
  username: string;
  /** What the person is called in the app (Settings, People). Absent on a session saved without it. */
  name?: string;
  email?: string;
  /** owner, admin or member. Absent on a session saved without it: `is_admin` still tells. */
  role?: 'owner' | 'admin' | 'member';
  /** Yard's address when Yard manages the accounts on this server; '' otherwise. */
  yard_url?: string;
  is_admin: boolean;
  theme: string;
  language: string;
  timezone: string;
  entry_sorting_direction: 'asc' | 'desc';
  entry_sorting_order: 'published_at' | 'created_at' | 'category_title' | 'status';
  stylesheet: string;
  google_id: string;
  openid_connect_id: string;
  entries_per_page: number;
  keyboard_shortcuts: boolean;
  show_reading_time: boolean;
  entry_swipe: boolean;
  last_login_at: string | null;
}

export interface Category {
  id: string;
  title: string;
  user_id: string;
  hide_globally: boolean;
  /** Server folder order, 0-based. Optional so fixtures without it still type-check. */
  position?: number;
}

export type ContentFetchPolicy = 'rss_only' | 'on_demand' | 'always';

/** Where a feed's full text comes from: its own pages, or archive.today's newest snapshot first (Settings, Reading turns it on). */
export type ContentSource = 'site' | 'archive_today';

/** What a feed holds: stories, a podcast show, or a YouTube channel. Absent reads as articles. */
export type FeedKind = 'articles' | 'show' | 'channel';

export interface Feed {
  id: string;
  user_id: string;
  feed_url: string;
  site_url: string;
  title: string;
  source_type?: string;
  kind?: FeedKind;
  artwork_url?: string;
  /** The feed's own description (a channel's, from its page). */
  description?: string;
  checked_at: string;
  next_check_at: string;
  etag_header: string;
  last_modified_header: string;
  parsing_error_message: string;
  parsing_error_count: number;
  scraper_rules: string;
  /** One regex per line; stories whose title or URL match are never stored. */
  blocklist_rules?: string;
  keeplist_rules?: string;
  crawler: boolean;
  content_fetch_policy: ContentFetchPolicy;
  /** Absent reads as `site`. */
  content_source?: ContentSource;
  user_agent: string;
  /** Always empty from the API: secrets stay on the server. On PUT, a value replaces it, `null` clears it, empty keeps it. */
  cookie: string;
  /** True when the server sends a stored cookie with this feed's requests. */
  has_cookie?: boolean;
  username: string;
  /** Always empty from the API, like `cookie`. */
  password: string;
  /** True when the server signs in to this feed with a stored password. */
  has_password?: boolean;
  disabled: boolean;
  no_media_player: boolean;
  ignore_http_cache: boolean;
  allow_self_signed_certificates: boolean;
  fetch_via_proxy: boolean;
  hide_globally: boolean;
  /** When the current run of fetch errors began (UTC); null while the feed is healthy. */
  failing_since?: string | null;
  /** Date of the newest story, null when the feed has none. Only the feed list carries it. */
  last_entry_at?: string | null;
  /** Stories published in the last 30 days. Only the feed list carries it. */
  entries_30d?: number;
  category: Category;
  icon?: FeedIcon;
}

/** One feed found at an address by POST /v1/discover. */
export interface DiscoveredFeed {
  url: string;
  title: string;
  type: string;
  site_url?: string;
  /** The two newest headlines, newest first. */
  latest?: { title: string; published_at: string }[];
  /** Estimated posts per week. */
  per_week?: number;
}

export interface FeedIcon {
  feed_id: string;
  icon_id: string;
}

export interface Icon {
  id: string;
  data: string;
  mime_type: string;
}

/** Where the reader stopped in a story, on whichever device wrote last (handoff). `updated_at` is the server clock, in ms. */
export interface EntryProgress {
  entry_id: string;
  fraction: number;
  paragraph: number | null;
  device_id: string | null;
  device_name: string | null;
  updated_at: number;
  /** Media position in seconds (shows and videos). */
  seconds?: number | null;
  duration?: number | null;
}

/** Where an episode or video stands for the listener. NULL for stories. */
export type MediaState = 'new' | 'queued' | 'skipped' | 'library' | 'played' | 'held';

export interface MediaMeta {
  video_id?: string;
  chapters_url?: string;
  transcript_url?: string;
  transcript_type?: string;
  chapters?: { t: number; title: string }[];
  short?: boolean;
  live?: 'upcoming' | 'live' | null;
  left_out?: 'short' | 'live';
  /** The place in a followed playlist's feed. */
  pos?: number;
  /** The YouTube channel that published the video (a playlist holds other channels' videos). */
  channel_id?: string;
}

/** One line of an episode's transcript: `t` is -1 for a line without a time. */
export interface TranscriptSegment {
  t: number;
  end?: number;
  speaker?: string;
  text: string;
}

/** The listening position carried on an entry. */
export interface EntryMediaProgress {
  seconds: number | null;
  fraction: number;
  duration: number | null;
  updated_at: number;
}

export interface Entry {
  id: string;
  user_id: string;
  feed_id: string;
  status: 'unread' | 'read' | 'removed';
  hash: string;
  title: string;
  url: string;
  comments_url: string;
  published_at: string;
  created_at: string;
  changed_at: string;
  content: string;
  author: string;
  share_code: string;
  starred: boolean;
  reading_time: number;
  image_url?: string;
  download_failed?: boolean;
  enclosures: Enclosure[] | null;
  feed?: Feed;
  tags: string[];
  media_state?: MediaState | null;
  /** When the episode or video reached the library, in ms. */
  arrived_at?: number | null;
  /** Length in seconds; 0 when unknown. */
  duration?: number;
  media_meta?: MediaMeta;
  progress?: EntryMediaProgress | null;
  /** The story's summary, written by AI (Compass) for a long read; absent for other stories. */
  ai?: EntryAi;
  /** Other stories, from other feeds, that tell the same news (no machine text: a grouping by similarity). */
  also?: EntryAlso[];
}

/** A long read's summary, written by AI: three points (shown at the top of the story) and a one-line dek (not shown: the
 * server gives it to Compass as the story's line when it writes Today's editor's note). */
export interface EntryAi {
  dek: string;
  points: string[];
  /** The story's language as Compass read it. */
  lang: string;
  topics: string[];
  /** The model that wrote it, for the AI mark's sheet. */
  model: string;
}

export interface EntryAlso {
  id: string;
  feed_id: string;
  feed_title: string;
  title: string;
}

export type AiFeature = 'summary' | 'today' | 'voice' | 'related' | 'translate' | 'digest';

export interface AiVoice {
  id: string;
  name: string;
  lang: string;
  gender: string;
}

/** `GET /v1/ai`: which AI features may be used now and which stored machine text to show. */
export interface AiStatus {
  configured: boolean;
  /** Switched on by the admin and offered by Compass now. */
  can: Record<AiFeature, boolean>;
  /** Switched on and not hidden by this person: stored machine text shows (Compass up or not). */
  show: Record<AiFeature, boolean>;
  hidden: string[];
  languages: string[];
  /** The person's voice for each language Compass speaks ("en", "nl"). */
  voice_by_lang?: Record<string, string>;
  voices: AiVoice[];
  models: Record<string, string>;
  device?: string;
  admin?: { managed: boolean; url: string; token_set: boolean; switches: Record<AiFeature, boolean> };
}

/** A line of machine text and the stories it cites (ids chosen by the server, never by the model). */
export interface AiLine {
  text: string;
  ids: string[];
}

export interface AiTranslation {
  title: string;
  paragraphs: string[];
  from: string;
  to: string;
  model: string;
}

export interface AiDigest {
  lines: AiLine[];
  model: string;
  /** The stories the lines cite: their feed names the pills, a tap opens them. */
  stories: { id: string; title: string; feed: string }[];
}

export interface AiTestResult {
  ok: boolean;
  message?: string;
  status?: string;
  version?: string;
  device?: string;
  models?: Record<string, string>;
  loading?: boolean;
}

/** Compass's counters for one function or the total of a window (docs/api/ai.md, "AI use"; Compass's `GET /v1/usage`). Every field may be absent from an older Compass. */
export interface AiUsageCounters {
  requests?: number;
  ok?: number;
  errors?: number;
  cancelled?: number;
  rejected?: number;
  cached?: number;
  items?: number;
  tokens_in?: number;
  tokens_out?: number;
  /** Seconds holding a model slot. */
  compute_s?: number;
  latency?: { count?: number; mean_ms?: number; p50_ms?: number; p95_ms?: number; p99_ms?: number };
}

export interface AiUsageWindow {
  total?: AiUsageCounters;
  functions?: Record<string, AiUsageCounters>;
}

/** What Lighthouse asked of Compass in the last 24 hours and 7 days, as Compass counts it (`GET /v1/ai/usage`, admins). */
export interface AiUsage {
  app: string;
  windows: Partial<Record<'24h' | '7d', AiUsageWindow>>;
}

/** The person's library in numbers (`GET /v1/settings/stats`, `library`): Settings' statistics. */
export interface LibraryStats {
  feeds: number;
  shows: number;
  channels: number;
  failing: number;
  stories: number;
  unread: number;
  read_later: number;
  episodes: number;
  videos: number;
  up_next: number;
  books: number;
  books_bytes: number;
  books_finished: number;
  /** The stories the person's feeds brought on each of the last 14 days, oldest first, today last. */
  arrived: number[];
}

export interface ServerStats {
  database: { size_bytes: number; entry_count: number; feed_count: number };
  cache: { covers_bytes: number; total_bytes: number; speech_bytes?: number };
  /** Absent from an older server. */
  library?: LibraryStats;
}

export type QueueName = 'up_next' | 'watch_later';
export type QueueKind = 'episode' | 'story' | 'video';

export interface QueueItem {
  id: string;
  queue: QueueName;
  kind: QueueKind;
  entry_id: string | null;
  ref: string;
  title: string;
  position: number;
  added_at: number;
  entry: Entry | null;
}

export type Arrival = 'up_next' | 'new' | 'library';

/** One show's or channel's rules (feed_media). */
export interface FeedMediaRules {
  arrival: Arrival;
  play_order: 'newest' | 'oldest';
  speed: number;
  skip_intro: number;
  skip_outro: number;
  keep_downloads: 'none' | 'latest2' | 'queue';
  skip_sponsors: boolean;
  allow_shorts: boolean;
  position: number;
  /** Trim silence and voice boost for this show: '' follows Settings, Listen and Watch. */
  trim_silence?: '' | 'on' | 'off';
  voice_boost?: '' | 'on' | 'off';
}

export interface MediaSummary {
  listen: { new: number; up_next: number };
  watch: { new: number; watch_later: number; left_out: { shorts: number; live: number } };
  last_sweep: { id: string; at: number; count: number } | null;
}

/** One result of POST /v1/resolve: a feed an address leads to. */
export interface ResolveCandidate {
  feed_url: string;
  title: string;
  kind: FeedKind;
  site_url: string;
  artwork_url: string;
  description: string;
  per_week?: number;
  avg_minutes?: number;
  episodes?: number;
  subscribed_feed_id?: string | null;
}

export interface PodcastSearchResult {
  title: string;
  author: string;
  feed_url: string;
  artwork_url: string;
  genre: string;
  episodes: number;
  subscribed_feed_id?: string | null;
}

export interface SponsorSegment {
  start: number;
  end: number;
  category: string;
}

/** One top-level YouTube comment (GET /v1/youtube/:videoId/comments). */
export interface YouTubeComment {
  id: string;
  author: string;
  avatar_url: string;
  text: string;
  likes: number;
  published: string;
  reply_count: number;
  is_creator: boolean;
  pinned: boolean;
}

/** A page of top comments: `next` asks for the following page; `unavailable` when YouTube gave nothing. */
export interface YouTubeCommentsPage {
  comments: YouTubeComment[];
  next: string | null;
  sort: 'top';
  /** YouTube's own count as it writes it ("4.4K"), on the first page. */
  count?: string;
  unavailable?: boolean;
}

/** One size of a video's storyboard frames: sheets of cols × rows frames, one frame every interval_ms (GET /youtube/:id/storyboard). */
export interface StoryboardLevel {
  width: number;
  height: number;
  count: number;
  cols: number;
  rows: number;
  interval_ms: number;
  sheets: string[];
}

/** A video's storyboards, smallest frames first; `unavailable` when YouTube gave none. */
export interface Storyboard {
  levels: StoryboardLevel[];
  /** How long YouTube's "Includes paid promotion" notice shows over the start, in ms; absent when the video has none. */
  paid_promo_ms?: number;
  unavailable?: boolean;
}

/** One caption track of a video (GET /youtube/:id/captions); `auto` marks YouTube's automatic captions. */
export interface CaptionTrack {
  lang: string;
  name: string;
  auto: boolean;
}

/** One line of captions, in milliseconds (GET /youtube/:id/captions/:lang). */
export interface CaptionCue {
  s: number;
  e: number;
  t: string;
}

export interface Enclosure {
  id: string;
  user_id: string;
  entry_id: string;
  url: string;
  mime_type: string;
  size: number;
  media_progression: number;
}

export interface FeedCounters {
  reads: Record<string, number>;
  unreads: Record<string, number>;
}

export interface EntriesResponse {
  total: number;
  entries: Entry[];
}

/** A mute rule (Settings, Filters): a word, phrase or /regex/ that hides stories or marks them read. */
export interface MuteRule {
  id: string;
  pattern: string;
  scope: 'all' | 'folder' | 'feed' | 'channels';
  /** The folder or feed id; empty for all feeds. */
  scope_id: string;
  match: 'title' | 'text';
  action: 'hide' | 'read';
}

export type MuteRuleDraft = Pick<MuteRule, 'pattern' | 'scope' | 'match' | 'action'> & { scope_id?: string };

/** A saved view: a search kept under Views in the Feeds pane. `query` is the search as typed, tokens included. */
export interface SavedView {
  id: string;
  name: string;
  query: string;
  position: number;
}

export interface EntryQueryParams {
  status?: 'unread' | 'read' | 'removed';
  offset?: number;
  limit?: number;
  order?: 'id' | 'status' | 'published_at' | 'category_title' | 'created_at';
  direction?: 'asc' | 'desc';
  before?: number;
  after?: number;
  before_entry_id?: string;
  after_entry_id?: string;
  starred?: boolean;
  /** Only these entries (at most 500), sent as `entry_ids=1,2,3`. */
  entry_ids?: string[];
  search?: string;
  category_id?: string;
  /** One feed, on the all-entries route (a saved view). */
  feed_id?: string;
  /** Feed kinds, a comma list on the wire. Stories views pass 'articles'. */
  kind?: FeedKind | string;
  /** Media states, a comma list on the wire. */
  media_state?: MediaState | string;
}

export interface CreateFeedRequest {
  feed_url: string;
  kind?: FeedKind;
  media?: Partial<FeedMediaRules>;
  start?: 'none' | 'latest' | 'oldest';
  category_id?: string;
  crawler?: boolean;
  content_fetch_policy?: ContentFetchPolicy;
  user_agent?: string;
  username?: string;
  password?: string;
  scraper_rules?: string;
  blocklist_rules?: string;
  keeplist_rules?: string;
}

/** Response from POST /v1/feeds — Lighthouse returns only the feed ID */
export interface CreateFeedResponse {
  feed_id: string;
}

export interface UpdateEntryRequest {
  entry_ids: string[];
  status: 'read' | 'unread';
}

// ===========================================================================
// Books
// ===========================================================================

export interface Book {
  id: string;
  user_id: string;
  title: string;
  author: string;
  publisher: string;
  language: string;
  description: string;
  cover_path: string;
  epub_path: string;
  file_size: number;
  isbn: string;
  /** The series the book belongs to ("" for none) and its number in it (0 for none). */
  series?: string;
  series_index?: number;
  tags: string[];
  metadata: Record<string, string>;
  created_at: string;
  updated_at: string;
  /** Server-side reading progress, included with the list so a fresh
   * device/browser knows a book is finished without opening it first. */
  reading_progress?: BookProgress | null;
}

/** The fields PUT /v1/books/:id edits. */
export interface BookEdit {
  title?: string;
  author?: string;
  language?: string;
  series?: string;
  series_index?: number;
}

/** One of the reader's collections: GET /v1/book-collections. */
export interface BookCollection {
  id: string;
  name: string;
  book_ids: string[];
  created_at?: string;
}

/** GET /v1/dictionary/:lang/:word. */
export interface DictionaryEntry {
  word: string;
  language: string;
  parts: { part_of_speech: string; senses: { definition: string; example?: string }[] }[];
  url: string;
}

export interface BooksResponse {
  /** The whole library. */
  total: number;
  /** What the search found (the whole library without a search). */
  matched?: number;
  books: Book[];
}

export interface BookProgress {
  cfi: string;
  percentage: number;
  chapter: string;
  updated_at: string | null;
}

export interface BookHighlight {
  id: string;
  book_id: string;
  cfi_range: string;
  text: string;
  note: string;
  color: string;
  /** The chapter it was made in, as the reader named it; '' for older highlights until the reader fills it in. */
  chapter: string;
  created_at: string;
}

/** A passage kept in a story: GET/POST /v1/entries/:id/highlights. The anchor is the quoted `text` at `start`..`end` of the story's text, in the block `paragraph`. */
export interface EntryHighlight {
  id: string;
  entry_id: string;
  paragraph: number;
  start: number;
  end: number;
  text: string;
  note: string;
  color: string;
  created_at: string;
}

export type NewEntryHighlight = Pick<EntryHighlight, 'text' | 'start' | 'end' | 'paragraph'> & { note?: string; color?: string; id?: string; created_at?: string };

/** An EntryHighlight with its story, from GET /v1/highlights (the Commonplace). */
export interface StoryHighlight extends EntryHighlight {
  entry_title: string;
  entry_url: string;
  entry_author: string;
  feed_id: string;
  feed_title: string;
}

/** One bookmarked page of an EPUB: GET/POST /v1/books/:id/bookmarks. */
export interface BookBookmark {
  id: string;
  book_id: string;
  cfi: string;
  chapter: string;
  snippet: string;
  created_at: string;
}

/** GET /v1/feeds/:id/stats — what a feed's front page shows. */
export interface FeedStats {
  entries_30d: number;
  /** The average over the last 8 weeks. */
  per_week: number;
  last_entry_at: string | null;
  unread: number;
  newest_40: Array<{ id: string; status: 'unread' | 'read' | 'removed' | string }>;
  best_30d: Array<{
    id: string;
    title: string;
    reading_time: number;
    published_at: string;
    image_url: string;
    starred: boolean;
  }>;
}

/** One channel of the TV lineup (GET /v1/tv/channels). */
export interface TvChannel {
  /** iptv-org's channel id ("BBCEarth.uk"). */
  id: string;
  name: string;
  group: 'nature' | 'knowledge' | 'travel' | 'news' | 'cosy' | 'concerts';
  /** ISO 639-3: "eng" or "nld". */
  language: string;
  logo: string;
  /** The best stream's height ("1080p"), or empty. */
  quality: string;
  /** HLS playlists that answered the server's last check, the best first; the app moves on to the next when one fails. */
  streams: string[];
  /** Each stream's codecs as its playlist names them ("avc1.640029,mp4a.40.2"; empty when unnamed). */
  codecs?: string[];
}

export interface TvListing {
  channels: TvChannel[];
  /** Ms since the epoch. */
  checked_at: number;
}

/** One programme of the TV guide (GET /v1/tv/guide). Times are ms since the epoch. */
export interface TvProgramme {
  start: number;
  stop: number;
  title: string;
  subtitle?: string;
  description?: string;
  image?: string;
  category?: string;
  /** "S1 E2", when the guide says. */
  episode?: string;
}

export interface TvGuide {
  /** By channel id, in time order; a channel without a guide is missing. */
  programmes: Record<string, TvProgramme[]>;
  /** A channel's picture from its guide file, for channels without a logo of their own. */
  logos?: Record<string, string>;
  checked_at: number;
}

/** A video in YouTube's own search (Watch, Search YouTube). */
export interface YouTubeVideoResult {
  video_id: string;
  title: string;
  channel_id: string;
  channel_title: string;
  duration: number;
  published: string;
  views: string;
  thumbnail: string;
  live?: boolean;
}

/** A channel in YouTube's own search. */
export interface YouTubeChannelResult {
  channel_id: string;
  title: string;
  handle: string;
  avatar: string;
  subscribers: string;
  description: string;
  feed_url: string;
}

export interface YouTubeSearchResult {
  videos: YouTubeVideoResult[];
  channels: YouTubeChannelResult[];
  unavailable?: boolean;
}

/** One account on this server, as Settings, People shows it. */
export interface Person {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'admin' | 'member';
  enabled: boolean;
  /** Linked to a Yard person. */
  linked: boolean;
  last_login_at: string;
  created_at: string;
}

export interface PeopleList {
  people: Person[];
  /** Yard manages the accounts: the list is read-only. */
  managed: boolean;
  yard_url: string;
}
