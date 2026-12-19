/**
 * @file bookAsk.test.ts
 * @description askName and askConfirm resolve to the host's answer, and to null / false when nothing draws the question.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { askConfirm, askName, registerAskHost } from './bookAsk';

afterEach(() => registerAskHost(null));

describe('bookAsk', () => {
  it('resolves to null and false without a host', async () => {
    expect(await askName('Name')).toBeNull();
    expect(await askConfirm('Delete?', 'Delete')).toBe(false);
  });

  it('hands the question to the host and resolves with its answer', async () => {
    registerAskHost((ask) => {
      if (ask?.kind === 'name') ask.resolve('Winter reads');
      else if (ask?.kind === 'confirm') ask.resolve(true);
    });
    expect(await askName('Name of the new collection')).toBe('Winter reads');
    expect(await askConfirm('Delete?', 'Delete')).toBe(true);
  });
});
