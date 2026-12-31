import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { bindPages, sectionSummaries } from '@/lib/edition/binder';
import { gridOf } from '@/lib/edition/grid';
import { makeBinding } from '@/lib/edition/test-fixtures';
import type { EditionBinding } from '@/lib/edition/types';
import { PageView } from '../PageView';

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
