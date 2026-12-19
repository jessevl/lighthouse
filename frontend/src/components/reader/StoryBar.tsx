/**
 * @file StoryBar.tsx
 * @description The one story bar: one action list in one order, drawn in two skins. `docked` sits in the stage bar beside the list, and across the top of the desktop full view; `phone` is the e-book reader's capsule across the top (Back, Previous and Next | Listen, Read later, Aa | More), one row on the shared glass, nothing at the foot. Order: Exit, Prev/Next, Where | Listen, Reader view, Discussion | Read later, Share | Aa, More. Read later is the one keep button (the ribbon fills when kept); there is no star. The docked skin folds by its own width (one ResizeObserver): the crumb shrinks first, then actions move into More in the order of lib/story-actions, and More says how many are waiting. Reading settings is the Aa button; the dark switch and Story details live in Reading settings and More.
 * Used by: DockedBar (docked), ArticleReader (docked in the full view, phone).
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { LineIcon, type LineName } from '@/icons/LineIcon';
import { hueVar } from '@frameer/lib/hues';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { useFeedHue } from '@/stores/hues';
import { useIsReadLater } from '@/lib/read-later';
import { barActions, foldActions, type BarId, type DroppableId } from '@/lib/story-actions';
import type { ReaderBarSession } from '@/stores/readerBar';
import type { Entry } from '@/types/api';
import { StoryMoreMenu, runStoryAction } from './MoreList';
import './story-bar.css';
import './capsule.css';

export type StoryBarSkin = 'docked' | 'phone';

export interface StoryBarProps {
  skin: StoryBarSkin;
  /** Null while no story has published its state: the bar draws Previous and Next, disabled. */
  session: ReaderBarSession | null;
  /** The reading settings are open (Aa shows pressed). */
  settingsOpen: boolean;
  /** Docked: show Exit even when the stage is not narrow. */
  showExit?: boolean;
  /** Docked, with Exit: words beside the arrow ("Back to Today"). */
  exitLabel?: string;
  /** Docked: a place the crumb starts at ("Today"), before the folder and the feed. */
  crumbLead?: string;
  /** Docked: the Today section the story was opened from ("Top stories"); it stands where the folder would in the crumb. */
  crumbSection?: string;
  /** Phone: More opens the sheet the caller owns. */
  onMore?: () => void;
}

/** Space and Enter on a bar button press the button: the reader's keyboard hook would turn them into page turns. */
const pressKeysStayHere = (event: ReactKeyboardEvent) => {
  if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
};

const TEST_IDS: Record<string, string> = {
  exit: 'bar-exit', prev: 'bar-prev', next: 'bar-next', listen: 'bar-listen', readerview: 'bar-reader-view', discussion: 'bar-discussion', readlater: 'bar-read-later', share: 'bar-share', aa: 'bar-panel', more: 'bar-more' 
};

interface BtnProps {
  icon?: LineName;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  busy?: boolean;
  testId?: string;
  className?: string;
  badge?: number;
  size?: number;
  expanded?: boolean;
  haspopup?: 'menu' | 'dialog';
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  children?: React.ReactNode;
}

function Btn({ icon, label, pressed, disabled, busy, testId, className, badge, size = 20, expanded, haspopup, onClick, children }: BtnProps) {
  return (
    <button
      type="button"
      className={`lh-sbtn${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-busy={busy || undefined}
      aria-haspopup={haspopup}
      aria-expanded={expanded}
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
    >
      {icon ? <LineIcon name={icon} size={size} inherit /> : children}
      {badge ? (
        <span className="lh-sdot" aria-hidden="true">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

/** The feed's favicon in a ring of its hue. */
export function FeedRing({ entry, size = 13 }: { entry: Entry; size?: number }) {
  const hue = useFeedHue(entry.feed_id);
  return (
    <span className="lh-sfav" style={{ ['--ring' as string]: hueVar(hue, 'stroke') }} aria-hidden="true">
      <FeedIcon feedId={entry.feed_id} iconId={entry.feed?.icon?.icon_id} size={size} />
    </span>
  );
}

/** Where the story came from: (Today ›) folder › favicon Feed · title. The title shrinks first, then the folder, then the feed ellipsises. */
function Crumb({ entry, lead, section }: { entry: Entry; lead?: string; section?: string }) {
  const folder = section ?? entry.feed?.category?.title;
  return (
    <nav className="lh-scrumb" aria-label="Where this story came from" data-testid="story-crumb">
      {lead || folder ? (
        <span className="lh-scrumb-path">
          {lead ? (
            <>
              <span className="lh-scrumb-folder" data-testid="crumb-lead">{lead}</span>
              <span className="lh-scrumb-sep" aria-hidden="true">›</span>
            </>
          ) : null}
          {folder ? (
            <>
              <span className="lh-scrumb-folder" title={folder}>{folder}</span>
              <span className="lh-scrumb-sep" aria-hidden="true">›</span>
            </>
          ) : null}
        </span>
      ) : null}
      <FeedRing entry={entry} />
      <b className="lh-scrumb-feed" title={entry.feed?.title}>{entry.feed?.title}</b>
    </nav>
  );
}

function PrevNext({ session, ids }: { session: ReaderBarSession | null; ids: Record<string, string> }) {
  return (
    <div className="lh-spill" role="group" aria-label="Previous and next story">
      <button type="button" className="lh-sbtn" aria-label="Previous story" title="Previous (K)" disabled={!session?.hasPrevious} data-testid={ids.prev} onClick={() => session?.actions.previous()}>
        <LineIcon name="chevup" size={16} inherit />
      </button>
      <button type="button" className="lh-sbtn" aria-label="Next story" title="Next (J)" disabled={!session?.hasNext} data-testid={ids.next} onClick={() => session?.actions.next()}>
        <LineIcon name="chevdown" size={16} inherit />
      </button>
    </div>
  );
}

/** What a worded exit ("Back to Today") takes beyond the 34 px X. */
const EXIT_LABEL_PX = 96;

const DROPPABLE: DroppableId[] = ['listen', 'readerview', 'discussion', 'readlater', 'share'];

function DesktopBar({ session, settingsOpen, showExit, exitLabel, crumbLead, crumbSection }: StoryBarProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [moreEl, setMoreEl] = useState<HTMLButtonElement | null>(null);
  const [hidden, setHidden] = useState<DroppableId[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const ids = TEST_IDS;
  const entry = session?.entry;
  const readLater = useIsReadLater(entry?.id ?? '');

  const groups = barActions({ canUseReaderView: session?.canUseReaderView ?? false, hasComments: session?.hasComments ?? false, canListen: session?.canListen });
  const present = groups.flat().filter((id): id is DroppableId => (DROPPABLE as string[]).includes(id));
  const presentKey = present.join();

  // One observer on the bar: it is as wide as its grid cell, or as the full view.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const box = root;
    const measure = () => {
      const exit = !!showExit || root.closest('[data-stage-layout="narrow"]') !== null;
      // A worded exit takes more room than the X
      const width = box.clientWidth - (exit && exitLabel ? EXIT_LABEL_PX : 0);
      const next = foldActions({ width, hasExit: exit, present: presentKey ? (presentKey.split(',') as DroppableId[]) : [] });
      setHidden((prev) => (prev.join() === next.join() ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [showExit, exitLabel, presentKey]);

  const shown = (id: BarId) => !hidden.includes(id as DroppableId);
  const act = (id: string) => () => session && runStoryAction(id, session);
  const aaPressed = settingsOpen;

  const openMore = () => {
    if (menu) {
      setMenu(null);
      return;
    }
    const rect = moreEl?.getBoundingClientRect();
    if (!rect) return;
    setMenu({ x: rect.right - 284, y: rect.bottom + 6 });
  };

  const body: React.ReactNode[] = [];
  groups.forEach((group, index) => {
    const parts: React.ReactNode[] = [];
    for (const id of group) {
      if (id === 'exit') {
        parts.push(
          exitLabel ? (
            <button key="exit" type="button" className="lh-sbtn lh-sexit lh-sexit-worded" aria-label={exitLabel} title={exitLabel} data-testid={ids.exit} onClick={act('close')}>
              <LineIcon name="back" size={16} inherit />
              <span>{exitLabel}</span>
            </button>
          ) : (
            <Btn key="exit" icon="close" size={18} label="Close" className="lh-sexit" testId={ids.exit} onClick={act('close')} />
          ),
        );
      } else if (id === 'prevnext') {
        parts.push(<PrevNext key="pn" session={session} ids={ids} />);
      } else if (id === 'where') {
        if (entry) parts.push(<Crumb key="where" entry={entry} lead={crumbLead} section={crumbSection} />);
      } else if (id === 'aa') {
        parts.push(<Btn key="aa" label="Reading settings" pressed={aaPressed} testId={ids.aa} onClick={() => session?.actions.togglePanel()}><span className="aa">Aa</span></Btn>);
      } else if (id === 'more') {
        parts.push(
          <button
            key="more"
            ref={setMoreEl}
            type="button"
            className="lh-sbtn"
            aria-label={hidden.length > 0 ? `More, ${hidden.length} more ${hidden.length === 1 ? 'action' : 'actions'}` : 'More'}
            title="More"
            aria-haspopup="menu"
            aria-expanded={menu !== null}
            data-testid={ids.more}
            disabled={!session}
            onClick={openMore}
          >
            <LineIcon name="more" size={20} inherit />
            {hidden.length > 0 ? (
              <span className="lh-sdot" data-testid="more-badge" aria-hidden="true">
                {hidden.length}
              </span>
            ) : null}
          </button>,
        );
      } else if (shown(id) && session) {
        const props = actionProps(id, session, readLater);
        parts.push(<Btn key={id} {...props} testId={ids[id]} onClick={act(id)} />);
      }
    }
    body.push(<div key={`g${index}`} className="lh-sgroup" data-group={index}>{parts}</div>);
    if ((index === 1 || index === 2) && group.some((id) => shown(id))) body.push(<span key={`vs${index}`} className="lh-svs" aria-hidden="true" />);
  });

  return (
    <div
      ref={rootRef}
      className="lh-sbar"
      data-skin="docked"
      data-exit={showExit ? 'true' : undefined}
      data-testid="story-bar"
      onKeyDown={pressKeysStayHere}
    >
      {body}
      {menu && session ? (
        <StoryMoreMenu
          session={session}
          hidden={hidden}
          surface={showExit ? 'full' : 'pane'}
          x={menu.x}
          y={menu.y}
          restoreFocus={moreEl}
          toggleAnchor={moreEl}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </div>
  );
}

/** Label, icon and toggle state of a droppable action. */
function actionProps(id: BarId, session: ReaderBarSession, readLater: boolean): Pick<BtnProps, 'icon' | 'label' | 'pressed' | 'busy' | 'disabled'> {
  switch (id) {
    case 'listen':
      return session.isPreparingListen
        ? { icon: 'listen', label: 'Your server is voicing it…', pressed: true, busy: true }
        : { icon: 'listen', label: 'Listen', pressed: session.isListening };
    case 'readerview':
      return { icon: 'readerview', label: 'Reader view', pressed: session.isReaderView, busy: session.isLoadingReader, disabled: session.isLoadingReader };
    case 'discussion':
      return { icon: 'discussion', label: 'Discussion', pressed: session.discussionShown };
    case 'readlater':
      return { icon: 'readlater', label: 'Read later', pressed: readLater };
    default:
      return { icon: 'share', label: 'Share' };
  }
}

function PhoneBar({ session, settingsOpen, onMore }: StoryBarProps) {
  const readLater = useIsReadLater(session?.entry.id ?? '');
  if (!session) return null;
  const { actions } = session;
  const listening = session.isListening || !!session.isPreparingListen;

  return (
    <div className="lh-capsule lh-capsule-phone" role="toolbar" aria-label="Story controls" data-testid="reader-capsule" data-skin="phone" onKeyDown={pressKeysStayHere}>
      <button type="button" className="qb" aria-label="Back" title="Back" data-testid="bar-exit" onClick={actions.close}>
        <LineIcon name="back" size={18} inherit />
      </button>
      <div className="lh-cap-pn" role="group" aria-label="Previous and next story" data-testid="reader-header">
        <button type="button" className="qb" aria-label="Previous story" title="Previous story" disabled={!session.hasPrevious} data-testid="bar-prev" onClick={actions.previous}>
          <LineIcon name="chevup" size={16} inherit />
        </button>
        <button type="button" className="qb" aria-label="Next story" title="Next story" disabled={!session.hasNext} data-testid="bar-next" onClick={actions.next}>
          <LineIcon name="chevdown" size={16} inherit />
        </button>
      </div>
      <span className="vs" aria-hidden="true" />
      {session.canListen !== false ? (
        <button type="button" className="qb" aria-pressed={listening} aria-busy={session.isPreparingListen || undefined} aria-label={session.isPreparingListen ? 'Your server is voicing it…' : 'Listen'} title="Listen" data-testid="bar-listen" onClick={actions.listen}>
          <LineIcon name="listen" size={20} inherit />
        </button>
      ) : null}
      <button type="button" className="qb" aria-pressed={readLater} aria-label="Read later" title="Read later" data-testid="bar-read-later" onClick={() => runStoryAction('readlater', session)}>
        <LineIcon name="readlater" size={20} inherit />
      </button>
      <button type="button" className="qb lh-cap-aa" aria-pressed={settingsOpen} aria-label="Reading settings" title="Reading settings" data-testid="bar-panel" onClick={actions.togglePanel}>
        Aa
      </button>
      <span className="vs" aria-hidden="true" />
      <button type="button" className="qb" aria-haspopup="dialog" aria-label="More" title="More" data-testid="bar-more" onClick={onMore}>
        <LineIcon name="more" size={20} inherit />
      </button>
    </div>
  );
}

export function StoryBar(props: StoryBarProps) {
  return props.skin === 'phone' ? <PhoneBar {...props} /> : <DesktopBar {...props} />;
}
