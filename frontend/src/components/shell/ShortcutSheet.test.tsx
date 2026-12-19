/**
 * @file ShortcutSheet.test.tsx
 * @description The shortcut sheet's keycaps picture: it appears in the header while the sheet is open and is not mounted (so its chunk is not fetched) while it is closed.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ShortcutSheet } from './ShortcutSheet';

vi.mock('./usePhoneShell', () => ({ usePhoneShell: () => false }));
vi.mock('@/components/pictures/LazyPictures', () => ({
  EmptyPicture: ({ scene }: { scene: string }) => <span data-testid="clay" data-scene={scene} />,
}));

describe('ShortcutSheet picture', () => {
  it('draws three keycaps in the header when open', () => {
    render(<ShortcutSheet open onClose={() => {}} />);
    const pic = screen.getByTestId('clay');
    expect(pic.getAttribute('data-scene')).toBe('keycaps');
    expect(pic.closest('header')).not.toBeNull();
  });

  it('leaves the picture out while closed', () => {
    render(<ShortcutSheet open={false} onClose={() => {}} />);
    expect(screen.queryByTestId('clay')).toBeNull();
  });
});
