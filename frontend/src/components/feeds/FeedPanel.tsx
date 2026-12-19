/**
 * @file FeedPanel.tsx
 * @description Edit feed in the side panel: it leads with what is wrong and the fix in words (Failing: what the server answers, "Retry now", "Find the new feed"; Quiet: how long, "Check now"), then Name, Feed address, Folder chips and the behaviour switches. There is no Save button: each change goes out as it is made (text after a short pause) and the footer says "Saved".
 * With archive.today allowed (Settings, Reading) an article feed gets "Full text from archive.today" (`content_source`): its
 * newest snapshot there first, then the site.
 * A feed fetched with a stored password or cookie says so under Advanced, with Forget (the API never sends the values back, only `has_password` / `has_cookie`).
 * `openFeedPanel(feed)` puts it in the shell's side panel; the Feeds view's rows and the feed menu's Feed settings / Move to folder / Rename use it.
 * Used by: FeedsView, MenusHost.
 */
/* eslint-disable react-refresh/only-export-components -- the panel exports its openers and hooks beside the component; hot reload falls back to a full reload */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/api/client';
import { hueVar } from '@frameer/lib/hues';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { classifyFeedHealth, describeFeedError, formatAgo, formatNextIn } from '@/lib/feed-health';
import { createAutoSaver, type AutoSaver, type SaveStatus } from '@/lib/autosave';
import { useFeedsStore } from '@/stores/feeds';
import { useFeedHue } from '@/stores/hues';
import { useFeedsViewStore } from '@/stores/feedsView';
import { useMenusStore } from '@/stores/menus';
import { useModulesStore } from '@/stores/modules';
import { closeSidePanelIf, openSidePanel } from '@/stores/shell';
import type { ContentFetchPolicy, ContentSource, DiscoveredFeed, Feed } from '@/types/api';
import { FolderChips } from './FolderChips';
import './feeds.css';

export const FEED_PANEL_ID = 'feed';

const POLICY_LABEL: Record<ContentFetchPolicy, string> = { rss_only: 'Feed only', on_demand: 'On open', always: 'Always' };

/** What the server sends this feed when it fetches it. The values stay on the server; the API only says whether there are any. */
function storedSecretsLine(feed: Pick<Feed, 'has_password' | 'has_cookie'>): string {
  const what = feed.has_password && feed.has_cookie ? 'a password and a cookie' : feed.has_password ? 'a password' : 'a cookie';
  return `Fetched with ${what} kept on your server, never shown here.`;
}

/** Open the feed in the side panel. */
export function openFeedPanel(feed: Pick<Feed, 'id' | 'title'>) {
  useFeedsViewStore.getState().setPanelFeedId(feed.id);
  openSidePanel({
    id: FEED_PANEL_ID,
    title: 'Feed settings',
    content: <FeedPanel key={feed.id} feedId={feed.id} onClose={closeFeedPanel} />,
  });
}

export function closeFeedPanel() {
  useFeedsViewStore.getState().setPanelFeedId(null);
  closeSidePanelIf(FEED_PANEL_ID);
}

function useAutosave(feedId: string) {
  const [status, setStatus] = useState<{ value: SaveStatus; error?: string }>({ value: 'idle' });
  const saver = useRef<AutoSaver | null>(null);

  useEffect(() => {
    const instance = createAutoSaver({
      save: (patch) => useFeedsStore.getState().updateFeed(feedId, patch as Partial<Feed>),
      onStatus: (value, error) => setStatus({ value, error }),
    });
    saver.current = instance;
    return () => {
      // Whatever is still waiting goes out as the panel leaves.
      void instance.flush();
      instance.dispose();
      saver.current = null;
    };
  }, [feedId]);

  return {
    status,
    save: (patch: Record<string, unknown>, immediate = false) => saver.current?.queue(patch, immediate),
    retry: () => void saver.current?.retry(),
  };
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="lh-tg" onClick={() => onChange(!on)}>
      {label}
      <span className="lh-fsw" aria-hidden="true" />
    </button>
  );
}

export function FeedPanel({ feedId, onClose }: { feedId: string; onClose: () => void }) {
  const feed = useFeedsStore((s) => s.feeds.find((f) => f.id === feedId));
  const categories = useFeedsStore((s) => s.categories);
  const hue = useFeedHue(feedId);
  const { status, save, retry } = useAutosave(feedId);

  const [title, setTitle] = useState(feed?.title ?? '');
  const [feedUrl, setFeedUrl] = useState(feed?.feed_url ?? '');
  const [siteUrl, setSiteUrl] = useState(feed?.site_url ?? '');
  const [categoryId, setCategoryId] = useState<string | null>(feed?.category?.id ?? null);
  const [policy, setPolicy] = useState<ContentFetchPolicy>(feed?.content_fetch_policy || (feed?.crawler ? 'always' : 'rss_only'));
  const [contentSource, setContentSource] = useState<ContentSource>(feed?.content_source ?? 'site');
  const archiveToday = useModulesStore((s) => s.modules.archiveToday);
  const [hideGlobally, setHideGlobally] = useState(!!feed?.hide_globally);
  const [paused, setPaused] = useState(!!feed?.disabled);
  const [scraper, setScraper] = useState(feed?.scraper_rules ?? '');
  const [blocklist, setBlocklist] = useState(feed?.blocklist_rules ?? '');
  const [userAgent, setUserAgent] = useState(feed?.user_agent ?? '');
  const [advanced, setAdvanced] = useState(false);
  const [policyMenu, setPolicyMenu] = useState<{ x: number; y: number; opener: HTMLElement } | null>(null);
  const [checking, setChecking] = useState(false);
  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<DiscoveredFeed[] | null>(null);

  // The feed was unfollowed (here, or from a menu): nothing left to edit.
  useEffect(() => {
    if (!feed) onClose();
  }, [feed, onClose]);

  // Read once on open: the panel shows the health as of when it was opened.
  const [now] = useState(() => Date.now());
  const health = feed ? classifyFeedHealth({ ...feed, disabled: paused }, now) : null;
  if (!feed || !health) return null;

  const retryNow = async () => {
    setChecking(true);
    try {
      await useFeedsStore.getState().refreshFeed(feed.id);
      await useFeedsStore.getState().fetchFeeds();
    } finally {
      setChecking(false);
    }
  };

  const findNewFeed = async () => {
    setSearching(true);
    setCandidates(null);
    try {
      const address = feed.site_url || feed.feed_url;
      const found = await api.discoverFeeds(address);
      setCandidates(found.filter((candidate) => candidate.url !== feed.feed_url));
    } catch {
      setCandidates([]);
    } finally {
      setSearching(false);
    }
  };

  const applyAddress = (address: string) => {
    setFeedUrl(address);
    setCandidates(null);
    save({ feed_url: address }, true);
    // The next check uses the new address; the panel shows how it went.
    window.setTimeout(() => void retryNow(), 400);
  };

  const policyNodes: MenuNode[] = (Object.keys(POLICY_LABEL) as ContentFetchPolicy[]).map((value) => ({
    type: 'item',
    id: `policy-${value}`,
    label: POLICY_LABEL[value],
    onSelect: () => {
      setPolicy(value);
      save({ content_fetch_policy: value, crawler: value === 'always' }, true);
    },
  }));

  const host = (() => {
    try {
      return new URL(feed.site_url || feed.feed_url).host;
    } catch {
      return feed.site_url || feed.feed_url;
    }
  })();

  // The title links to the site, only for a web address.
  const siteHref = /^https?:\/\//i.test(feed.site_url) ? feed.site_url : null;
  const siteHost = (() => {
    try {
      return siteHref ? new URL(siteHref).host.replace(/^www\./, '') : '';
    } catch {
      return '';
    }
  })();

  let note: ReactNode = null;
  if (health.state === 'failing') {
    const why = describeFeedError(feed.parsing_error_message, feed.feed_url);
    const days = health.failingDays;
    const lead = days === null ? 'Failing.' : days === 0 ? 'Failing since today.' : `Failing for ${days} ${days === 1 ? 'day' : 'days'}.`;
    note = (
      <div className="lh-fp-note failing" role="group" aria-label="What is wrong" data-testid="feed-problem">
        <b>{lead}</b> {why.text} {why.moved ? 'The site may have moved its feed.' : 'It may pass; you can try again now.'}
        <div className="lh-fp-acts">
          <button type="button" className="lh-linkbtn" onClick={() => void findNewFeed()} disabled={searching}>
            {searching ? 'Looking…' : 'Find the new feed'}
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" className="lh-linkbtn" onClick={() => void retryNow()} disabled={checking}>
            {checking ? 'Checking…' : 'Retry now'}
          </button>
        </div>
        {candidates ? (
          candidates.length > 0 ? (
            <div className="lh-fp-found" role="group" aria-label="Feeds found">
              {candidates.map((candidate) => (
                <button key={candidate.url} type="button" onClick={() => applyAddress(candidate.url)}>
                  {candidate.title}
                  <small>{candidate.url}</small>
                </button>
              ))}
            </div>
          ) : (
            <p style={{ margin: '8px 0 0' }}>Nothing found at {host}. Check the address by hand below.</p>
          )
        ) : null}
      </div>
    );
  } else if (health.state === 'quiet' || health.state === 'slow') {
    const days = health.quietDays;
    const lead =
      days === null ? 'No stories yet.' : health.state === 'quiet' ? `No new story for ${days} days.` : `Posts rarely. The last story was ${days} days ago.`;
    note = (
      <div className="lh-fp-note quiet" role="group" aria-label="What is wrong" data-testid="feed-problem">
        <b>{lead}</b> {health.state === 'quiet' ? 'It may have stopped publishing, or moved.' : 'Nothing is wrong with the feed.'}
        <div className="lh-fp-acts">
          <button type="button" className="lh-linkbtn" onClick={() => void retryNow()} disabled={checking}>
            {checking ? 'Checking…' : 'Check now'}
          </button>
          {health.state === 'quiet' ? (
            <>
              <span aria-hidden="true">·</span>
              <button type="button" className="lh-linkbtn" onClick={() => void findNewFeed()} disabled={searching}>
                {searching ? 'Looking…' : 'Find the new feed'}
              </button>
            </>
          ) : null}
        </div>
        {candidates ? (
          candidates.length > 0 ? (
            <div className="lh-fp-found" role="group" aria-label="Feeds found">
              {candidates.map((candidate) => (
                <button key={candidate.url} type="button" onClick={() => applyAddress(candidate.url)}>
                  {candidate.title}
                  <small>{candidate.url}</small>
                </button>
              ))}
            </div>
          ) : (
            <p style={{ margin: '8px 0 0' }}>Nothing else found at {host}.</p>
          )
        ) : null}
      </div>
    );
  } else if (health.state === 'paused') {
    note = (
      <div className="lh-fp-note paused" role="group" aria-label="What is wrong" data-testid="feed-problem">
        <b>Paused.</b> No new stories arrive while updates are off.
        <div className="lh-fp-acts">
          <button
            type="button"
            className="lh-linkbtn"
            onClick={() => {
              setPaused(false);
              save({ disabled: false }, true);
            }}
          >
            Resume updates
          </button>
        </div>
      </div>
    );
  }

  const statusText = status.value === 'saving' ? 'Saving…' : status.value === 'saved' ? 'Saved' : status.value === 'error' ? 'Could not save.' : '';
  const checked = feed.checked_at ? `Last checked ${formatAgo(feed.checked_at, now)}` : 'Not checked yet';
  const next = formatNextIn(feed.next_check_at, now);

  return (
    <div className="lh-fp" data-testid="feed-panel">
      <div className="lh-side-head">
        <span className="lh-fav" style={{ width: 22, height: 22, borderRadius: 7, background: hueVar(hue, 'fill'), boxShadow: `0 0 0 1.5px ${hueVar(hue, 'stroke')}` }}>
          <FeedIcon feedId={feed.id} iconId={feed.icon?.icon_id} size={20} />
        </span>
        <h2 className="lh-fp-title">
          {feed.title}
          {siteHref ? (
            <>
              {" "}
              <a href={siteHref} target="_blank" rel="noopener noreferrer" data-testid="feed-panel-site-link" style={{ color: "var(--coral-ink)", fontWeight: 500 }}>
                {siteHost} ↗
              </a>
            </>
          ) : null}
        </h2>
        <button type="button" className="lh-tb" aria-label="Close panel" title="Close panel" onClick={onClose} data-testid="panel-close">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      <div className="lh-fp-body">
        {note}

        <label className="lh-fp-lbl">
          Name
          <input
            className="lh-fp-in"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              if (event.target.value.trim()) save({ title: event.target.value.trim() });
            }}
          />
        </label>
        <label className="lh-fp-lbl">
          Site
          <input
            className="lh-fp-in mono"
            value={siteUrl}
            spellCheck={false}
            placeholder="https://example.com"
            data-testid="feed-panel-site"
            onChange={(event) => {
              setSiteUrl(event.target.value);
              save({ site_url: event.target.value.trim() });
            }}
          />
        </label>
        <label className="lh-fp-lbl">
          Feed address
          <input
            className="lh-fp-in mono"
            value={feedUrl}
            spellCheck={false}
            onChange={(event) => {
              setFeedUrl(event.target.value);
              if (event.target.value.trim()) save({ feed_url: event.target.value.trim() });
            }}
          />
        </label>

        <div className="lh-fp-k">Folder</div>
        <FolderChips
          small
          categories={categories}
          value={categoryId}
          onChange={(id) => {
            setCategoryId(id);
            save({ category_id: id }, true);
          }}
          onCreate={(name) => useFeedsStore.getState().createCategory(name)}
        />

        <div className="lh-fp-k">Behaviour</div>
        <button
          type="button"
          className="lh-tg"
          aria-haspopup="menu"
          aria-expanded={policyMenu !== null}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setPolicyMenu({ x: rect.right - 200, y: rect.bottom + 4, opener: event.currentTarget });
          }}
        >
          Fetch the full article
          <span className="lh-tg-v">{POLICY_LABEL[policy]} ›</span>
        </button>
        {policyMenu ? <Menu nodes={policyNodes} ariaLabel="Fetch the full article" x={policyMenu.x} y={policyMenu.y} restoreFocus={policyMenu.opener} onClose={() => setPolicyMenu(null)} /> : null}
        {archiveToday && (feed.kind ?? 'articles') === 'articles' && (feed.source_type ?? 'rss') === 'rss' ? (
          <Switch
            label="Full text from archive.today"
            on={contentSource === 'archive_today'}
            onChange={(next) => {
              const value: ContentSource = next ? 'archive_today' : 'site';
              setContentSource(value);
              save({ content_source: value }, true);
            }}
          />
        ) : null}
        <Switch
          label="Leave out of Today and Unread"
          on={hideGlobally}
          onChange={(next) => {
            setHideGlobally(next);
            save({ hide_globally: next }, true);
          }}
        />
        <Switch
          label="Pause updates"
          on={paused}
          onChange={(next) => {
            setPaused(next);
            save({ disabled: next }, true);
          }}
        />
        <button type="button" className="lh-tg" aria-expanded={advanced} onClick={() => setAdvanced((v) => !v)} style={{ color: 'var(--ink-2)' }}>
          Advanced: scraper rules, user agent
          <span style={{ marginLeft: 'auto' }}>{advanced ? '⌄' : '›'}</span>
        </button>
        {advanced ? (
          <>
            <label className="lh-fp-lbl">
              Hide entries matching
              <textarea
                className="lh-fp-in mono"
                value={blocklist}
                spellCheck={false}
                placeholder="One pattern per line, matched against title and link"
                onChange={(event) => {
                  setBlocklist(event.target.value);
                  save({ blocklist_rules: event.target.value });
                }}
              />
            </label>
            <label className="lh-fp-lbl">
              Scraper rules
              <textarea
                className="lh-fp-in"
                value={scraper}
                spellCheck={false}
                onChange={(event) => {
                  setScraper(event.target.value);
                  save({ scraper_rules: event.target.value });
                }}
              />
            </label>
            <label className="lh-fp-lbl">
              User agent
              <input
                className="lh-fp-in mono"
                value={userAgent}
                spellCheck={false}
                onChange={(event) => {
                  setUserAgent(event.target.value);
                  save({ user_agent: event.target.value });
                }}
              />
            </label>
            {feed.has_password || feed.has_cookie ? (
              <div className="lh-fp-lbl" data-testid="feed-secrets">
                Sign-in
                <span>
                  {storedSecretsLine(feed)}{' '}
                  <button type="button" className="lh-linkbtn" onClick={() => save({ password: null, cookie: null }, true)}>
                    Forget
                  </button>
                </span>
              </div>
            ) : null}
          </>
        ) : null}

        <div className="lh-fp-foot">
          <div className="lh-fp-status" role="status" aria-live="polite" data-status={status.value} data-testid="feed-save-status">
            {statusText}
            {status.value === 'error' ? (
              <>
                {' '}
                <button type="button" className="lh-linkbtn" onClick={retry}>
                  Retry
                </button>
              </>
            ) : null}
          </div>
          <span>
            {checked}
            {next ? ` · ${next}` : ''}
          </span>
          <div>
            <button type="button" className="lh-linkbtn danger" onClick={() => useMenusStore.getState().requestUnfollow(feed)}>
              Unfollow
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
