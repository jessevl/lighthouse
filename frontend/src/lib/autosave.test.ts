import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutoSaver, type SaveStatus } from './autosave';

describe('createAutoSaver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = (save = vi.fn().mockResolvedValue(undefined)) => {
    const statuses: SaveStatus[] = [];
    const saver = createAutoSaver({ save, onStatus: (s) => statuses.push(s), delay: 600, savedFor: 1000 });
    return { save, statuses, saver };
  };

  it('merges quick changes into one save after the quiet period', async () => {
    const { save, saver } = make();
    saver.queue({ 'retention.max_age_days': 30 });
    await vi.advanceTimersByTimeAsync(300);
    saver.queue({ 'retention.max_age_days': 31, 'retention.keep_starred': true });
    await vi.advanceTimersByTimeAsync(599);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ 'retention.max_age_days': 31, 'retention.keep_starred': true });
  });

  it('sends immediate changes at once and reports saved, then idle', async () => {
    const { save, statuses, saver } = make();
    saver.queue({ 'modules.books.enabled': true }, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledWith({ 'modules.books.enabled': true });
    expect(statuses).toEqual(['saving', 'saved']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(statuses).toEqual(['saving', 'saved', 'idle']);
  });

  it('keeps a failed patch and sends it again on retry', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const { statuses, saver } = make(save);
    saver.queue({ a: 1 }, true);
    await vi.advanceTimersByTimeAsync(0);
    expect(statuses[statuses.length - 1]).toBe('error');
    await saver.retry();
    expect(save).toHaveBeenLastCalledWith({ a: 1 });
    expect(statuses[statuses.length - 1]).toBe('saved');
  });

  it('flush sends the pending patch without waiting', async () => {
    const { save, saver } = make();
    saver.queue({ a: 1 });
    await saver.flush();
    expect(save).toHaveBeenCalledWith({ a: 1 });
  });
});
