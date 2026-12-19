/**
 * @file IssuesMenu.tsx
 * @description The Issues list: "New edition now" first (`edition-new`; binds the unread stories into a fresh edition on top of the day's, disabled offline, hint "From your N unread stories"), then "Today · Saturday 14 March", then the earlier issues the server keeps (14), each with "41 stories", fetched when the list opens. Issues are told apart by id (the bind time), so a date can have several: then, and for a manual edition, the label adds the time ("Saturday 14 March · 14:30"). Picking Today goes back to the current edition; picking an issue shows it in the paper's pages (`openIssue`).
 * Desktop: `IssuesButton` is the date in Today's bar (test id `edition-issues`), opening the app's context menu under it; each item is `edition-issue` with `data-date` and `data-issue` (the id). Phone: `IssuesSheet` is the same list as a PhoneSheet, opened by `IssuesPhoneButton`, the date line in Today's bar. `BackToToday` is the pill that sits first on the right of the bar while a past issue is shown.
 * Used by: EditionBar.
 */
/* eslint-disable react-refresh/only-export-components -- the issue-row hooks and hint helper are shared with other Today surfaces and live with the menu they feed (hot reload falls back to a full reload) */
import { useEffect, useMemo, useState } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { PhoneSheet } from '@/components/shell/mobile/PhoneSheet';
import { useEffectiveOfflineState } from '@/hooks/useEffectiveOfflineState';
import { api } from '@/api/client';
import { issueIdOf, loadBinding } from '@/lib/edition/persist';
import { dateLabel, timeLabel } from '@/lib/edition/schedule';
import type { EditionKind, IssueInfo } from '@/lib/edition/types';
import { useEditionStore } from '@/stores/edition';
import { useFeedsStore } from '@/stores/feeds';
import { isArticleFeed } from '@/lib/feed-kind';

export interface IssueRow {
  /** The issue's id (its bind time); `openIssue` takes it. */
  id: string;
  /** The period, `YYYY-MM-DD`. */
  date: string;
  /** "Today · Saturday 14 March" or "Friday 13 March"; with " · 14:30" when the date has more than one issue or the issue is manual. */
  label: string;
  /** "41 stories" (", made by you" for a manual edition); "Made by you" for a manual Today, else none for Today. */
  hint: string | null;
  today: boolean;
  /** The issue on show. */
  current: boolean;
}

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/** The unread stories the feeds report (hidden feeds left out), or null while the counters are not known. */
export function useUnreadTotal(): number | null {
  const counters = useFeedsStore((s) => s.counters);
  const feeds = useFeedsStore((s) => s.feeds);
  return useMemo(() => {
    if (!counters?.unreads) return null;
    const hidden = new Set(feeds.filter((f) => f.hide_globally || !isArticleFeed(f)).map((f) => f.id));
    return Object.entries(counters.unreads).reduce((n, [id, c]) => (hidden.has(id) ? n : n + (c ?? 0)), 0);
  }, [counters, feeds]);
}

/** "From your 41 unread stories", or without the number while it is not known. */
export const newEditionHint = (unread: number | null): string => (unread != null && unread > 0 ? `From your ${count(unread, 'unread story', 'unread stories')}` : 'From your unread stories');

/** The earlier issues, asked of the server each time `open` turns true (none offline). */
function useEarlierIssues(open: boolean): IssueInfo[] {
  const [list, setList] = useState<IssueInfo[]>([]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    api
      .getTodayIssues()
      .then((l) => live && setList(l))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [open]);
  return list;
}

/** The rows of the list. */
export function useIssueRows(open: boolean): IssueRow[] {
  const issue = useEditionStore((s) => s.issue);
  const shown = useEditionStore((s) => s.binding);
  const earlier = useEarlierIssues(open);
  return useMemo(() => {
    if (!open) return [];
    // While a past issue is shown the store holds that issue: Today's is the one kept for the current edition.
    const today = issue ? loadBinding() : shown;
    const past = earlier.filter((i) => !today || i.id !== issueIdOf(today));
    const perDate = new Map<string, number>();
    for (const d of [...(today ? [today.date] : []), ...past.map((i) => i.date)]) perDate.set(d, (perDate.get(d) ?? 0) + 1);
    const kindName = (kind: EditionKind | undefined) => (kind === 'evening' ? 'Evening · ' : kind === 'weekend' ? 'The Weekend · ' : '');
    const named = (date: string, boundAt: number, manual: boolean, kind?: EditionKind) =>
      `${kindName(kind)}${manual || kind === 'evening' || (perDate.get(date) ?? 0) > 1 ? `${dateLabel(date)} · ${timeLabel(boundAt)}` : dateLabel(date)}`;
    const rows: IssueRow[] = [];
    if (today) rows.push({ id: issueIdOf(today), date: today.date, label: `Today · ${named(today.date, today.boundAt, today.manual === true, today.kind)}`, hint: today.manual ? 'Made by you' : null, today: true, current: issue === null });
    for (const i of past) {
      const hint = `${count(i.stories, 'story', 'stories')}${i.manual ? ', made by you' : ''}`;
      rows.push({ id: i.id, date: i.date, label: named(i.date, i.boundAt, i.manual, i.kind), hint, today: false, current: issue === i.id });
    }
    return rows;
  }, [open, issue, shown, earlier]);
}

function pick(row: IssueRow) {
  const store = useEditionStore.getState();
  if (row.today) void store.backToToday();
  else void store.openIssue(row.id);
}

const rowName = (row: IssueRow) => (row.hint ? `${row.label}, ${row.hint}` : row.label);

/** The date in Today's bar, as the button that opens the Issues menu. `suffix` is the quiet text after it. */
export function IssuesButton({ date, suffix }: { date: string; suffix: string }) {
  const [open, setOpen] = useState(false);
  // The button lives in state, not a ref, so the menu can be placed from it while rendering.
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const rows = useIssueRows(open);
  const unread = useUnreadTotal();
  const { effectiveOffline } = useEffectiveOfflineState();
  const rect = open ? anchor?.getBoundingClientRect() : undefined;

  const nodes: MenuNode[] = [
    {
      type: 'item',
      id: 'new-edition',
      label: 'New edition now',
      hint: newEditionHint(unread),
      disabled: effectiveOffline,
      attrs: { 'data-testid': 'edition-new', 'aria-label': 'New edition now' },
      onSelect: () => void useEditionStore.getState().bindManual(),
    },
    { type: 'sep' },
    ...rows.map(
      (row): MenuNode => ({
        type: 'item',
        id: row.id,
        label: row.label,
        hint: row.hint ?? undefined,
        checked: row.current,
        attrs: { 'data-testid': 'edition-issue', 'data-date': row.date, 'data-issue': row.id, 'aria-label': rowName(row) },
        onSelect: () => pick(row),
      }),
    ),
  ];
  if (rows.length <= 1) nodes.push({ type: 'label', label: 'Earlier issues are kept here' });

  return (
    <span className="ed-issues-wrap">
      <button
        ref={setAnchor}
        type="button"
        className="ed-issues"
        data-testid="edition-issues"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Issues: ${date}`}
        onClick={() => setOpen(!open)}
      >
        <span>{date}</span>
        <LineIcon name="chevdown" size={12} />
      </button>
      {suffix ? <> <span className="ed-meta-tail">{suffix}</span></> : null}
      {open && rect ? <Menu nodes={nodes} ariaLabel="Issues" x={rect.left} y={rect.bottom + 6} onClose={() => setOpen(false)} restoreFocus={anchor} toggleAnchor={anchor} /> : null}
    </span>
  );
}

/** The phone's date line in Today's bar ("Thursday 10 December · 60 left"): it opens the Issues sheet. */
export function IssuesPhoneButton({ date, tail }: { date: string; tail: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="ed-issues" data-testid="edition-issues" aria-haspopup="dialog" aria-expanded={open} aria-label={`Issues: ${date} · ${tail}`} onClick={() => setOpen(true)}>
        <span>{date}</span>{' '}
        <span className="ed-meta-tail">· {tail}</span>
        <LineIcon name="chevdown" size={12} />
      </button>
      <IssuesSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** The phone's list: a sheet with the same rows. */
export function IssuesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows = useIssueRows(open);
  const unread = useUnreadTotal();
  const { effectiveOffline } = useEffectiveOfflineState();
  return (
    <PhoneSheet open={open} onClose={onClose} label="Issues">
      <div className="lh-sheet-list" data-testid="edition-issues-sheet">
        <button
          type="button"
          className="lh-li"
          data-testid="edition-new"
          disabled={effectiveOffline}
          aria-label="New edition now"
          onClick={() => {
            void useEditionStore.getState().bindManual();
            onClose();
          }}
        >
          <LineIcon name="edition" size={18} />
          <span className="lb">New edition now</span>
          <span className="vl">{newEditionHint(unread)}</span>
        </button>
        {rows.map((row) => (
          <button
            key={row.id}
            type="button"
            className="lh-li"
            data-testid="edition-issue"
            data-date={row.date}
            data-issue={row.id}
            data-on={row.current ? 'true' : undefined}
            aria-current={row.current ? 'true' : undefined}
            aria-label={rowName(row)}
            onClick={() => {
              pick(row);
              onClose();
            }}
          >
            <LineIcon name="edition" size={18} />
            <span className="lb">{row.label}</span>
            {row.hint ? <span className="vl">{row.hint}</span> : null}
          </button>
        ))}
      </div>
    </PhoneSheet>
  );
}

/** "Back to today", first on the right of the bar while a past issue is shown. */
export function BackToToday() {
  const issue = useEditionStore((s) => s.issue);
  const back = useEditionStore((s) => s.backToToday);
  if (!issue) return null;
  return (
    <button type="button" className="ed-pill ed-back" data-testid="edition-back-today" onClick={() => void back()}>
      Back to today
    </button>
  );
}
