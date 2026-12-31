import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { bindPages, sectionSummaries } from '@/lib/edition/binder';
import { gridFor, gridOf } from '@/lib/edition/grid';
import { makeBinding } from '@/lib/edition/test-fixtures';
import type { EditionBinding, SectionSummary } from '@/lib/edition/types';
import { PageView } from '../PageView';
import { bandLine } from './Band';

vi.mock('@/components/pictures/LazyPictures', () => ({ StoryPicture: () => <i data-testid="story-picture" />, BookPicture: () => null, EmptyPicture: () => null, BundlePicture: () => null }));

const NONE: ReadonlySet<string> = new Set();

/** The first opener of a folder section in a binding, drawn on a wide grid. */
function opener(binding: EditionBinding, grid = gridOf(7, 6)) {
  const pages = bindPages(binding, grid, { read: NONE });
  const page = pages.find((p) => p.template === 'opener' && binding.sections.find((s) => s.id === p.sectionId)?.kind === 'folder');
  if (!page) return null;
  const sections = sectionSummaries(binding, pages, NONE);
  const { container } = render(<PageView page={page} cards={binding.cards} grid={grid} sections={sections} readIds={NONE} showNumbers={false} onOpen={() => {}} onJumpSection={() => {}} />);
  return container;
}

describe('an opener\'s object', () => {
  it('shows the section\'s object in the head when none of the stories on the page has a photo', () => {
    const binding = makeBinding({ count: 80, pictures: 0 });
    const page = opener(binding);
    expect(page).not.toBeNull();
    expect(page?.querySelector('[data-testid="opener-art"]')).not.toBeNull();
  });

  it('shows nothing extra when any story on the page has a photo', () => {
    const binding = makeBinding({ count: 80, pictures: 1 });
    const page = opener(binding);
    expect(page).not.toBeNull();
    expect(page?.querySelector('[data-testid="opener-art"]')).toBeNull();
  });
});

describe('the phone\'s section band', () => {
  // A 390 px phone's page: 2 x 6.
  const phone = gridFor(366, 626, { phone: true });

  it('replaces the Opener\'s head with the band: the name, one summary line and the folder\'s object', () => {
    const binding = makeBinding({ count: 80, pictures: 0 });
    const page = opener(binding, phone);
    expect(page).not.toBeNull();
    expect(page?.querySelector('.ed-opener-head')).toBeNull();
    const band = page?.querySelector('.ed-sband');
    expect(band).not.toBeNull();
    expect(band?.querySelector('.ed-sband-line')?.textContent).toMatch(/^\d+ stories · \d+ min/);
    expect(band?.querySelector('[data-testid="opener-art"]')).not.toBeNull();
  });

  it('reads "9 stories · 9 min · A, B and 2 more"', () => {
    const summary: SectionSummary = { id: 's', kind: 'folder', title: 'Developers', folderId: 'f', count: 9, left: 9, minutes: 9.2, bestTitle: '', firstPage: 1, pages: 2, feeds: ['Hacker News', 'Lobsters', 'LWN', 'Simon'] };
    expect(bandLine(summary)).toBe('9 stories · 9 min · Hacker News, Lobsters and 2 more');
    expect(bandLine({ ...summary, count: 1, minutes: 0, feeds: ['Aeon'] })).toBe('1 story · Aeon');
    expect(bandLine(undefined)).toBe('');
  });
});
