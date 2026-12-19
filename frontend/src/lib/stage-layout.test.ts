import { describe, expect, it } from 'vitest';
import { sidePanelDocks, stageLayoutFor } from './stage-layout';

describe('stageLayoutFor', () => {
  it('is wide from 1280', () => {
    expect(stageLayoutFor(1280)).toBe('wide');
    expect(stageLayoutFor(1346)).toBe('wide');
  });
  it('is medium from 1024 to 1279', () => {
    expect(stageLayoutFor(1279)).toBe('medium');
    expect(stageLayoutFor(1024)).toBe('medium');
  });
  it('is narrow below 1024', () => {
    expect(stageLayoutFor(1023)).toBe('narrow');
    expect(stageLayoutFor(726)).toBe('narrow');
  });
});

describe('sidePanelDocks', () => {
  it('docks only when wide', () => {
    expect(sidePanelDocks('wide')).toBe(true);
    expect(sidePanelDocks('medium')).toBe(false);
    expect(sidePanelDocks('narrow')).toBe(false);
  });
});
