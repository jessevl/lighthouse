import { describe, expect, it } from 'vitest';
import type { QueueItem, SponsorSegment } from '@/types/api';
import { chapterAt, chapterIndexAt, chaptersFor, nearestRate, nextInQueue, nextInSession, parseClock, rateLabel, resumePoint, splitTimestamps, stepRate } from './chapters';
import { agoText, clock, dayGroup, formatRuntime, formatSpan, fromChannels, groupByDay, leftOutText, sponsorNote, timeLeft, videoCount } from './format';
import { parseLayout } from './layout';
import { clipInset, intersect, isUsableSlot, MIN_STAGE_SHOWN, pickSlot, sameBox, shownFraction, type SlotInfo, type SlotName } from './slots';
import { findSkip, mergeSegments, normalizeSegments, segmentKey, skipHint, skipMessage, sponsorSeconds } from './sponsor';

const seg = (start: number, end: number, category = 'sponsor'): SponsorSegment => ({ start, end, category });

describe('findSkip (sponsor-skip decisions)', () => {
  const segs = [seg(60, 140), seg(300, 320, 'selfpromo')];

  it('skips when the playhead is inside a segment', () => {
    expect(findSkip(segs, 60, new Set())).toEqual(seg(60, 140));
    expect(findSkip(segs, 100, new Set())).toEqual(seg(60, 140));
    expect(findSkip(segs, 310, new Set())).toEqual(seg(300, 320, 'selfpromo'));
  });
  it('does not skip outside, or in the last instant of a segment', () => {
    expect(findSkip(segs, 59.9, new Set())).toBeNull();
    expect(findSkip(segs, 140, new Set())).toBeNull();
    expect(findSkip(segs, 139.8, new Set())).toBeNull();
    expect(findSkip(segs, 200, new Set())).toBeNull();
  });
  it('does not skip a segment that was skipped or undone', () => {
    const done = new Set([segmentKey(seg(60, 140))]);
    expect(findSkip(segs, 100, done)).toBeNull();
    expect(findSkip(segs, 310, done)).toEqual(seg(300, 320, 'selfpromo'));
  });
  it('takes the segment that reaches furthest when several overlap', () => {
    const overlap = [seg(10, 30), seg(20, 50, 'selfpromo')];
    expect(findSkip(overlap, 25, new Set())).toEqual(seg(20, 50, 'selfpromo'));
    expect(findSkip(overlap, 12, new Set())).toEqual(seg(10, 30));
  });
  it('has nothing to skip without segments', () => {
    expect(findSkip([], 5, new Set())).toBeNull();
  });
  it('writes the skip message', () => {
    expect(skipMessage(45)).toBe('Skipped a 45 s sponsor');
    expect(skipMessage(80)).toBe('Skipped a 1 min 20 s sponsor');
    expect(skipMessage(120)).toBe('Skipped a 2 min sponsor');
    expect(skipMessage(0.2)).toBe('Skipped a 1 s sponsor');
  });
  it('names exactly the categories that are skipped, reminders to subscribe included', () => {
    expect(skipHint(['sponsor', 'selfpromo', 'interaction'])).toBe('Skips sponsors, self-promotion and reminders to subscribe, with Undo.');
    expect(skipHint(['interaction', 'sponsor'])).toBe('Skips sponsors and reminders to subscribe, with Undo.');
    expect(skipHint(['selfpromo'])).toBe('Skips self-promotion, with Undo.');
    // None ticked: the API answers with its default, sponsors.
    expect(skipHint([])).toBe('Skips sponsors, with Undo.');
  });
});

describe('segments', () => {
  it('normalizes: sorted, clamped, no nonsense, only the asked categories', () => {
    const raw = [seg(50, 70, 'selfpromo'), seg(-5, 10), seg(20, 20.4), seg(NaN, 3), seg(90, 500), seg(5, 8, 'music_offtopic')];
    const out = normalizeSegments(raw, 100, ['sponsor', 'selfpromo']);
    expect(out).toEqual([seg(0, 10), seg(50, 70, 'selfpromo'), seg(90, 100)]);
  });
  it('merges overlaps so a stretch counts once', () => {
    const segs = [seg(0, 30), seg(20, 50), seg(60, 70)];
    expect(mergeSegments(segs)).toEqual([{ start: 0, end: 50 }, { start: 60, end: 70 }]);
    expect(sponsorSeconds(segs)).toBe(60);
    expect(sponsorSeconds([])).toBe(0);
  });
});

describe('slot selection', () => {
  const box = (w: number, h: number) => ({ left: 10, top: 20, width: w, height: h });
  const slot = (name: SlotName, w: number, h: number, visible?: boolean): SlotInfo => ({ name, rect: box(w, h), visible });

  it('prefers the stage over the band', () => {
    expect(pickSlot([slot('band', 120, 68), slot('stage', 640, 360)])?.name).toBe('stage');
  });
  it('uses the band when the stage is not on screen', () => {
    expect(pickSlot([slot('stage', 0, 0), slot('band', 120, 68)])?.name).toBe('band');
    expect(pickSlot([slot('stage', 640, 360, false), slot('band', 120, 68)])?.name).toBe('band');
  });
  it('puts the floating window between the stage and the band', () => {
    expect(pickSlot([slot('band', 120, 68), slot('float', 480, 270)])?.name).toBe('float');
    expect(pickSlot([slot('float', 480, 270), slot('stage', 640, 360)])?.name).toBe('stage');
  });
  it('is null when no slot is usable', () => {
    expect(pickSlot([])).toBeNull();
    expect(pickSlot([slot('stage', 1, 1), slot('band', 0, 40)])).toBeNull();
  });
  it('takes the larger of two slots with the same name', () => {
    const a = slot('stage', 100, 50);
    const b = slot('stage', 400, 200);
    expect(pickSlot([a, b])).toBe(b);
  });
  it('knows usable slots and equal boxes', () => {
    expect(isUsableSlot(slot('band', 2, 2))).toBe(true);
    expect(isUsableSlot(slot('band', 1.5, 30))).toBe(false);
    expect(sameBox(box(10, 10), { ...box(10, 10), left: 10.2 })).toBe(true);
    expect(sameBox(box(10, 10), box(10, 12))).toBe(false);
    expect(sameBox(null, box(1, 1))).toBe(false);
    expect(sameBox(null, null)).toBe(true);
  });
});

describe('chapters', () => {
  it('uses the server chapters, sorted', () => {
    const entry = { media_meta: { chapters: [{ t: 60, title: 'B' }, { t: 0, title: 'A' }] }, content: '' };
    expect(chaptersFor(entry)).toEqual([{ t: 0, title: 'A' }, { t: 60, title: 'B' }]);
  });
  it('falls back to the timestamps in the description', () => {
    const entry = { media_meta: {}, content: '<p>0:00 - Intro<br>1:12 - Marking out<br>4:40 - Sawing the tails</p>' };
    expect(chaptersFor(entry).map((c) => c.t)).toEqual([0, 72, 280]);
  });
  it('adds an opening chapter when the list does not start at 0:00, and ignores a lone timestamp', () => {
    const late = { media_meta: {}, content: '<p>1:12 - Marking out<br>4:40 - Sawing</p>' };
    expect(chaptersFor(late)[0]).toEqual({ t: 0, title: 'Intro' });
    expect(chaptersFor({ media_meta: {}, content: '<p>2:00 - Only one</p>' })).toEqual([]);
    expect(chaptersFor(null)).toEqual([]);
  });
  it('finds the chapter at a position', () => {
    const ch = [{ t: 0, title: 'A' }, { t: 72, title: 'B' }, { t: 280, title: 'C' }];
    expect(chapterIndexAt(ch, 0)).toBe(0);
    expect(chapterIndexAt(ch, 71.9)).toBe(1);
    expect(chapterIndexAt(ch, 500)).toBe(2);
    expect(chapterIndexAt([], 5)).toBe(-1);
    expect(chapterAt(ch, 100)?.title).toBe('B');
    expect(chapterAt([], 100)).toBeNull();
  });
});

describe('timestamps in a description', () => {
  it('parses clocks', () => {
    expect(parseClock('1:12')).toBe(72);
    expect(parseClock('1:02:03')).toBe(3723);
    expect(parseClock('0:75')).toBeNull();
    expect(parseClock('hello')).toBeNull();
  });
  it('splits text around timestamps', () => {
    expect(splitTimestamps('1:12 marking out · 9:30 chopping')).toEqual([
      { t: 72, label: '1:12' },
      { text: ' marking out · ' },
      { t: 570, label: '9:30' },
      { text: ' chopping' },
    ]);
  });
  it('leaves times that are part of something else alone', () => {
    expect(splitTimestamps('Ratio 16:9:99 here')).toEqual([{ text: 'Ratio 16:9:99 here' }]);
    expect(splitTimestamps('no stamps')).toEqual([{ text: 'no stamps' }]);
  });
});

describe('speeds', () => {
  it('steps up and down and stays at the ends', () => {
    expect(stepRate(1, 1)).toBe(1.25);
    expect(stepRate(1, -1)).toBe(0.75);
    expect(stepRate(2, 1)).toBe(2);
    expect(stepRate(0.75, -1)).toBe(0.75);
    expect(stepRate(1.1, 1)).toBe(1.25);
    expect(stepRate(1.1, -1)).toBe(1);
  });
  it('finds the nearest speed on offer and labels it', () => {
    expect(nearestRate(3, [0.5, 1, 1.5, 2])).toBe(2);
    expect(nearestRate(1.2, [0.5, 1, 1.5, 2])).toBe(1);
    expect(nearestRate(1.2, [])).toBe(1.2);
    expect(rateLabel(1)).toBe('1×');
    expect(rateLabel(1.25)).toBe('1.25×');
  });
});

describe('queue and resume', () => {
  const item = (id: string, entry_id: string | null, kind: QueueItem['kind'] = 'video'): QueueItem => ({
    id,
    queue: 'watch_later',
    kind,
    entry_id,
    ref: '',
    title: '',
    position: Number(id),
    added_at: 0,
    entry: entry_id ? ({ id: entry_id } as QueueItem['entry']) : null,
  });
  it('picks the next video after the current one', () => {
    const q = [item('1', '10'), item('2', '11'), item('3', '12')];
    expect(nextInQueue(q, '10')?.entry_id).toBe('11');
    expect(nextInQueue(q, '12')).toBeNull();
    expect(nextInQueue(q, '99')?.entry_id).toBe('10');
    expect(nextInQueue([], '1')).toBeNull();
    expect(nextInQueue([item('1', null)], null)).toBeNull();
  });
  it('resumes from the saved second unless it is the start or the end', () => {
    const p = (seconds: number | null, fraction: number, duration: number | null = 1000) => ({ duration: 1000, progress: { seconds, fraction, duration, updated_at: 1 } });
    expect(resumePoint({ duration: 0, progress: null })).toBe(0);
    expect(resumePoint(p(300, 0.3))).toBe(300);
    expect(resumePoint(p(3, 0.003))).toBe(0);
    expect(resumePoint(p(980, 0.98))).toBe(0);
    expect(resumePoint(p(null, 0.5))).toBe(500);
  });
});

describe('format', () => {
  it('formats spans and sponsor notes', () => {
    expect(formatSpan(45)).toBe('45 s');
    expect(formatSpan(60)).toBe('1 min');
    expect(formatSpan(80)).toBe('1 min 20 s');
    expect(sponsorNote(0.2)).toBe('');
    expect(sponsorNote(40)).toBe('40 s sponsor, skipped');
    expect(sponsorNote(80)).toBe('1 min sponsor, skipped');
    expect(sponsorNote(200)).toBe('3 min sponsor, skipped');
  });
  it('formats runtimes and time left', () => {
    expect(formatRuntime(12600)).toBe('3 h 30 min');
    expect(formatRuntime(2700)).toBe('45 min');
    expect(formatRuntime(7200)).toBe('2 h');
    expect(timeLeft(1450, 725)).toBe('13 min left');
    expect(timeLeft(1450, 1440)).toBe('1 min left');
    expect(timeLeft(1450, 1450)).toBe('0 min left');
    expect(timeLeft(0, 0)).toBe('');
    expect(timeLeft(7500, 0)).toBe('2 h 5 min left');
  });
  it('writes the foot line', () => {
    expect(videoCount(1)).toBe('1 video');
    expect(videoCount(9)).toBe('9 videos');
    expect(fromChannels(9, 6)).toBe('9 from 6 channels');
    expect(fromChannels(1, 1)).toBe('1 from 1 channel');
    expect(leftOutText(3, 1)).toBe('Left out: 3 Shorts, 1 live stream');
    expect(leftOutText(1, 2)).toBe('Left out: 1 Short, 2 live streams');
    expect(leftOutText(0, 1)).toBe('Left out: 1 live stream');
    expect(leftOutText(0, 0)).toBe('');
  });
  it('formats clocks', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(72)).toBe('1:12');
    expect(clock(3723)).toBe('1:02:03');
  });
  it('groups by local day', () => {
    const now = new Date(2026, 9, 28, 15, 0).getTime();
    const at = (d: number, h = 9) => new Date(2026, 9, d, h).getTime();
    expect(dayGroup(at(28, 1), now)).toBe('today');
    expect(dayGroup(at(27, 23), now)).toBe('yesterday');
    expect(dayGroup(at(24), now)).toBe('week');
    expect(dayGroup(at(21), now)).toBe('earlier');
    const groups = groupByDay([at(14), at(28), at(27), at(28, 2)], (x) => x, now);
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday', 'Earlier']);
    expect(groups[0].items).toHaveLength(2);
  });
});

describe('slots: what shows', () => {
  const r = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
  it('cuts a slot to its scrolling ancestors and the window', () => {
    const slot = r(100, 40, 800, 450);
    const visible = intersect(slot, [r(0, 0, 1440, 900), r(80, 120, 1000, 700)]);
    expect(visible).toEqual(r(100, 120, 800, 370));
    expect(shownFraction(slot, visible)).toBeCloseTo(370 / 450);
    expect(clipInset(slot, visible)).toBe('inset(80px 0px 0px 0px)');
    expect(clipInset(slot, slot)).toBe('');
    expect(intersect(slot, [r(0, 600, 100, 100)])).toMatchObject({ width: 0, height: 0 });
  });
  it('gives the band the video when the stage is mostly scrolled away, and keeps the stage with no band', () => {
    const stage = (shown: number): SlotInfo => ({ name: 'stage', rect: r(0, 0, 800, 450), shown });
    const band: SlotInfo = { name: 'band', rect: r(0, 800, 80, 45) };
    expect(pickSlot([stage(1), band])?.name).toBe('stage');
    expect(pickSlot([stage(MIN_STAGE_SHOWN), band])?.name).toBe('stage');
    expect(pickSlot([stage(0.1), band])?.name).toBe('band');
    expect(pickSlot([stage(0)])?.name).toBe('stage');
  });
});

describe('layout and dates', () => {
  it('reads the stored layout: theater unless it says default', () => {
    expect(parseLayout('default')).toBe('default');
    expect(parseLayout('theater')).toBe('theater');
    expect(parseLayout(null)).toBe('theater');
    expect(parseLayout('nonsense')).toBe('theater');
  });
  it('says when a video came out, calmly', () => {
    const now = Date.parse('2026-10-28T12:00:00Z');
    expect(agoText('2026-10-28T11:59:40Z', now)).toBe('just now');
    expect(agoText('2026-10-28T11:30:00Z', now)).toBe('30 min ago');
    expect(agoText('2026-10-28T07:00:00Z', now)).toBe('5 h ago');
    expect(agoText('2026-10-27T10:00:00Z', now)).toBe('yesterday');
    expect(agoText('2026-10-24T12:00:00Z', now)).toBe('4 days ago');
    expect(agoText('2026-10-07T12:00:00Z', now)).toBe('3 weeks ago');
    expect(agoText('2026-07-28T12:00:00Z', now)).toBe('3 months ago');
    expect(agoText('2024-10-28T12:00:00Z', now)).toBe('2 years ago');
    expect(agoText('2026-10-28 11:00:00', now)).toBe('1 h ago');
    expect(agoText('', now)).toBe('');
    expect(agoText('garbage', now)).toBe('');
  });
});

describe('nextInSession (Play all over a playlist)', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as never[];
  it('follows the list in its order and ends after the last', () => {
    expect(nextInSession(list, 'a')).toMatchObject({ id: 'b' });
    expect(nextInSession(list, 'c')).toBeNull();
  });
  it('starts at the first when the current video is not in the list', () => {
    expect(nextInSession(list, 'x')).toMatchObject({ id: 'a' });
  });
});
