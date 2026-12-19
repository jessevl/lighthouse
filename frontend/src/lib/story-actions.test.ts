import { describe, expect, it } from 'vitest';
import { ALWAYS, DROP_ORDER, barActions, foldActions, isSep, moreItems, type DroppableId, type StoryActionState } from './story-actions';

const state: StoryActionState = {
  isUnread: true,
  readLater: false,
  isListening: false,
  isReaderView: false,
  canUseReaderView: true,
  hasComments: true,
  commentCount: 212,
};
const ALL: DroppableId[] = ['listen', 'readerview', 'discussion', 'readlater', 'share'];
const ids = (list: ReturnType<typeof moreItems>) => list.map((e) => (isSep(e) ? '|' : e.id));

describe('barActions', () => {
  it('keeps the shared order', () => {
    expect(barActions(state).flat()).toEqual(['exit', 'prevnext', 'where', 'listen', 'readerview', 'discussion', 'readlater', 'share', 'aa', 'more']);
  });

  it('closes the gap of a missing Reader view or Discussion without moving the rest', () => {
    expect(barActions({ canUseReaderView: false, hasComments: true }).flat()).toEqual(['exit', 'prevnext', 'where', 'listen', 'discussion', 'readlater', 'share', 'aa', 'more']);
    expect(barActions({ canUseReaderView: true, hasComments: false }).flat()).toEqual(['exit', 'prevnext', 'where', 'listen', 'readerview', 'readlater', 'share', 'aa', 'more']);
  });
});

describe('foldActions', () => {
  it('folds nothing at 760 and 580 and four at 430 (five actions, no star)', () => {
    expect(foldActions({ width: 760, hasExit: false, present: ALL })).toEqual([]);
    expect(foldActions({ width: 580, hasExit: false, present: ALL })).toEqual([]);
    expect(foldActions({ width: 430, hasExit: false, present: ALL })).toEqual(['share', 'discussion', 'readerview', 'listen']);
  });

  it('drops in DROP_ORDER and never hides what always stays', () => {
    const hidden = foldActions({ width: 0, hasExit: true, present: ALL });
    expect(hidden).toEqual(DROP_ORDER);
    for (const id of ALWAYS) expect(hidden).not.toContain(id as never);
  });

  it('folds only what the story has', () => {
    const present: DroppableId[] = ['listen', 'readlater', 'share'];
    expect(foldActions({ width: 430, hasExit: false, present })).toEqual(['share', 'listen']);
  });

  it('needs more room when the Exit button shows', () => {
    expect(foldActions({ width: 570, hasExit: true, present: ALL }).length).toBeGreaterThan(foldActions({ width: 570, hasExit: false, present: ALL }).length);
  });
});

describe('moreItems', () => {
  it('puts the hidden bar actions first, above a hairline, in bar order', () => {
    const list = ids(moreItems({ state, hidden: ['share', 'discussion'], surface: 'pane' }));
    expect(list.slice(0, 4)).toEqual(['discussion', 'share', '|', 'toggleRead']);
  });

  it('has no hairline on top when nothing folded', () => {
    expect(ids(moreItems({ state, hidden: [], surface: 'pane' }))[0]).toBe('toggleRead');
  });

  it('lists the same rows in the shared order for the pane', () => {
    expect(ids(moreItems({ state: { ...state, isReaderView: true }, hidden: [], surface: 'pane' }))).toEqual(['toggleRead', 'openOriginal', 'refetch', 'queue', 'details', 'fullView', '|', 'close']);
  });

  it('offers Close off the phone only, and Full view in the pane only', () => {
    expect(ids(moreItems({ state, hidden: [], surface: 'phone' }))).not.toContain('close');
    expect(ids(moreItems({ state, hidden: [], surface: 'phone' }))).not.toContain('fullView');
    expect(ids(moreItems({ state, hidden: [], surface: 'full' }))).toContain('close');
    expect(ids(moreItems({ state, hidden: [], surface: 'full' }))).not.toContain('fullView');
    expect(ids(moreItems({ state, hidden: [], surface: 'pane' }))).toContain('fullView');
  });

  it('says Back to the pane when the story was lifted', () => {
    const row = moreItems({ state, hidden: [], surface: 'full', lifted: true }).find((e) => !isSep(e) && e.id === 'fullView');
    expect(row && !isSep(row) && row.label).toBe('Back to the pane');
  });

  it('adds the feed row on the phone', () => {
    expect(ids(moreItems({ state, hidden: [], surface: 'phone', feedTitle: 'Ars' }))).toContain('feed');
  });

  it('labels Read later with S, Mark as read and unread, and keeps Add to Listen queue and Story details', () => {
    const find = (s: StoryActionState, id: string, hidden: DroppableId[] = ['readlater']) => {
      const row = moreItems({ state: s, hidden, surface: 'pane' }).find((e) => !isSep(e) && e.id === id);
      return row && !isSep(row) ? row : null;
    };
    expect(find(state, 'readlater')).toMatchObject({ label: 'Read later', shortcut: 'S', checked: false });
    expect(find({ ...state, readLater: true }, 'readlater')?.checked).toBe(true);
    expect(find(state, 'toggleRead')?.label).toBe('Mark as read');
    expect(find({ ...state, isUnread: false }, 'toggleRead')?.label).toBe('Mark as unread');
    expect(find(state, 'queue')?.label).toBe('Add to Listen queue');
    expect(find(state, 'details')?.label).toBe('Story details');
  });
});
