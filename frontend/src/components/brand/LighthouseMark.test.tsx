/**
 * @file LighthouseMark.test.tsx
 * @description The Lighthouse mark: glass card from 48 px, flat card below, always the full card for noBackdrop, the lamp as the moving part, and the state attributes the CSS reads.
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LighthouseMark } from './LighthouseMark';

describe('LighthouseMark', () => {
  it('draws the glass card from 48 px, the flat card below, and the full card for noBackdrop', () => {
    const big = render(<LighthouseMark size={96} />);
    const small = render(<LighthouseMark size={34} />);
    const sign = render(<LighthouseMark size={24} variant="noBackdrop" />);
    expect(big.container.querySelector('.lh-color filter')).not.toBeNull();
    expect(small.container.querySelector('.lh-color filter')).toBeNull();
    expect(sign.container.querySelector('.lh-color filter')).not.toBeNull();
  });

  it('draws the lamp and a mono copy for e-ink', () => {
    const { container } = render(<LighthouseMark size={38} />);
    expect(container.querySelectorAll('.lh-color .m1')).toHaveLength(1);
    expect(container.querySelector('.lh-mono')?.innerHTML).toContain('currentColor');
  });

  it('keeps its ids apart per instance', () => {
    const { container } = render(<><LighthouseMark size={96} /><LighthouseMark size={96} /></>);
    const ids = [...container.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('marks the state, the syncing flag and the pull for the CSS', () => {
    const { container } = render(<LighthouseMark size={38} refreshing pull={0.5} />);
    const mark = container.querySelector('.lh-mark');
    expect(mark?.getAttribute('data-state')).toBe('syncing');
    expect(mark?.getAttribute('data-syncing')).toBe('true');
    expect(mark?.getAttribute('data-pull')).toBe('true');
    expect((mark as HTMLElement).style.getPropertyValue('--lh-pull')).toBe('1.45');
  });
});
