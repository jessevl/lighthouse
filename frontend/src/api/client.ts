/**
 * Lighthouse API Client
 * Handles all communication with the Lighthouse backend
 * Every request carries the PocketBase sign-in token as a Bearer header (api/session renews it).
 * API base can be same-origin or a user-configured backend endpoint.
 */

import { nameUnresolvedFeeds } from '@/lib/feed-name';
import type {
  AiDigest,
  AiStatus,
  AiTestResult,
  AiTranslation,
  Arrival,
  PeopleList,
  Person,
  ContentFetchPolicy,
  User,
  Category,
  Feed,
  Entry,
  Icon,
  FeedCounters,
  FeedStats,
  EntriesResponse,
  EntryQueryParams,
  CreateFeedRequest,
  CreateFeedResponse,
  UpdateEntryRequest,
  EntryProgress,
  FeedKind,
  FeedMediaRules,
  MediaState,
  MediaSummary,
  PodcastSearchResult,
  QueueItem,
  QueueKind,
  QueueName,
  ResolveCandidate,
  SponsorSegment,
  YouTubeCommentsPage,
  Storyboard,
  CaptionTrack,
  CaptionCue,
  MediaMeta,
  MuteRule,
  MuteRuleDraft,
  YouTubeSearchResult,
  YouTubeVideoResult,
  SavedView,
  TranscriptSegment,
} from '@/types/api';
import { buildApiUrl, buildBackendUrl } from './base-url';
import type { IssueInfo, ServerEdition, TodayAnswer } from '@/lib/edition/types';

/** A Today answer and the ETag to re-check it with. */
export interface TodayResult {
  answer: TodayAnswer;
  etag: string | null;
}
import { authHeader, authedFetch, clearToken, freshAuthHeader, getToken, setToken as setSessionToken } from './session';

/** The server's settings, grouped by section (retention, feeds, ...); each group is read by key. */
export type ServerSettingsBlob = Record<string, Record<string, unknown> | undefined>;

class ApiClient {
  /**
   * Keep the sign-in token. The token alone is stored (api/session); the password is never held after sign-in.
   */
  setToken(token: string, keepSignedIn?: boolean) {
    setSessionToken(token, keepSignedIn);
  }

  /**
   * Check if client is authenticated
   */
  isAuthenticated(): boolean {
    return getToken() !== null;
  }

  /**
   * Forget the token (sign-out)
   */
  clearCredentials() {
    clearToken();
  }

  /**
   * Bearer header value for the current token (no renewal; see getFreshAuthHeader)
   */
  getAuthHeader(): string {
    return authHeader();
  }

  /**
   * Bearer header value after renewing a token that is about to expire, for code that hands the header on
   */
  getFreshAuthHeader(): Promise<string> {
    return freshAuthHeader();
  }

  /**
   * fetch with the token: renews an expiring token, and on a 401 renews once and sends again
   */
  authedFetch(url: string, init: RequestInit = {}): Promise<Response> {
    return authedFetch(url, init);
  }

  /**
   * Make authenticated request to the API
   */
  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const url = buildApiUrl(endpoint);
    const headers: HeadersInit = {
      ...(options.body === undefined || options.body === null ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    };

    const response = await authedFetch(url, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API Error ${response.status}: ${error}`);
    }

    // Handle empty responses
    const text = await response.text();
    if (!text) return {} as T;
    
    return nameUnresolvedFeeds(JSON.parse(text));
  }

  /** The other suite apps for the rail's app switcher (`GET /api/suite/apps`, signed-in people only). */
  async getSuiteApps(): Promise<unknown> {
    const response = await authedFetch(buildBackendUrl('/api/suite/apps'));
    if (!response.ok) throw new Error(`API Error ${response.status}`);
    return response.json();
  }

  // ==================== User ====================

  async getCurrentUser(): Promise<User> {
    return this.request<User>('/me');
  }

  // ==================== Categories ====================

  async getCategories(): Promise<Category[]> {
    return this.request<Category[]>('/categories');
  }

  async createCategory(title: string): Promise<Category> {
    return this.request<Category>('/categories', {
      method: 'POST',
      body: JSON.stringify({ title }),
    });
  }

  async updateCategory(id: string, data: { title?: string; hide_globally?: boolean }): Promise<Category> {
    return this.request<Category>(`/categories/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async reorderCategories(ids: string[]): Promise<Category[]> {
    return this.request<Category[]>('/categories/order', {
      method: 'PUT',
      body: JSON.stringify({ ids }),
    });
  }

  async deleteCategory(id: string): Promise<void> {
    await this.request<void>(`/categories/${id}`, {
      method: 'DELETE',
    });
  }

  async markCategoryAsRead(id: string): Promise<void> {
    await this.request<void>(`/categories/${id}/mark-all-as-read`, {
      method: 'PUT',
    });
  }

  // ==================== Feeds ====================

  async getFeeds(): Promise<Feed[]> {
    return this.request<Feed[]>('/feeds');
  }

  async getFeed(id: string): Promise<Feed> {
    return this.request<Feed>(`/feeds/${id}`);
  }

  async getFeedStats(id: string): Promise<FeedStats> {
    return this.request<FeedStats>(`/feeds/${id}/stats`);
  }

  async createFeed(data: CreateFeedRequest): Promise<CreateFeedResponse> {
    return this.request<CreateFeedResponse>('/feeds', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateFeed(id: string, data: Partial<Feed> & { category_id?: string }): Promise<Feed> {
    return this.request<Feed>(`/feeds/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteFeed(id: string): Promise<void> {
    await this.request<void>(`/feeds/${id}`, {
      method: 'DELETE',
    });
  }

  async refreshFeed(id: string): Promise<void> {
    await this.request<void>(`/feeds/${id}/refresh`, {
      method: 'PUT',
    });
  }

  async refreshAllFeeds(): Promise<void> {
    await this.request<void>('/feeds/refresh', {
      method: 'PUT',
    });
  }

  async getFeedCounters(): Promise<FeedCounters> {
    return this.request<FeedCounters>('/feeds/counters');
  }

  async markFeedAsRead(id: string): Promise<void> {
    await this.request<void>(`/feeds/${id}/mark-all-as-read`, {
      method: 'PUT',
    });
  }

  async discoverFeeds(url: string, signal?: AbortSignal): Promise<import('@/types/api').DiscoveredFeed[]> {
    return this.request<import('@/types/api').DiscoveredFeed[]>('/discover', {
      method: 'POST',
      body: JSON.stringify({ url }),
      signal,
    });
  }

  // ==================== Feed Icons ====================

  async getFeedIcon(feedId: string): Promise<Icon> {
    return this.request<Icon>(`/feeds/${feedId}/icon`);
  }

  async getIcon(iconId: string): Promise<Icon> {
    return this.request<Icon>(`/icons/${iconId}`);
  }

  // ==================== Entries ====================

  async getEntries(params: EntryQueryParams = {}, signal?: AbortSignal): Promise<EntriesResponse> {
    const searchParams = new URLSearchParams();
    
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) {
        searchParams.append(key, String(value));
      }
    });

    const query = searchParams.toString();
    const endpoint = query ? `/entries?${query}` : '/entries';

    return this.request<EntriesResponse>(endpoint, { signal });
  }

  async getFeedEntries(
    feedId: string,
    params: EntryQueryParams = {}
  ): Promise<EntriesResponse> {
    const searchParams = new URLSearchParams();
    
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) {
        searchParams.append(key, String(value));
      }
    });

    const query = searchParams.toString();
    const endpoint = query 
      ? `/feeds/${feedId}/entries?${query}` 
      : `/feeds/${feedId}/entries`;
    
    return this.request<EntriesResponse>(endpoint);
  }

  async getCategoryEntries(
    categoryId: string,
    params: EntryQueryParams = {}
  ): Promise<EntriesResponse> {
    const searchParams = new URLSearchParams();
    
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) {
        searchParams.append(key, String(value));
      }
    });

    const query = searchParams.toString();
    const endpoint = query 
      ? `/categories/${categoryId}/entries?${query}` 
      : `/categories/${categoryId}/entries`;
    
    return this.request<EntriesResponse>(endpoint);
  }

  /** YouTube's own search through the server (no key, cached, fails soft). */
  async searchYouTube(q: string, signal?: AbortSignal): Promise<YouTubeSearchResult> {
    return this.request<YouTubeSearchResult>(`/youtube/search?q=${encodeURIComponent(q)}`, { signal });
  }

  /** A YouTube channel's picture by id (cached by the server; empty when it could not be read). */
  async getYouTubeAvatar(channelId: string): Promise<{ avatar: string }> {
    return this.request<{ avatar: string }>(`/youtube-avatar/${encodeURIComponent(channelId)}`);
  }

  /** Stores a searched video under a quiet source so it plays and keeps its place without following anything. */
  async openYouTubeVideo(v: YouTubeVideoResult, avatar?: string): Promise<Entry> {
    return this.request<Entry>('/youtube/open', {
      method: 'POST',
      body: JSON.stringify({ video_id: v.video_id, title: v.title, channel_id: v.channel_id, channel_title: v.channel_title, thumbnail: v.thumbnail, duration: v.duration, avatar }),
    });
  }

  async getEntry(id: string): Promise<Entry> {
    return this.request<Entry>(`/entries/${id}`);
  }

  /** Handoff: where this device stopped in a story. `keepalive` lets the last one leave with the page. */
  async putEntryProgress(
    id: string,
    body: { fraction: number; paragraph?: number | null; device_id: string; device_name: string; seconds?: number; duration?: number },
    options: { keepalive?: boolean } = {},
  ): Promise<void> {
    await this.request<void>(`/entries/${id}/progress`, {
      method: 'PUT',
      body: JSON.stringify(body),
      ...(options.keepalive ? { keepalive: true } : {}),
    });
  }

  /** Handoff: positions saved since `since` (server ms), newest first, from every device. */
  async getEntryProgress(since: number = 0, limit: number = 50): Promise<EntryProgress[]> {
    return this.request<EntryProgress[]>(`/entries/progress?since=${since}&limit=${limit}`);
  }

  // ==================== Listen and Watch ====================

  async getQueue(queue: QueueName): Promise<QueueItem[]> {
    const res = await this.request<{ items: QueueItem[] }>(`/queue?queue=${queue}`);
    return res.items ?? [];
  }

  async addToQueue(body: { queue: QueueName; kind: QueueKind; entry_id?: string; ref?: string; title?: string; at: 'first' | 'next' | 'last' }): Promise<QueueItem> {
    return this.request<QueueItem>('/queue', { method: 'POST', body: JSON.stringify(body) });
  }

  async reorderQueue(queue: QueueName, ids: string[]): Promise<void> {
    await this.request<void>('/queue/order', { method: 'PUT', body: JSON.stringify({ queue, ids }) });
  }

  async clearQueue(queue: QueueName): Promise<void> {
    await this.request<void>(`/queue?queue=${queue}`, { method: 'DELETE' });
  }

  async removeFromQueue(id: string): Promise<void> {
    await this.request<void>(`/queue/${id}`, { method: 'DELETE' });
  }

  async setMediaState(entryId: string, state: MediaState): Promise<void> {
    await this.request<void>(`/entries/${entryId}/media-state`, { method: 'PUT', body: JSON.stringify({ state }) });
  }

  async setMediaStateBulk(entryIds: string[], state: MediaState): Promise<void> {
    await this.request<void>('/entries/media-state', { method: 'PUT', body: JSON.stringify({ entry_ids: entryIds, state }) });
  }

  async getMediaSummary(): Promise<MediaSummary> {
    return this.request<MediaSummary>('/media/summary');
  }

  async undoSweep(id: string): Promise<void> {
    await this.request<void>('/media/sweep/undo', { method: 'POST', body: JSON.stringify({ id }) });
  }

  async getFeedMedia(feedId: string): Promise<FeedMediaRules> {
    return this.request<FeedMediaRules>(`/feeds/${feedId}/media`);
  }

  async updateFeedMedia(feedId: string, rules: Partial<FeedMediaRules>): Promise<FeedMediaRules> {
    return this.request<FeedMediaRules>(`/feeds/${feedId}/media`, { method: 'PUT', body: JSON.stringify(rules) });
  }

  /** What an address leads to: Apple Podcasts links, YouTube channels, ordinary sites. */
  async resolveUrl(url: string, signal?: AbortSignal): Promise<ResolveCandidate[]> {
    const res = await this.request<{ candidates: ResolveCandidate[] }>('/resolve', { method: 'POST', body: JSON.stringify({ url }), signal });
    return res.candidates ?? [];
  }

  async searchPodcasts(q: string, signal?: AbortSignal): Promise<PodcastSearchResult[]> {
    const res = await this.request<PodcastSearchResult[] | { results: PodcastSearchResult[] }>(`/podcasts/search?q=${encodeURIComponent(q)}`, { signal });
    return Array.isArray(res) ? res : res.results ?? [];
  }

  async getTopPodcasts(country: string, category: string, signal?: AbortSignal): Promise<PodcastSearchResult[]> {
    const query = `?country=${encodeURIComponent(country)}${category ? `&category=${encodeURIComponent(category)}` : ''}`;
    const res = await this.request<PodcastSearchResult[] | { results: PodcastSearchResult[] }>(`/podcasts/top${query}`, { signal });
    return Array.isArray(res) ? res : res.results ?? [];
  }

  async getSponsorSegments(videoId: string, categories: string[], signal?: AbortSignal): Promise<SponsorSegment[]> {
    const query = categories.length ? `?categories=${encodeURIComponent(categories.join(','))}` : '';
    return this.request<SponsorSegment[]>(`/sponsorblock/${encodeURIComponent(videoId)}${query}`, { signal });
  }

  async getYouTubeComments(videoId: string, continuation?: string | null, signal?: AbortSignal): Promise<YouTubeCommentsPage> {
    const query = continuation ? `?continuation=${encodeURIComponent(continuation)}` : '';
    return this.request<YouTubeCommentsPage>(`/youtube/${encodeURIComponent(videoId)}/comments${query}`, { signal });
  }

  async getStoryboard(videoId: string, signal?: AbortSignal): Promise<Storyboard> {
    return this.request<Storyboard>(`/youtube/${encodeURIComponent(videoId)}/storyboard`, { signal });
  }

  async getCaptionTracks(videoId: string, signal?: AbortSignal): Promise<{ tracks: CaptionTrack[]; unavailable?: boolean }> {
    return this.request(`/youtube/${encodeURIComponent(videoId)}/captions`, { signal });
  }

  async getCaptionCues(videoId: string, lang: string, auto: boolean, signal?: AbortSignal): Promise<{ cues: CaptionCue[]; unavailable?: boolean }> {
    return this.request(`/youtube/${encodeURIComponent(videoId)}/captions/${encodeURIComponent(lang)}${auto ? '?auto=1' : ''}`, { signal });
  }

  async getEntryChapters(entryId: string): Promise<NonNullable<MediaMeta['chapters']>> {
    const res = await this.request<NonNullable<MediaMeta['chapters']> | { chapters: NonNullable<MediaMeta['chapters']> }>(`/entries/${entryId}/chapters`);
    return Array.isArray(res) ? res : res.chapters ?? [];
  }

  async getEntryTranscript(entryId: string): Promise<TranscriptSegment[]> {
    const res = await this.request<{ segments?: TranscriptSegment[] }>(`/entries/${entryId}/transcript`);
    return res.segments ?? [];
  }

  async updateEntries(data: UpdateEntryRequest): Promise<void> {
    await this.request<void>('/entries', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  // ==================== Mute rules ====================

  async getMuteRules(): Promise<MuteRule[]> {
    return this.request<MuteRule[]>('/mute-rules');
  }

  /** Saves a rule; the server also applies it to the unread stories it matches and answers with their ids (for Undo). */
  async createMuteRule(draft: MuteRuleDraft): Promise<{ rule: MuteRule; count: number; entry_ids: string[] }> {
    return this.request('/mute-rules', { method: 'POST', body: JSON.stringify(draft) });
  }

  async deleteMuteRule(id: string): Promise<void> {
    await this.request<void>(`/mute-rules/${id}`, { method: 'DELETE' });
  }

  // ==================== Saved views ====================

  async getViews(): Promise<SavedView[]> {
    return this.request<SavedView[]>('/views');
  }

  async createView(name: string, query: string): Promise<SavedView> {
    return this.request<SavedView>('/views', { method: 'POST', body: JSON.stringify({ name, query }) });
  }

  async updateView(id: string, fields: { name?: string; query?: string }): Promise<SavedView> {
    return this.request<SavedView>(`/views/${id}`, { method: 'PUT', body: JSON.stringify(fields) });
  }

  async deleteView(id: string): Promise<void> {
    await this.request<void>(`/views/${id}`, { method: 'DELETE' });
  }

  async orderViews(ids: string[]): Promise<SavedView[]> {
    return this.request<SavedView[]>('/views/order', { method: 'PUT', body: JSON.stringify({ ids }) });
  }

  /** Saves any web address as a story in Read later (fetched to full text on the server). 201 when new, 200 when it was saved already. */
  async saveLink(url: string): Promise<Entry> {
    return this.request<Entry>('/save', { method: 'POST', body: JSON.stringify({ url }) });
  }

  /** Sets the Read later (starred) flag. Idempotent: sending the same value twice changes nothing. */
  async setBookmark(id: string, starred: boolean): Promise<void> {
    await this.request<void>(`/entries/${id}/bookmark`, {
      method: 'PUT',
      body: JSON.stringify({ starred }),
    });
  }

  /** @deprecated Toggles the flag on the server; use `setBookmark`. Kept for queued `toggle-bookmark` items. */
  async toggleBookmark(id: string): Promise<void> {
    await this.request<void>(`/entries/${id}/bookmark`, {
      method: 'PUT',
    });
  }

  async fetchOriginalContent(id: string, force = false): Promise<Entry> {
    const qs = force ? '?force=true' : '';
    return this.request<Entry>(`/entries/${id}/fetch-content${qs}`, {
      method: 'GET',
    });
  }

  // ==================== Enclosures ====================

  async updateEnclosureProgress(
    enclosureId: string,
    mediaProgression: number
  ): Promise<void> {
    await this.request<void>(`/enclosures/${enclosureId}`, {
      method: 'PUT',
      body: JSON.stringify({ media_progression: mediaProgression }),
    });
  }

  // ==================== OPML Import/Export ====================

  /**
   * Export all feeds as OPML file
   * Returns XML string containing all subscriptions
   */
  async exportOPML(): Promise<string> {
    const url = buildApiUrl('/export');
    const response = await authedFetch(url);

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API Error ${response.status}: ${error}`);
    }

    return response.text();
  }

  /**
   * Import feeds from OPML file
   * Accepts XML string with OPML content. `kind` 'show' or 'channel' makes every feed a show or a channel (an import
   * from Listen or Watch); without it they are articles in the file's folders. `arrival` is where new items of those go.
   */
  async importOPML(opmlContent: string, options: { kind?: FeedKind; arrival?: Arrival } = {}): Promise<{ message: string }> {
    const query = new URLSearchParams();
    if (options.kind && options.kind !== 'articles') query.set('kind', options.kind);
    if (options.arrival && options.kind && options.kind !== 'articles') query.set('arrival', options.arrival);
    const url = buildApiUrl(query.size > 0 ? `/import?${query}` : '/import');
    const response = await authedFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml' },
      body: opmlContent,
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API Error ${response.status}: ${error}`);
    }
    return (await response.json().catch(() => ({ message: '' }))) as { message: string };
  }

  // ==================== People (admins) ====================

  async getPeople(): Promise<PeopleList> {
    return this.request<PeopleList>('/people');
  }

  async addPerson(data: { name: string; email: string; role: 'admin' | 'member'; password: string }): Promise<Person> {
    return this.request<Person>('/people', { method: 'POST', body: JSON.stringify(data) });
  }

  async changePerson(id: string, data: { name?: string; email?: string; role?: 'admin' | 'member'; enabled?: boolean }): Promise<Person> {
    return this.request<Person>(`/people/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) });
  }

  async removePerson(id: string): Promise<void> {
    await this.request(`/people/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ==================== Compass (AI) ====================

  /** What the AI features may do now and what machine text to show (`GET /v1/ai`). */
  async getAi(): Promise<AiStatus> {
    return this.request<AiStatus>('/ai');
  }

  /** Settings' Test: an address and token (or the stored ones) against Compass. Admin. */
  async testAi(body: { url?: string; token?: string }): Promise<AiTestResult> {
    return this.request<AiTestResult>('/ai/test', { method: 'POST', body: JSON.stringify(body) });
  }

  /** What Lighthouse asked of Compass in the last 24 hours and 7 days (admins). Throws "API Error 404" without Compass or from one that does not count. */
  async getAiUsage(): Promise<import('@/types/api').AiUsage> {
    return this.request('/ai/usage');
  }

  // ==================== Today ====================

  /** A Today answer with its ETag; a 304 is null (the device has it already). Another error throws with its status. */
  private async today(endpoint: string, init: RequestInit = {}, etag: string | null = null): Promise<TodayResult | null> {
    const headers: Record<string, string> = {};
    if (init.body != null) headers['Content-Type'] = 'application/json';
    if (etag) headers['If-None-Match'] = etag;
    // no-store: the app sends its own If-None-Match and reads the 304 itself.
    const res = await authedFetch(buildApiUrl(endpoint), { ...init, headers, cache: 'no-store' });
    if (res.status === 304) return null;
    if (!res.ok) throw Object.assign(new Error(`API Error ${res.status}: ${await res.text()}`), { status: res.status });
    return { answer: (await res.json()) as TodayAnswer, etag: res.headers.get('ETag') };
  }

  /** Today's edition (`GET /v1/today`): the server binds it first when one is due. `tz` is this device's time zone, where editions bind at 06:00; `etag` the last answer's. */
  async getToday(tz: string, etag: string | null): Promise<TodayResult | null> {
    return this.today(`/today?tz=${encodeURIComponent(tz)}`, {}, etag);
  }

  /** Add them: the unread stories since the bind join the edition as its last section. */
  async addToToday(): Promise<TodayResult | null> {
    return this.today('/today/add', { method: 'POST' });
  }

  /** New edition now, on top of the day's; a 409 says there is nothing unread to bind. */
  async bindTodayNow(): Promise<TodayResult | null> {
    return this.today('/today/bind', { method: 'POST' });
  }

  /** Lead with this, Hold for tomorrow and its Undo. */
  async editToday(action: 'lead' | 'hold' | 'unhold', id: string): Promise<TodayResult | null> {
    return this.today(`/today/${action}`, { method: 'POST', body: JSON.stringify({ id }) });
  }

  /** The evening and weekend editions on or off. */
  async setTodayOptions(options: { evening: boolean; weekend: boolean }): Promise<TodayResult | null> {
    return this.today('/today/options', { method: 'PUT', body: JSON.stringify(options) });
  }

  /** Fewer like this (`bump`) or its Undo (`weight`); answers the weight the feed had. */
  async setFeedWeight(body: { feed_id: string; bump: true } | { feed_id: string; weight: number }): Promise<{ before: number }> {
    return this.request<{ before: number }>('/today/weights', { method: 'PUT', body: JSON.stringify(body) });
  }

  /** Forgets every feed's weight. */
  async resetFeedWeights(): Promise<void> {
    await this.request<void>('/today/weights', { method: 'DELETE' });
  }

  /** The earlier issues, newest first. */
  async getTodayIssues(): Promise<IssueInfo[]> {
    return (await this.request<{ issues: IssueInfo[] }>('/today/issues')).issues ?? [];
  }

  /** An earlier issue by its id. */
  async getTodayIssue(id: string): Promise<ServerEdition> {
    return (await this.request<{ edition: ServerEdition }>(`/today/issues/${encodeURIComponent(id)}`)).edition;
  }

  /** "While you were away", streamed: onText gets the text written so far. */
  async streamDigest(since: number, onText: (text: string) => void, signal?: AbortSignal): Promise<AiDigest> {
    return this.stream<AiDigest>('/ai/digest', { since }, onText, signal);
  }

  /** A story in the person's language, streamed: onText gets the text written so far. */
  async streamTranslation(entryId: string, to: string, onText: (text: string) => void, signal?: AbortSignal): Promise<AiTranslation> {
    return this.stream<AiTranslation>(`/entries/${encodeURIComponent(entryId)}/translate`, { to }, onText, signal);
  }

  /** The story's spoken passages (the server voice reads each one). */
  async getSpeechPassages(entryId: string): Promise<{ passages: string[]; lang: string; voice: string; model?: string }> {
    return this.request(`/entries/${encodeURIComponent(entryId)}/speech`);
  }

  /** The address of one spoken passage, for a fetch with the token or the offline copy's key. */
  speechUrl(entryId: string, index: number, voice: string): string {
    return buildApiUrl(`/entries/${encodeURIComponent(entryId)}/speech/${index}?voice=${encodeURIComponent(voice)}`);
  }

  /** One spoken passage as MP3. */
  async getSpeechAudio(entryId: string, index: number, voice: string, signal?: AbortSignal): Promise<Blob> {
    const res = await authedFetch(this.speechUrl(entryId, index, voice), { signal });
    if (!res.ok) throw new Error(`API Error ${res.status}`);
    return res.blob();
  }

  /** A voice saying one sentence (Settings, Speech). */
  async getSpeechPreview(voice: string): Promise<Blob> {
    const res = await authedFetch(buildApiUrl(`/speech/preview?voice=${encodeURIComponent(voice)}`));
    if (!res.ok) throw new Error(`API Error ${res.status}`);
    return res.blob();
  }

  /**
   * POST a body and read the answer: JSON when it is already stored, else server-sent events (`delta` pieces of text,
   * then `done` with the answer, or `error`).
   */
  private async stream<T>(endpoint: string, body: unknown, onText: (text: string) => void, signal?: AbortSignal): Promise<T> {
    const res = await authedFetch(buildApiUrl(endpoint), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error(`API Error ${res.status}`);
    if (!(res.headers.get('Content-Type') ?? '').startsWith('text/event-stream') || !res.body) {
      return (await res.json()) as T;
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let text = '';
    let result: T | null = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let cut: number;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const event = parseEvent(buffer.slice(0, cut));
        buffer = buffer.slice(cut + 2);
        if (event.name === 'delta') {
          text += (JSON.parse(event.data) as { text?: string }).text ?? '';
          onText(text);
        } else if (event.name === 'done') {
          result = JSON.parse(event.data) as T;
        } else if (event.name === 'error') {
          throw new Error('unavailable');
        }
      }
    }
    if (!result) throw new Error('unavailable');
    return result;
  }

  // ==================== Settings ====================

  async getSettings(): Promise<ServerSettingsBlob> {
    return this.request<ServerSettingsBlob>('/settings');
  }

  /** Gives every RSS feed one full-text policy (Settings, Reading, "Apply to all feeds"). */
  async applyFetchPolicyToAllFeeds(policy: ContentFetchPolicy): Promise<{ updated: number }> {
    return this.request<{ updated: number }>('/feeds/content-fetch-policy', {
      method: 'PUT',
      body: JSON.stringify({ policy }),
    });
  }

  async updateSettings(data: Record<string, unknown>): Promise<ServerSettingsBlob> {
    return this.request<ServerSettingsBlob>('/settings', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  /** Storage and the person's library in numbers (Settings' statistics). */
  async getStats(): Promise<import('@/types/api').ServerStats> {
    return this.request('/settings/stats');
  }

  async clearCache(): Promise<{ deleted: number }> {
    return this.request<{ deleted: number }>('/settings/cache/clear', { method: 'POST' });
  }

  async runCleanup(): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>('/settings/cleanup', { method: 'POST' });
  }

  async cleanupOlderThan(days: number): Promise<{ deleted: number }> {
    return this.request<{ deleted: number }>('/settings/cleanup/older-than', {
      method: 'POST',
      body: JSON.stringify({ days }),
    });
  }

  // ==================== Health / Modules ====================

  /**
   * Fetch health endpoint (public, no auth required)
   * Returns module status and system info
   */
  async getHealth(): Promise<HealthResponse> {
    const response = await fetch(buildBackendUrl('/health'));
    if (!response.ok) throw new Error('Failed to fetch health');
    return response.json();
  }

  // ==================== Account ====================

  /**
   * Changes the password. PocketBase ends every older token when the password changes, so the answer carries a new one: the caller keeps it.
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<{ token: string }> {
    const res = await this.request<{ ok: boolean; token: string }>('/me/password', {
      method: 'PUT',
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });
    if (typeof res.token !== 'string' || !res.token) throw new Error('The server did not return a new sign-in token');
    return { token: res.token };
  }

  // ==================== Search (server-proxied) ====================

  async searchYouTubeChannels(query: string): Promise<YouTubeChannelResult[]> {
    const data = await this.request<{ results: YouTubeChannelResult[] }>(
      `/search/youtube?q=${encodeURIComponent(query)}`
    );
    return data.results;
  }

  async searchSubreddits(query: string): Promise<SubredditResult[]> {
    const data = await this.request<{ results: SubredditResult[] }>(
      `/search/reddit?q=${encodeURIComponent(query)}`
    );
    return data.results;
  }

  // ==================== Books ====================

  async getBooks(params: { search?: string; limit?: number; offset?: number } = {}, signal?: AbortSignal): Promise<import('@/types/api').BooksResponse> {
    const searchParams = new URLSearchParams();
    if (params.search) searchParams.append('search', params.search);
    if (params.limit) searchParams.append('limit', String(params.limit));
    if (params.offset) searchParams.append('offset', String(params.offset));
    const query = searchParams.toString();
    return this.request(query ? `/books?${query}` : '/books', { signal });
  }

  async getBook(id: string): Promise<import('@/types/api').Book> {
    return this.request(`/books/${id}`);
  }

  async uploadBook(file: File): Promise<import('@/types/api').Book> {
    const formData = new FormData();
    formData.append('file', file);
    const url = buildApiUrl('/books');
    const response = await authedFetch(url, {
      method: 'POST',
      body: formData,
    });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API Error ${response.status}: ${error}`);
    }
    return response.json();
  }

  async deleteBook(id: string): Promise<void> {
    await this.request<{ ok: boolean }>(`/books/${id}`, { method: 'DELETE' });
  }

  async updateBook(id: string, data: import('@/types/api').BookEdit): Promise<import('@/types/api').Book> {
    return this.request(`/books/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  /** The TV lineup: free documentary and news channels (the server keeps it fresh from iptv-org's index). */
  async getTvChannels(signal?: AbortSignal): Promise<import('@/types/api').TvListing> {
    return this.request('/tv/channels', { signal });
  }

  /** The TV guide: each channel's programmes from half an hour before to twelve hours after the server's last rebuild. */
  async getTvGuide(signal?: AbortSignal): Promise<import('@/types/api').TvGuide> {
    return this.request('/tv/guide', { signal });
  }

  /** An episode's file fetched by the server, for hosts that refuse the browser (no CORS headers). */
  fetchEnclosureFile(id: string): Promise<Response> {
    return authedFetch(buildApiUrl(`/enclosures/${id}/file`));
  }

  getBookFileUrl(id: string): string {
    return buildApiUrl(`/books/${id}/file`);
  }

  /** `version` (the book's updated_at) makes a replaced cover a new address, so no cache serves the old picture. */
  getBookCoverUrl(id: string, version?: string): string {
    return buildApiUrl(`/books/${id}/cover${version ? `?v=${encodeURIComponent(version)}` : ''}`);
  }

  async getBookProgress(id: string): Promise<import('@/types/api').BookProgress> {
    return this.request(`/books/${id}/progress`);
  }

  async updateBookProgress(id: string, data: { cfi?: string; percentage?: number; chapter?: string }): Promise<void> {
    await this.request(`/books/${id}/progress`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async getBookHighlights(id: string): Promise<import('@/types/api').BookHighlight[]> {
    return this.request(`/books/${id}/highlights`);
  }

  async createBookHighlight(bookId: string, data: { cfi_range: string; text: string; note?: string; color?: string; chapter?: string; id?: string; created_at?: string }): Promise<import('@/types/api').BookHighlight> {
    return this.request(`/books/${bookId}/highlights`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateBookHighlight(bookId: string, highlightId: string, data: { note?: string; color?: string; chapter?: string }): Promise<import('@/types/api').BookHighlight> {
    return this.request(`/books/${bookId}/highlights/${highlightId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteBookHighlight(bookId: string, highlightId: string): Promise<void> {
    await this.request(`/books/${bookId}/highlights/${highlightId}`, { method: 'DELETE' });
  }

  // ==================== Highlights in stories ====================

  async getEntryHighlights(entryId: string): Promise<import('@/types/api').EntryHighlight[]> {
    return this.request(`/entries/${entryId}/highlights`);
  }

  /** Every highlight of the user's stories with the story's title, feed, author and link (the Commonplace). */
  async getAllEntryHighlights(): Promise<import('@/types/api').StoryHighlight[]> {
    return this.request('/highlights');
  }

  async createEntryHighlight(entryId: string, data: import('@/types/api').NewEntryHighlight): Promise<import('@/types/api').EntryHighlight> {
    return this.request(`/entries/${entryId}/highlights`, { method: 'POST', body: JSON.stringify(data) });
  }

  async updateEntryHighlight(entryId: string, id: string, data: { note?: string; color?: string; paragraph?: number; start?: number; end?: number }): Promise<import('@/types/api').EntryHighlight> {
    return this.request(`/entries/${entryId}/highlights/${id}`, { method: 'PUT', body: JSON.stringify(data) });
  }

  async deleteEntryHighlight(entryId: string, id: string): Promise<void> {
    await this.request(`/entries/${entryId}/highlights/${id}`, { method: 'DELETE' });
  }

  /** The offline queue's sends: one add, edit or remove of a kept item, by what it belongs to. */
  async sendKeepAdd(scope: 'entry' | 'book' | 'bookmark', parentId: string, data: Record<string, unknown>): Promise<unknown> {
    const path = scope === 'entry' ? `/entries/${parentId}/highlights` : scope === 'book' ? `/books/${parentId}/highlights` : `/books/${parentId}/bookmarks`;
    return this.request(path, { method: 'POST', body: JSON.stringify(data) });
  }

  async sendKeepEdit(scope: 'entry' | 'book', parentId: string, id: string, patch: Record<string, unknown>): Promise<unknown> {
    const path = scope === 'entry' ? `/entries/${parentId}/highlights/${id}` : `/books/${parentId}/highlights/${id}`;
    return this.request(path, { method: 'PUT', body: JSON.stringify(patch) });
  }

  async sendKeepRemove(scope: 'entry' | 'book' | 'bookmark', parentId: string, id: string): Promise<unknown> {
    const path = scope === 'entry' ? `/entries/${parentId}/highlights/${id}` : scope === 'book' ? `/books/${parentId}/highlights/${id}` : `/books/${parentId}/bookmarks/${id}`;
    return this.request(path, { method: 'DELETE' });
  }

  async getBookBookmarks(id: string): Promise<import('@/types/api').BookBookmark[]> {
    return this.request(`/books/${id}/bookmarks`);
  }

  async createBookBookmark(bookId: string, data: { cfi: string; chapter?: string; snippet?: string; id?: string; created_at?: string }): Promise<import('@/types/api').BookBookmark> {
    return this.request(`/books/${bookId}/bookmarks`, { method: 'POST', body: JSON.stringify(data) });
  }

  async deleteBookBookmark(bookId: string, bookmarkId: string): Promise<void> {
    await this.request(`/books/${bookId}/bookmarks/${bookmarkId}`, { method: 'DELETE' });
  }

  /** A word's definitions from Wiktionary, by the server. A word without an entry rejects with "API Error 404". */
  async lookupWord(language: string, word: string): Promise<import('@/types/api').DictionaryEntry> {
    return this.request(`/dictionary/${encodeURIComponent(language || 'en')}/${encodeURIComponent(word)}`);
  }

  async getBookCollections(): Promise<import('@/types/api').BookCollection[]> {
    const res = await this.request<{ collections: import('@/types/api').BookCollection[] }>('/book-collections');
    return res.collections ?? [];
  }

  async createBookCollection(name: string): Promise<import('@/types/api').BookCollection> {
    return this.request('/book-collections', { method: 'POST', body: JSON.stringify({ name }) });
  }

  async renameBookCollection(id: string, name: string): Promise<void> {
    await this.request(`/book-collections/${id}`, { method: 'PUT', body: JSON.stringify({ name }) });
  }

  async deleteBookCollection(id: string): Promise<void> {
    await this.request(`/book-collections/${id}`, { method: 'DELETE' });
  }

  async addBookToCollection(id: string, bookId: string): Promise<void> {
    await this.request(`/book-collections/${id}/books/${bookId}`, { method: 'PUT' });
  }

  async removeBookFromCollection(id: string, bookId: string): Promise<void> {
    await this.request(`/book-collections/${id}/books/${bookId}`, { method: 'DELETE' });
  }

  async uploadBookCover(id: string, file: File): Promise<import('@/types/api').Book> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await authedFetch(buildApiUrl(`/books/${id}/cover`), { method: 'PUT', body: formData });
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`API Error ${response.status}: ${error}`);
    }
    return response.json();
  }

  /** The signed-in user's OPDS address (path under the server's origin) and its token. */
  async getOpdsToken(): Promise<{ token: string; path: string }> {
    return this.request('/book-opds');
  }

  async rotateOpdsToken(): Promise<{ token: string; path: string }> {
    return this.request('/book-opds/rotate', { method: 'POST' });
  }

}

export interface HealthResponse {
  status: string;
  version: string;
  modules: {
    nrc: { enabled: boolean };
    books: { enabled: boolean };
    /** Absent from an older server. */
    archive_today?: { enabled: boolean };
  };
  scheduler: { running: boolean; feeds: number; erroring: number };
  database: { entries: number; size_mb: number };
  cache: { covers: number; size_mb: number };
}

export interface YouTubeChannelResult {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  subscriberCount?: string;
}

export interface SubredditResult {
  name: string;
  title: string;
  description: string;
  subscribers: number;
  iconUrl: string | null;
  over18: boolean;
}

// Export singleton instance
export const api = new ApiClient();

/**
 * The server's own words for a failed request: the `error_message` of an "API Error 502: {...}" error, else the
 * error's message, else `fallback`.
 */
export function apiErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const body = /^API Error \d+: (.*)$/s.exec(err.message)?.[1];
  if (body === undefined) return err.message || fallback;
  try {
    // /v1 answers {error_message}; PocketBase's own /api routes (sign-in, claim) answer {message}.
    const parsed = JSON.parse(body) as { error_message?: unknown; message?: unknown };
    if (typeof parsed.error_message === 'string' && parsed.error_message) return parsed.error_message;
    return typeof parsed.message === 'string' && parsed.message ? parsed.message : fallback;
  } catch {
    return fallback;
  }
}

/** One server-sent event's name and data. */
function parseEvent(block: string): { name: string; data: string } {
  let name = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) name = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
  }
  return { name, data: data.join('\n') };
}
