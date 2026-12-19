import { describe, expect, it } from 'vitest';
import { IDLE_MS, ISSUE_AFTER_MS, TICK_MS, advance, initialActivity, isReading, type ReaderSnapshot } from './reading-activity';

const story = (over: Partial<ReaderSnapshot> = {}): ReaderSnapshot => ({ key: 'story:1', kind: 'story', visible: true, chapter: null, ...over });
const book = (chapter: string | null): ReaderSnapshot => ({ key: 'book:2', kind: 'book', visible: true, chapter });

describe('isReading gating', () => {
  const now = 1_000_000;
  it('needs an open reader, a visible tab and input in the last 3 minutes', () => {
    expect(isReading(story(), now - 1000, now)).toBe(true);
    expect(isReading(story({ key: null, kind: null }), now - 1000, now)).toBe(false);
    expect(isReading(story({ visible: false }), now - 1000, now)).toBe(false);
    expect(isReading(story(), now - IDLE_MS - 1, now)).toBe(false);
    expect(isReading(story(), now - IDLE_MS, now)).toBe(true);
  });
});

describe('advance', () => {
  it('adds a tick while reading and nothing while idle', () => {
    expect(advance(initialActivity, story(), 0, 10_000, TICK_MS).addMs).toBe(TICK_MS);
    expect(advance(initialActivity, story({ visible: false }), 0, 10_000, TICK_MS).addMs).toBe(0);
    expect(advance(initialActivity, story(), 0, IDLE_MS + 10, TICK_MS).addMs).toBe(0);
  });

  it('caps a long gap (a sleeping laptop) at one tick', () => {
    expect(advance(initialActivity, story(), 0, 10_000, 3_600_000).addMs).toBe(TICK_MS);
  });

  it('counts a story once after 30 s of reading, and only once', () => {
    let r = advance(initialActivity, story(), 0, 1000);
    expect(r.stories).toBe(0);
    r = advance(r.state, story(), 0, 16_000);
    expect(r.stories).toBe(1);
    r = advance(r.state, story(), 0, 31_000);
    expect(r.stories).toBe(0);
    // Close and reopen the same story: not counted again.
    r = advance(r.state, { key: null, kind: null, visible: true, chapter: null }, 0, 46_000);
    r = advance(r.state, story(), 0, 61_000);
    r = advance(r.state, story(), 0, 76_000);
    expect(r.stories).toBe(0);
  });

  it('does not count idle time toward the 30 s', () => {
    let state = initialActivity;
    for (let i = 0; i < 4; i++) state = advance(state, story(), 0, IDLE_MS + 1000 * i).state;
    expect(advance(state, story(), 0, IDLE_MS + 9000).stories).toBe(0);
  });

  it('counts an issue after 60 s', () => {
    const issue: ReaderSnapshot = { key: 'issue:9', kind: 'issue', visible: true, chapter: null };
    let state = initialActivity;
    let issues = 0;
    for (let i = 0; i < ISSUE_AFTER_MS / TICK_MS; i++) {
      const r = advance(state, issue, 0, 1000 * (i + 1));
      state = r.state;
      issues += r.issues;
    }
    expect(issues).toBe(1);
  });

  it('counts a chapter when the label changes, not on first sight', () => {
    let r = advance(initialActivity, book('Chapter 1'), 0, 1000);
    expect(r.chapters).toBe(0);
    r = advance(r.state, book('Chapter 1'), 0, 2000);
    expect(r.chapters).toBe(0);
    r = advance(r.state, book('Chapter 2'), 0, 3000);
    expect(r.chapters).toBe(1);
    r = advance(r.state, book('Chapter 2'), 0, 4000);
    expect(r.chapters).toBe(0);
  });

  it('does not carry active time from one story to the next', () => {
    let r = advance(initialActivity, story(), 0, 1000);
    r = advance(r.state, story({ key: 'story:2' }), 0, 2000);
    expect(r.state.activeMs).toBe(TICK_MS);
    expect(r.stories).toBe(0);
  });
});
