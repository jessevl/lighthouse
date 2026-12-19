import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { bindPages, sectionSummaries } from '@/lib/edition/binder';
import { gridOf } from '@/lib/edition/grid';
import { makeBinding } from '@/lib/edition/test-fixtures';
import { PageView } from '../PageView';
import { tooSmall } from './parts';

const NONE: ReadonlySet<string> = new Set();

function leadOf(pictures: number, grid = gridOf(7, 6)) {
  const binding = makeBinding({ count: 80, pictures });
  const pages = bindPages(binding, grid, { read: NONE });
  const sections = sectionSummaries(binding, pages, NONE);
  const cover = defined(pages.find((p) => p.kind === 'cover'));
  const { container } = render(<PageView page={cover} cards={binding.cards} grid={grid} sections={sections} readIds={NONE} showNumbers={false} onOpen={() => {}} onJumpSection={() => {}} />);
  return container.querySelector('.ed-cover-lead') as HTMLElement;
}

describe('a story panel without a photo', () => {
  it('gives the object its own band where the text would take most of a narrow lead, so nothing lies under a letter', () => {
    const lead = leadOf(0, gridOf(2, 5));
    expect(lead.getAttribute('data-art')).toBe('tight');
    const box = lead.querySelector('.ed-pic-box') as HTMLElement;
    const band = parseFloat(box.style.height);
    expect(band).toBeGreaterThan(0);
    // The headline is fitted again to what is left under the band.
    expect(lead.querySelector('.ed-body')).not.toBeNull();
  });

  it('shows its clay object in the photo\'s place on a lead tile, under the same scrim and with the same text', () => {
    const lead = leadOf(0);
    expect(lead.getAttribute('data-pic')).toBe('yes');
    expect(lead.getAttribute('data-art')).toBe('object');
    const box = lead.querySelector('.ed-pic-box') as HTMLElement;
    expect(box.querySelector('img')).toBeNull();
    // The object is decoration, hidden from assistive technology; the headline is still the slot's one button.
    expect(box.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(lead.querySelectorAll('button')).toHaveLength(1);
  });

  it('keeps the photo when the story has one', () => {
    const lead = leadOf(1);
    expect(lead.getAttribute('data-pic')).toBe('yes');
    expect(lead.getAttribute('data-art')).toBeNull();
    expect(lead.querySelector('.ed-pic-box img')).not.toBeNull();
  });
});

/** Narrows a value the test has just arranged to exist; a miss fails the test with a clear message instead of a TypeError later. */
function defined<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}

describe('tooSmall', () => {
  it('drops a picture stretched past 1.6 times, keeps a sharp one and one not yet measured', () => {
    expect(tooSmall(240, 640)).toBe(true);
    expect(tooSmall(400, 640)).toBe(false);
    expect(tooSmall(240, 315)).toBe(false);
    expect(tooSmall(0, 640)).toBe(false);
  });
});
