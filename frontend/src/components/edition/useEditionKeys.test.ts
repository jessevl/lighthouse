import { describe, expect, it } from 'vitest';
import { sectionStep } from './useEditionKeys';

describe('sectionStep ([ and ])', () => {
  const ids = ['top', 'folder:1', 'briefing'];
  it('walks cover, the sections, then the end', () => {
    expect(sectionStep('cover', ids, 1)).toBe('top');
    expect(sectionStep('top', ids, 1)).toBe('folder:1');
    expect(sectionStep('briefing', ids, 1)).toBeNull();
    expect(sectionStep('folder:1', ids, -1)).toBe('top');
    expect(sectionStep('top', ids, -1)).toBe('cover');
    expect(sectionStep('cover', ids, -1)).toBeNull();
  });
  it('goes back from the end page to the last section', () => {
    expect(sectionStep('end', ids, -1)).toBe('briefing');
    expect(sectionStep('end', ids, 1)).toBeNull();
  });
  it('with no sections, stays on the cover', () => {
    expect(sectionStep('cover', [], 1)).toBeNull();
  });
});
