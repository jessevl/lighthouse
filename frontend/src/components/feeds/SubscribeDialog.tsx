/**
 * @file SubscribeDialog.tsx
 * @description Add: one 640px dialog to follow anything. Paste a link (a site, a feed, a podcast, an Apple Podcasts link, a YouTube channel, or `r/name`) is resolved by the API into a preview: a show or channel gets where its new items go and, for shows, the two start choices; articles get a folder; a site with several feeds is a checklist. Find a show searches Apple's directory and opens the same preview. Import OPML keeps the existing import. After adding a show or channel the dialog offers to open it.
 * The ways in are a row of cards with clay objects (WaysIn): a website, a podcast, a YouTube channel, a subreddit, an OPML file and, where Books is on, a book (an EPUB goes to Books at once). They choose the pane and the address field's hint.
 * Its `scope` is the section it was opened from (Feeds, Listen or Watch): that section's own card comes first and is picked, the OPML file second, and an OPML import from Listen or Watch makes every feed in the file a show or a channel (with where new items go), so the reader's article views never list them; from anywhere else the import keeps the file's folders.
 * Open it with `openAddFeed(categoryId, tab, url)` from useShellModals: tab is 'link', 'find' or 'opml'; the older 'rss', 'youtube', 'reddit' and 'podcasts' names still work as aliases; `url` (a link shared to the app) is looked up at once.
 * A pasted web address can also be saved for later instead (Read later, fetched to full text; lib/save-link): "Save this link for later" sits under the field.
 * Used by: ShellModals.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '@/api/client';
import { getSubredditRSSUrl } from '@/api/comments';
import { LineIcon } from '@/icons/LineIcon';
import { saveLinkForLater } from '@/lib/save-link';
import { importOpmlFile, type OpmlImportResult } from '@/lib/opml';
import { useFeedsStore } from '@/stores/feeds';
import { useBooksStore } from '@/stores/books';
import { useModulesStore } from '@/stores/modules';
import { useSettingsStore } from '@/stores/settings';
import { useToastsStore } from '@/stores/toasts';
import type { Category, PodcastSearchResult, ResolveCandidate } from '@/types/api';
import { FETCH_POLICY_OPTIONS, isFetchPolicy } from '@/lib/fetch-policy';
import { FolderChips } from './FolderChips';
import { WaysIn } from './WaysIn';
import { BROWSE_CATEGORIES, BROWSE_COUNTRIES, countryFromLanguage } from '@/lib/podcast-browse';
import { CandidateCard, CandidateRow, FollowingChip, MediaOptions, PreviewSkeleton } from './AddPreview';
import {
  buildCreatePayload,
  candidateFromSearch,
  isAppleLink,
  openable,
  parseSubreddit,
  primaryLabel,
  subredditCandidate,
  tabFor,
  wayFor,
  waysFor,
  WAYS,
  worthResolving,
  OPML_COPY,
  OPML_KIND,
  tabOfWay,
  type AddForm,
  type AddScope,
  type AddTab,
  type AddTabName,
  type WayId,
} from './addModel';
import './feeds.css';
import './add.css';

export type SubscribeTab = AddTabName;

const POLICIES = FETCH_POLICY_OPTIONS;

interface SubscribeDialogProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  initialTab?: SubscribeTab;
  initialCategory?: string;
  /** A link to look up as soon as it opens (one shared to the app). */
  initialUrl?: string;
  /** Opens a show in Listen or a channel in Watch after it was added. */
  onOpenMedia?: (kind: 'show' | 'channel', feedId: string) => void;
  /** The section it was opened from; Feeds when not given. */
  scope?: AddScope;
}

function say(message: string) {
  useToastsStore.getState().push({ message, durationMs: 3000 });
}

function SearchGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M20 20l-4.4-4.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

function GlobeGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M3.8 12h16.4M12 3.8c2.4 2.4 3.4 5.2 3.4 8.2s-1 5.8-3.4 8.2c-2.4-2.4-3.4-5.2-3.4-8.2s1-5.8 3.4-8.2Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

const DEFAULT_FOLDER = 'Feeds';
const LAST_FOLDER_KEY = 'lh-last-folder';

/** The folder the last follow went into, if it still exists. */
function lastFolder(folders: Category[]): string | null {
  try {
    const id = localStorage.getItem(LAST_FOLDER_KEY) ?? '';
    return folders.some((c) => c.id === id) ? id : null;
  } catch {
    return null;
  }
}

function rememberFolder(id: string) {
  try {
    localStorage.setItem(LAST_FOLDER_KEY, String(id));
  } catch {
    // storage is a convenience only
  }
}

/** Ask the resolver; if it is not there, fall back to looking for feeds at the address. */
async function resolve(address: string, signal: AbortSignal): Promise<ResolveCandidate[]> {
  try {
    const found = await api.resolveUrl(address, signal);
    if (found.length > 0) return found;
  } catch (err) {
    if (signal.aborted) throw err;
  }
  const feeds = await api.discoverFeeds(address, signal);
  return feeds.map((f) => ({
    feed_url: f.url,
    title: f.title || f.url,
    kind: 'articles' as const,
    site_url: f.site_url ?? '',
    artwork_url: '',
    description: f.latest?.[0]?.title ?? '',
    per_week: f.per_week,
  }));
}

interface Done {
  title: string;
  open: { kind: 'show' | 'channel'; feedId: string };
}

export function SubscribeDialog({ isOpen, onClose, categories, initialTab, initialCategory, initialUrl, onOpenMedia, scope = 'feeds' }: SubscribeDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const createFeed = useFeedsStore((s) => s.createFeed);
  const createCategory = useFeedsStore((s) => s.createCategory);

  const folders = categories;
  const [tab, setTab] = useState<AddTab>('link');
  const [way, setWay] = useState<WayId>('website');
  const booksOn = useModulesStore((s) => s.modules.books);
  const [form, setForm] = useState<AddForm>({ arrival: 'new', latest: false, serial: false, folderId: null, policy: 'always' });
  /** The person chose a Full text option, so the default arriving late does not override it. */
  const policyPicked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  // Paste a link
  const [url, setUrl] = useState('');
  const [looking, setLooking] = useState(false);
  const [candidates, setCandidates] = useState<ResolveCandidate[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const resolveId = useRef(0);
  /** The address last looked up, so Enter and the debounce never look twice. */
  const lastLooked = useRef<string | null>(null);
  /** Bumped on every open and close: an add that finishes in an older session does nothing. */
  const session = useRef(0);
  const resolveAbort = useRef<AbortController | null>(null);

  // Find a show
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PodcastSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [picked, setPicked] = useState<ResolveCandidate | null>(null);
  const [category, setCategory] = useState('');
  const [country, setCountry] = useState(() => countryFromLanguage(typeof navigator === 'undefined' ? undefined : navigator.language));
  const [top, setTop] = useState<Record<string, PodcastSearchResult[]>>({});
  const [topFailed, setTopFailed] = useState(false);
  const searchId = useRef(0);
  const searchAbort = useRef<AbortController | null>(null);

  // OPML
  const [file, setFile] = useState<File | null>(null);
  const [imported, setImported] = useState<OpmlImportResult | null>(null);
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // Start fresh each time the dialog opens.
  useEffect(() => {
    session.current += 1;
    lastLooked.current = null;
    if (!isOpen) return;
    // A shared link always opens on Paste a link; otherwise the tab follows the way (Listen opens on Find a show).
    const firstWay = initialUrl ? 'website' : wayFor(initialTab, scope);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the effect resets the dialog's state and aborts its in-flight lookups when the dialog opens or its input changes; the aborts and counters are not derivable state
    setTab(initialUrl ? tabFor(initialTab) : tabOfWay(firstWay));
    setWay(firstWay);
    setForm({
      arrival: useSettingsStore.getState().defaultArrival,
      latest: false,
      serial: false,
      folderId: initialCategory ?? lastFolder(folders) ?? folders[0]?.id ?? null,
      // Full text starts on the default from Settings, Reading (Always until it loads, the server's own default).
      policy: 'always',
    });
    policyPicked.current = false;
    void api.getSettings().then((s) => {
      // The person's own choice (their scope of the settings).
      const value = (s?.user as { feeds?: { default_content_fetch_policy?: unknown } } | undefined)?.feeds?.default_content_fetch_policy;
      if (!policyPicked.current && isFetchPolicy(value)) setForm((f) => ({ ...f, policy: value }));
    }, () => {});
    setBusy(false);
    setError(null);
    setDone(null);
    setUrl(initialUrl ?? '');
    setLooking(false);
    setCandidates([]);
    setChecked(new Set());
    setQuery('');
    setResults([]);
    setSearching(false);
    setSearched(false);
    setPicked(null);
    setFile(null);
    setImported(null);
    resolveId.current += 1;
    searchId.current += 1;
    // folders is read once on open; a later change must not reset what was typed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialTab, initialCategory, initialUrl, scope]);

  // Without a chosen folder yet (they loaded late), take the first.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the effect resets the dialog's state and aborts its in-flight lookups when the dialog opens or its input changes; the aborts and counters are not derivable state
    if (isOpen && form.folderId === null && folders.length > 0) setForm((f) => ({ ...f, folderId: folders[0].id }));
  }, [isOpen, form.folderId, folders]);

  const lookAt = useCallback(async (address: string) => {
    const id = ++resolveId.current;
    lastLooked.current = address.trim();
    resolveAbort.current?.abort();
    const control = new AbortController();
    resolveAbort.current = control;
    setLooking(true);
    setError(null);
    try {
      const sub = parseSubreddit(address);
      const found = sub ? [subredditCandidate(sub, getSubredditRSSUrl(sub, 'hot'))] : await resolve(address.trim(), control.signal);
      if (id !== resolveId.current) return;
      setCandidates(found);
      setChecked(new Set(found.filter((c) => c.subscribed_feed_id == null).slice(0, 1).map((c) => c.feed_url)));
      if (found.length === 0) setError('Nothing to follow found at this address. Try the address of a specific feed.');
    } catch (err) {
      if (id !== resolveId.current || control.signal.aborted) return;
      setCandidates([]);
      setChecked(new Set());
      setError(err instanceof Error && err.message ? err.message : 'Could not look at this address. Check it and try again.');
    } finally {
      if (id === resolveId.current) setLooking(false);
    }
  }, []);

  // Look as the address is typed, once it looks like one.
  useEffect(() => {
    if (!isOpen || tab !== 'link') return;
    if (!worthResolving(url)) {
      resolveId.current += 1;
      lastLooked.current = null;
      resolveAbort.current?.abort();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the effect resets the dialog's state and aborts its in-flight lookups when the dialog opens or its input changes; the aborts and counters are not derivable state
      setLooking(false);
      setCandidates([]);
      setChecked(new Set());
      setError(null);
      return;
    }
    const timer = setTimeout(() => {
      if (lastLooked.current !== url.trim()) void lookAt(url);
    }, 600);
    return () => clearTimeout(timer);
  }, [isOpen, tab, url, lookAt]);

  const findShows = useCallback(async (text: string) => {
    const id = ++searchId.current;
    searchAbort.current?.abort();
    const control = new AbortController();
    searchAbort.current = control;
    setSearching(true);
    setError(null);
    try {
      const found = await api.searchPodcasts(text.trim(), control.signal);
      if (id !== searchId.current) return;
      setResults(found);
      setSearched(true);
    } catch (err) {
      if (id !== searchId.current || control.signal.aborted) return;
      setResults([]);
      setSearched(true);
      setError(err instanceof Error && err.message ? err.message : 'Could not search for shows. Try again in a moment.');
    } finally {
      if (id === searchId.current) setSearching(false);
    }
  }, []);

  // Browse: the chart of a country and category, while nothing is typed. Kept for the life of the dialog.
  const browseKey = `${country}|${category}`;
  const browsing = tab === 'find' && query.trim().length < 2;
  const chart = top[browseKey];
  useEffect(() => {
    if (!isOpen || !browsing || top[browseKey]) return;
    const control = new AbortController();
    api
      .getTopPodcasts(country, category, control.signal)
      .then((list) => {
        setTopFailed(false);
        setTop((t) => ({ ...t, [browseKey]: list }));
      })
      .catch(() => {
        if (!control.signal.aborted) setTopFailed(true);
      });
    return () => control.abort();
  }, [isOpen, browsing, browseKey, country, category, top]);

  useEffect(() => {
    if (!isOpen || tab !== 'find') return;
    if (query.trim().length < 2) {
      searchId.current += 1;
      searchAbort.current?.abort();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the effect resets the dialog's state and aborts its in-flight lookups when the dialog opens or its input changes; the aborts and counters are not derivable state
      setResults([]);
      setSearching(false);
      setSearched(false);
      setError(null);
      return;
    }
    const timer = setTimeout(() => void findShows(query), 450);
    return () => clearTimeout(timer);
  }, [isOpen, tab, query, findShows]);

  useEffect(
    () => () => {
      resolveAbort.current?.abort();
      searchAbort.current?.abort();
    },
    [],
  );

  const chooseWay = (next: WayId) => {
    const picked = WAYS.find((w) => w.id === next);
    if (!picked?.tab) return;
    setWay(next);
    if (picked.tab !== tab) setTab(picked.tab);
    setError(null);
  };

  /** An EPUB from the book card goes to Books at once; the store says how it went. */
  const takeBook = async (epub: File) => {
    const mine = session.current;
    setBusy(true);
    setError(null);
    try {
      await useBooksStore.getState().uploadBook(epub);
      if (mine !== session.current) return;
      say(`Added ${epub.name} to Books`);
      onClose();
    } catch (err) {
      if (mine === session.current) setError(err instanceof Error && err.message ? err.message : 'Could not add this book.');
    } finally {
      if (mine === session.current) setBusy(false);
    }
  };

  // Escape closes, Tab stays inside the dialog.
  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const nodes = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex="0"]');
      if (!nodes || nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isOpen, onClose]);

  // The first field takes focus.
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => dialogRef.current?.querySelector<HTMLInputElement>('input[data-first]')?.focus(), 30);
    return () => clearTimeout(timer);
  }, [isOpen, tab, picked]);

  // What would be added now.
  const chosen: ResolveCandidate[] =
    tab === 'link'
      ? candidates.filter((c) => checked.has(c.feed_url) && c.subscribed_feed_id == null)
      : tab === 'find' && picked && picked.subscribed_feed_id == null
        ? [picked]
        : [];
  const single: ResolveCandidate | null = tab === 'link' ? (candidates.length === 1 ? candidates[0] : null) : tab === 'find' ? picked : null;
  const several = tab === 'link' && candidates.length > 1;
  const showsChosen = chosen.some((c) => c.kind === 'show');
  const channelsChosen = chosen.some((c) => c.kind === 'channel');
  const articlesChosen = chosen.some((c) => c.kind === 'articles');
  const folderTitle = folders.find((f) => f.id === form.folderId)?.title ?? '';
  const followingFeedId = single?.subscribed_feed_id ?? null;
  const opmlKind = OPML_KIND[scope];

  let primary: string;
  let canSubmit = false;
  if (done) {
    primary = done.open.kind === 'show' ? 'Open show' : 'Open channel';
    canSubmit = !!onOpenMedia;
  } else if (tab === 'opml') {
    if (imported) {
      primary = 'Done';
      canSubmit = true;
    } else if (file) {
      primary = `Import ${file.name}`;
      canSubmit = true;
    } else {
      primary = 'Import';
    }
  } else if (single && followingFeedId != null) {
    primary = single.kind === 'show' ? 'Open show' : single.kind === 'channel' ? 'Open channel' : 'Following';
    canSubmit = single.kind !== 'articles' && !!onOpenMedia;
  } else {
    primary = primaryLabel(chosen);
    canSubmit = chosen.length > 0;
  }

  const openMedia = (kind: 'show' | 'channel', feedId: string) => {
    onOpenMedia?.(kind, feedId);
    onClose();
  };

  const submit = async () => {
    if (!canSubmit || busy) return;
    if (done) {
      openMedia(done.open.kind, done.open.feedId);
      return;
    }
    if (tab !== 'opml' && single && followingFeedId != null) {
      if (single.kind !== 'articles') openMedia(single.kind, followingFeedId);
      return;
    }
    const mine = session.current;
    setBusy(true);
    setError(null);
    try {
      if (tab === 'opml') {
        if (imported) {
          onClose();
          return;
        }
        if (!file) return;
        const result = await importOpmlFile(file, opmlKind === 'articles' ? {} : { kind: opmlKind, arrival: form.arrival });
        if (mine === session.current) setImported(result);
        return;
      }
      // A folder is required for articles: with none yet, the default "Feeds" folder is made first.
      let folderId = form.folderId;
      if (articlesChosen) {
        folderId = folderId ?? (folders.length === 0 ? (await createCategory(DEFAULT_FOLDER)).id : folders[0].id);
        rememberFolder(folderId);
        if (mine !== session.current) return;
      }
      const added: Array<{ candidate: ResolveCandidate; feedId: string }> = [];
      const failed: string[] = [];
      for (const candidate of chosen) {
        try {
          const res = await createFeed(buildCreatePayload(candidate, form, folderId));
          added.push({ candidate, feedId: res.feed_id });
        } catch {
          failed.push(candidate.title);
        }
      }
      if (mine !== session.current) {
        if (added.length > 0) say(added.length === 1 ? `Following ${added[0].candidate.title}` : `Following ${added.length} feeds`);
        return;
      }
      if (added.length === 0) {
        setError(failed.length === 1 ? `Could not follow ${failed[0]}.` : 'Could not follow these.');
        return;
      }
      if (failed.length > 0) say(`Could not follow ${failed.join(', ')}`);
      const next = openable(added);
      if (next && failed.length === 0 && onOpenMedia) {
        setDone({ title: next.title, open: { kind: next.kind, feedId: next.feedId } });
        return;
      }
      say(added.length === 1 ? `Following ${added[0].candidate.title}` : `Following ${added.length} feeds`);
      onClose();
    } catch (err) {
      if (mine === session.current) setError(err instanceof Error && err.message ? err.message : 'Could not follow this.');
    } finally {
      if (mine === session.current) setBusy(false);
    }
  };

  const takeFile = (next: File | undefined) => {
    if (!next) return;
    setFile(next);
    setImported(null);
    setError(null);
  };

  const toggleChecked = (c: ResolveCandidate) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(c.feed_url)) next.delete(c.feed_url);
      else next.add(c.feed_url);
      return next;
    });

  if (!isOpen) return null;

  const addressHint = WAYS.find((w) => w.id === way)?.placeholder ?? WAYS[0]?.placeholder;

  const hint = tab === 'link' ? (looking ? 'Looking…' : '') : searching ? 'Searching…' : '';
  const copy = tab === 'opml' ? OPML_COPY[scope].footer : tab === 'find' ? 'Lighthouse follows the show’s own feed.' : 'Recent items arrive in a moment.';

  const articleOptions = articlesChosen ? (
    <>
      <div className="lh-sub-group">
        <span className="lh-kick">Folder</span>
        <FolderChips categories={categories} value={form.folderId} onChange={(id) => setForm((f) => ({ ...f, folderId: id }))} defaultNew={DEFAULT_FOLDER} onCreate={(title) => createCategory(title)} />
      </div>
      <div className="lh-sub-row">
        <span className="lh-kick">Full text</span>
        <div className="lh-seg" role="group" aria-label="Full text">
          {POLICIES.map((p) => (
            <button
              key={p.value}
              type="button"
              className="lh-sb"
              aria-pressed={form.policy === p.value}
              onClick={() => {
                policyPicked.current = true;
                setForm((f) => ({ ...f, policy: p.value }));
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </>
  ) : null;

  const preview =
    single && !done ? (
      <>
        <CandidateCard c={single} apple={tab === 'link' && isAppleLink(url)} />
        {followingFeedId != null ? null : (
          <>
            {single.kind === 'articles' ? null : <MediaOptions kind={single.kind} form={form} onChange={setForm} withStart />}
            {articleOptions}
          </>
        )}
      </>
    ) : null;

  return createPortal(
    <div className="lh-sub-scrim" data-testid="subscribe-scrim" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div ref={dialogRef} className="lh-sub" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="subscribe-dialog">
        <div className="lh-sub-hd">
          <span className="lh-sub-hd-ic" aria-hidden="true">
            <LineIcon name="follow" size={26} inherit />
          </span>
          <h2 id={titleId}>Add</h2>
          <button type="button" className="lh-x" aria-label="Close" onClick={onClose}>
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="lh-sub-body">
          <WaysIn ways={waysFor(booksOn, scope)} value={way} onPick={chooseWay} onBook={(epub) => void takeBook(epub)} />

          {done ? (
            <div className="lh-sub-result" role="status" data-testid="add-done">
              <b>Added {done.title}</b>
              <span>{done.open.kind === 'channel' ? 'Its videos arrive' : 'Its episodes arrive'} over the next few minutes. Open it now?</span>
            </div>
          ) : null}

          {!done && tab === 'link' ? (
            <>
              <label className="lh-field">
                <GlobeGlyph />
                <input
                  data-first
                  type="text"
                  inputMode="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={addressHint}
                  aria-label="Website or feed address"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && url.trim()) {
                      event.preventDefault();
                      if (lastLooked.current !== url.trim()) void lookAt(url);
                    }
                  }}
                />
                {hint ? <span className="lh-field-hint" aria-live="polite">{hint}</span> : null}
              </label>
              {/^https?:\/\/\S+$/i.test(url.trim()) ? (
                <button type="button" className="lh-ad-back" data-testid="save-for-later" onClick={() => void saveLinkForLater(url.trim()).then((saved) => { if (saved) onClose(); })}>
                  <LineIcon name="readlater" size={16} inherit />
                  Save this link for later
                </button>
              ) : null}
              {several ? (
                <div className="lh-found" role="group" aria-label="Feeds at this address">
                  <p className="lh-ad-lead">This site has {candidates.length} feeds. Pick any:</p>
                  {candidates.map((c, index) => (
                    <CandidateRow key={c.feed_url} c={c} index={index} checked={checked.has(c.feed_url)} form={form} folderTitle={folderTitle} onToggle={() => toggleChecked(c)} />
                  ))}
                </div>
              ) : null}
              {error ? <p className="lh-sub-err" role="alert">{error}</p> : null}
              {looking && !several && candidates.length === 0 ? <PreviewSkeleton /> : null}
              {preview}
              {several ? (
                <>
                  {showsChosen ? <MediaOptions kind="show" form={form} onChange={setForm} withStart={false} /> : null}
                  {channelsChosen ? <MediaOptions kind="channel" form={form} onChange={setForm} withStart={false} /> : null}
                  {articleOptions}
                </>
              ) : null}
            </>
          ) : null}

          {!done && tab === 'find' ? (
            picked ? (
              <>
                <button type="button" className="lh-ad-back" onClick={() => setPicked(null)}>
                  Back to results
                </button>
                {preview}
                {error ? <p className="lh-sub-err" role="alert">{error}</p> : null}
              </>
            ) : (
              <>
                <label className="lh-field">
                  <SearchGlyph />
                  <input
                    data-first
                    type="text"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder="Find a show by name"
                    aria-label="Find a show"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && query.trim().length >= 2) {
                        event.preventDefault();
                        void findShows(query);
                      }
                    }}
                  />
                  {hint ? <span className="lh-field-hint" aria-live="polite">{hint}</span> : null}
                </label>
                {browsing ? (
                  <div className="lh-ad-browse" data-testid="browse">
                    <div className="lh-ad-browse-bar">
                      <span className="lh-ad-lead">Top shows</span>
                      <select aria-label="Country" value={country} onChange={(event) => setCountry(event.target.value)}>
                        {BROWSE_COUNTRIES.map((c) => (
                          <option key={c.code} value={c.code}>{c.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="lh-ad-chips" role="group" aria-label="Category">
                      {BROWSE_CATEGORIES.map((c) => (
                        <button key={c.id || 'all'} type="button" className="lh-ad-chip" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
                          {c.label}
                        </button>
                      ))}
                    </div>
                    {!chart && !topFailed ? (
                      <div className="lh-ad-skel" role="status" aria-label="Loading the chart">
                        {[0, 1, 2, 3].map((i) => <i key={i} />)}
                      </div>
                    ) : null}
                    {topFailed && !chart ? <p className="lh-ad-lead">The chart could not be loaded. Search for a show instead.</p> : null}
                    {chart && chart.length === 0 ? <p className="lh-ad-lead">Nothing in this chart right now.</p> : null}
                  </div>
                ) : null}
                {(browsing ? (chart ?? []).length : results.length) > 0 ? (
                  <ul className="lh-found lh-ad-results" aria-label={browsing ? 'Top shows' : 'Shows'}>
                    {(browsing ? (chart ?? []) : results).map((r, index) => {
                      const c = candidateFromSearch(r);
                      const following = c.subscribed_feed_id != null;
                      const meta = [r.author, r.genre, `${r.episodes} ${r.episodes === 1 ? 'episode' : 'episodes'}`].filter(Boolean).join(' · ');
                      return (
                        <li key={r.feed_url} className="lh-ad-res">
                          {r.artwork_url ? (
                            <img className="lh-ad-art sm" src={r.artwork_url} alt="" decoding="async" loading="lazy" />
                          ) : (
                            <span className="lh-ad-art sm" aria-hidden="true" data-i={index % 6}>{r.title.trim().charAt(0)}</span>
                          )}
                          <span className="lh-ad-row-text">
                            <b className="lh-ad-title">{r.title}</b>
                            <small>{meta}</small>
                          </span>
                          {following ? <FollowingChip /> : null}
                          <button type="button" className="lh-btn" aria-label={`${following ? 'View' : 'Add'} ${r.title}`} onClick={() => setPicked(c)}>
                            {following ? 'View' : 'Add'}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : searched && !searching && !error ? (
                  <p className="lh-ad-lead">No shows match that. Try fewer words, or paste the show&rsquo;s link.</p>
                ) : null}
                {error ? <p className="lh-sub-err" role="alert">{error}</p> : null}
              </>
            )
          ) : null}

          {tab === 'opml' ? (
            <>
              <input
                ref={fileInput}
                type="file"
                accept=".opml,.xml,text/xml"
                hidden
                aria-label="OPML file"
                data-testid="opml-file"
                onChange={(event) => {
                  takeFile(event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
              {imported ? (
                <div className="lh-sub-result" role="status">
                  <b>{imported.message || 'Imported'}</b>
                  <span>{OPML_COPY[scope].arrive}</span>
                </div>
              ) : (
                <button
                  type="button"
                  className="lh-drop"
                  data-over={over}
                  onClick={() => fileInput.current?.click()}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setOver(true);
                  }}
                  onDragLeave={() => setOver(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setOver(false);
                    takeFile(event.dataTransfer.files?.[0]);
                  }}
                >
                  <LineIcon name="importopml" size={28} />
                  <b>{file ? file.name : 'Choose an OPML file'}</b>
                  <span>{file ? `${Math.max(1, Math.round(file.size / 1024))} KB. Choose another to replace it.` : 'or drop it here. Most feed readers and podcast apps can export one.'}</span>
                </button>
              )}
              {!imported && opmlKind !== 'articles' ? <MediaOptions kind={opmlKind} form={form} onChange={setForm} withStart={false} /> : null}
              {error ? <p className="lh-sub-err" role="alert">{error}</p> : null}
            </>
          ) : null}
        </div>

        <div className="lh-sub-ft">
          <span className="lh-sub-ft-copy">{copy}</span>
          {imported ? null : (
            <button type="button" className="lh-btn" onClick={onClose}>
              {done ? 'Not now' : 'Cancel'}
            </button>
          )}
          <button type="button" className="lh-btn primary" disabled={!canSubmit || busy} onClick={() => void submit()} data-testid="subscribe-submit">
            {busy ? 'Working…' : primary}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
