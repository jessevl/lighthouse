/**
 * @file PhoneToday.test.tsx
 * @vitest-environment jsdom
 * @description Today on the phone: the pages on the phone's grid, the foot row, Contents, the last page and the rows Today adds to More.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindPages, sectionSummaries } from '@/lib/edition/binder';
import { gridFor } from '@/lib/edition/grid';
import { makeBinding } from '@/lib/edition/test-fixtures';
import type { EditionBinding } from '@/lib/edition/types';
import { useEditionStore } from '@/stores/edition';
import { useEditionMenuStore } from '@/stores/editionMenu';
import { ContentsSheet } from './ContentsSheet';
import { EditionFoot } from './EditionFoot';
import { PageView } from './PageView';
import { PhoneEndPage } from './PhoneEndPage';
import { TodayMoreRows, TodayMoreSheet, type TodayCard } from './TodayMore';

vi.mock('@/components/pictures/LazyPictures', () => ({ StoryPicture: () => <i data-testid="story-picture" />, CoastPicture: () => <i data-testid="coast" /> }));
vi.mock('@tanstack/react-router', () => ({ useRouter: () => ({ history: { push: vi.fn(), flush: vi.fn(), subscribe: () => () => undefined, location: { pathname: '/' } } }) }));
vi.mock('@/api/client', () => ({ api: { getTodayIssues: () => Promise.resolve([]) } }));
const away = vi.hoisted(() => ({ from: null as number | null }));
vi.mock('@/hooks/useAway', () => ({ useAway: () => away.from }));
const note = vi.hoisted(() => ({ value: null as { lines: { text: string; ids: string[]; para: number }[]; model: string } | null }));
vi.mock('@/hooks/useEditorNote', () => ({ useEditorNote: () => note.value }));

const NONE: ReadonlySet<string> = new Set();
const grid = gridFor(366, 622, { phone: true });
const binding: EditionBinding = { ...makeBinding({ count: 40, pictures: 1 }), date: '2026-12-31' };
const total = Object.keys(binding.cards).length;

function put(read: ReadonlySet<string> = NONE, over: Partial<ReturnType<typeof useEditionStore.getState>> = {}) {
  const pages = bindPages(binding, grid, { read });
  useEditionStore.setState({ binding, grid, pages, page: 0, readIds: read, sections: sectionSummaries(binding, pages, read), status: 'ready', issue: null, dueWhileShown: false, newCount: 0, ...over });
  return pages;
}

function draw(index: number, { read = NONE, from = binding, onOpen = vi.fn() }: { read?: ReadonlySet<string>; from?: EditionBinding; onOpen?: (id: string) => void } = {}) {
  const pages = bindPages(from, grid, { read });
  const view = render(<PageView page={pages[index]} cards={from.cards} grid={grid} sections={sectionSummaries(from, pages, read)} readIds={read} showNumbers={false} onOpen={onOpen} onJumpSection={() => {}} />);
  return { ...view, page: pages[index], onOpen };
}

beforeEach(() => {
  localStorage.clear();
  away.from = null;
  note.value = null;
  put();
  useEditionMenuStore.getState().setOpen(false);
});
afterEach(() => {
  vi.unstubAllEnvs();
  useEditionStore.getState().reset();
});

describe('the pages', () => {
  it('are the edition\'s templates, not one list after another', () => {
    const pages = put();
    expect(pages[0].template).toBe('cover');
    expect(new Set(pages.map((p) => p.template)).size).toBeGreaterThan(3);
    const { container } = draw(0);
    expect(container.querySelector('.ed-cover-lead')).not.toBeNull();
    expect(container.querySelectorAll('.ed-edition .ed-row').length).toBeGreaterThan(0);
  });

  it('leave the editor\'s note to Contents; the desktop\'s cover has it', () => {
    note.value = { lines: [{ text: 'The harbour opened again.', ids: [binding.sections[0].storyIds[0]], para: 0 }], model: 'm' };
    const phone = draw(0);
    expect(screen.queryByTestId('edition-note')).toBeNull();
    phone.unmount();
    const wide = gridFor(1200, 760);
    const pages = bindPages(binding, wide, { read: NONE });
    render(<PageView page={pages[0]} cards={binding.cards} grid={wide} sections={sectionSummaries(binding, pages, NONE)} readIds={NONE} showNumbers={false} onOpen={() => {}} onJumpSection={() => {}} />);
    expect(screen.getByTestId('edition-note')).toBeTruthy();
  });

  it('take more columns on a wide phone, such as an unfolded one', () => {
    const wide = gridFor(726, 640, { phone: true });
    expect(wide.cols).toBe(4);
    const cover = bindPages(binding, wide, { read: NONE })[0];
    // The lead and the contents sit side by side.
    expect(new Set(cover.slots.map((s) => s.col)).size).toBe(2);
  });
});

describe('the foot row', () => {
  it('opens Contents and turns to the next page, and stops at the last', () => {
    const pages = put();
    render(<EditionFoot state="ready" />);
    expect(screen.getByTestId('edition-pagenum').textContent).toBe(`1 of ${pages.length}`);
    fireEvent.click(screen.getByRole('button', { name: /Next page$/ }));
    expect(useEditionStore.getState().page).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Contents' }));
    expect(useEditionMenuStore.getState().open).toBe(true);
    act(() => useEditionStore.getState().end());
    expect(screen.getByRole('button', { name: `Page ${pages.length} of ${pages.length}` }).hasAttribute('disabled')).toBe(true);
  });

  it('offers a new edition that came meanwhile, and the way back from a past one', () => {
    const bindNow = vi.fn();
    const backToToday = vi.fn();
    put(NONE, { bindNow, backToToday });
    render(<EditionFoot state="ready" />);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    act(() => useEditionStore.setState({ dueWhileShown: true }));
    fireEvent.click(screen.getByRole('button', { name: /^New edition/ }));
    expect(bindNow).toHaveBeenCalledOnce();
    act(() => useEditionStore.setState({ issue: '1' }));
    expect(screen.queryByRole('button', { name: /^New edition/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to today' }));
    expect(backToToday).toHaveBeenCalledOnce();
  });

  it('says that the edition is being bound', () => {
    render(<EditionFoot state="binding" />);
    expect(screen.getByTestId('edition-foot').textContent).toContain('Binding today');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Contents', () => {
  const open = () => useEditionMenuStore.getState().setOpen(true);

  it('lists the front page and every section with what is left, marks where you are, and jumps', () => {
    const done = binding.sections[1];
    put(new Set(done.storyIds));
    open();
    render(<ContentsSheet onOpen={() => {}} />);
    const rows = within(screen.getByTestId('edition-section-sheet')).getAllByRole('button');
    expect(rows.map((r) => r.querySelector('.lb')?.textContent)).toEqual(['Front page', ...binding.sections.map((s) => s.title), 'Past editions']);
    expect(rows[0].getAttribute('aria-current')).toBe('true');
    expect(rows[1].textContent).toContain(`${binding.sections[0].storyIds.length} left`);
    expect(rows[2].textContent).toContain('Read');
    fireEvent.click(rows[2]);
    const { page, pages } = useEditionStore.getState();
    expect(pages[page].sectionId).toBe(done.id);
    expect(screen.queryByTestId('edition-section-sheet')).toBeNull();
  });

  it('holds the whole editor\'s note; a cited story closes the sheet and opens', () => {
    const id = binding.sections[0].storyIds[0];
    note.value = { lines: [{ text: 'The harbour opened again.', ids: [id], para: 0 }], model: 'm' };
    open();
    const onOpen = vi.fn();
    render(<ContentsSheet onOpen={onOpen} />);
    expect(screen.getByTestId('edition-note').textContent).toContain("Editor's note, by AI");
    fireEvent.click(screen.getByTestId('edition-note').querySelector('.fr-ai-cite') as HTMLElement);
    expect(onOpen).toHaveBeenCalledWith(id);
    expect(screen.queryByTestId('edition-note')).toBeNull();
  });

  it('opens the past editions in its place', async () => {
    open();
    render(<ContentsSheet onOpen={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Past editions' }));
    expect(screen.queryByTestId('edition-section-sheet')).toBeNull();
    expect(await screen.findByTestId('edition-issue')).toBeTruthy();
  });
});

describe('the last page', () => {
  it('counts what was read, marks the rest and goes back to the front page, without the reading week', () => {
    const read = new Set(binding.sections[0].storyIds.slice(0, 3));
    const markRest = vi.fn();
    put(read, { page: 3, markRest });
    render(<PhoneEndPage />);
    expect(screen.getByTestId('edition-tally').textContent).toMatch(new RegExp(`^You read 3 of ${total} stories\\. The next edition comes at \\d\\d:\\d\\d\\.$`));
    fireEvent.click(screen.getByRole('button', { name: `Mark the other ${total - 3} read` }));
    expect(markRest).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('reading-week-card')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the front page' }));
    expect(useEditionStore.getState().page).toBe(0);
  });

  it('has nothing to mark once everything is read', () => {
    put(new Set(Object.keys(binding.cards)));
    render(<PhoneEndPage />);
    expect(screen.getByTestId('edition-tally').textContent).toContain('You read every story.');
    expect(screen.queryByTestId('edition-mark-rest')).toBeNull();
  });
});

describe('Today in More', () => {
  const rows = (onShow: (card: TodayCard) => void = () => {}) => render(<TodayMoreRows onDone={() => {}} onShow={onShow} />);

  it('makes a new edition, and adds the new stories only when there are some', () => {
    const bindManual = vi.fn(() => Promise.resolve());
    const addNew = vi.fn(() => Promise.resolve());
    put(NONE, { bindManual, addNew });
    const quiet = rows();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^New edition now/ }));
    expect(bindManual).toHaveBeenCalledOnce();
    quiet.unmount();
    act(() => useEditionStore.setState({ newCount: 4 }));
    rows();
    fireEvent.click(screen.getByRole('button', { name: 'Add the 4 new stories' }));
    expect(addNew).toHaveBeenCalledOnce();
  });

  it('leaves a past edition as it is', () => {
    put(NONE, { issue: '1', newCount: 4 });
    rows();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows What\'s new until its sheet is closed', () => {
    vi.stubEnv('VITE_APP_VERSION', '0.2.0');
    vi.stubEnv('VITE_WHATS_NEW', Buffer.from('feat(today): a simpler front page', 'utf8').toString('base64'));
    const onShow = vi.fn();
    const first = rows(onShow);
    fireEvent.click(screen.getByRole('button', { name: /^What's new in/ }));
    expect(onShow).toHaveBeenCalledWith({ kind: 'news' });
    first.unmount();
    const onClose = vi.fn();
    render(<TodayMoreSheet card={{ kind: 'news' }} onClose={onClose} />);
    expect(screen.getByTestId('whats-new-card').textContent).toContain('A simpler front page');
    fireEvent.keyDown(document, { key: 'Escape' });
    return vi.waitFor(() => {
      expect(onClose).toHaveBeenCalled();
      rows();
      expect(screen.queryByRole('button', { name: /^What's new in/ })).toBeNull();
    });
  });

  it('offers the digest after an absence', () => {
    away.from = Date.now() - 5 * 24 * 3_600_000;
    const onShow = vi.fn();
    rows(onShow);
    fireEvent.click(screen.getByRole('button', { name: /^While you were away/ }));
    expect(onShow).toHaveBeenCalledWith({ kind: 'away', since: away.from });
  });
});
