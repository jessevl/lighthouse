/**
 * @file PaneParts.test.tsx
 * @description The pane's heading row: the suite's pane heading (Frameer's FRAME_PANE_HEAD row, the docked bar's height, colour and hairline) at the very top of the pane, with the section's name as its h2 and the pane's actions (the +, Minimise) after it; the rows follow below it, not inside it. The pane state is stubbed.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FRAME_PANE_HEAD } from '@frameer/shell';
import { PaneFrame, PaneRow } from './PaneParts';

vi.mock('./SyncStatus', () => ({ SyncStatus: () => <i data-testid="sync-dot" /> }));
vi.mock('./usePane', () => ({ usePane: () => ({ docked: true, floating: false, forced: false, none: false, open: false, toggle: vi.fn(), hover: {} }) }));

describe('PaneFrame', () => {
  it('opens with the heading row: the section, then the pane’s actions, in the bar’s shape', () => {
    const onAdd = vi.fn();
    render(
      <PaneFrame title="Feeds" action={{ label: 'Follow a site', onClick: onAdd }}>
        <PaneRow label="All feeds" icon="allboards" />
      </PaneFrame>,
    );
    const pane = screen.getByRole('navigation', { name: 'Feeds' });
    const head = screen.getByTestId('pane-head');
    // First in the pane, flush with its top edge, and drawn with the frame's row class.
    expect(pane.firstElementChild).toBe(head);
    expect(head.hasAttribute('data-frame-pane-head')).toBe(true);
    for (const cls of FRAME_PANE_HEAD.split(' ')) expect(head.classList.contains(cls)).toBe(true);
    expect(within(head).getByRole('heading', { name: 'Feeds', level: 2 })).toBeTruthy();
    // While the pane docks, the sync dot follows the section's name.
    expect(within(head).getByRole('heading').nextElementSibling).toBe(within(head).getByTestId('sync-dot'));
    const buttons = within(head).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(buttons).toEqual(['Follow a site', 'Minimise sidebar (⌘\\)']);
    within(head).getByRole('button', { name: 'Follow a site' }).click();
    expect(onAdd).toHaveBeenCalledOnce();
    // The rows sit below the row, not in it.
    expect(within(head).queryByRole('button', { name: 'All feeds' })).toBeNull();
    expect(within(pane).getByRole('button', { name: 'All feeds' })).toBeTruthy();
  });

  it('keeps Minimise alone in the row when the pane has no +', () => {
    render(<PaneFrame title="Books">{null}</PaneFrame>);
    const head = screen.getByTestId('pane-head');
    expect(within(head).getByRole('heading', { name: 'Books', level: 2 })).toBeTruthy();
    expect(within(head).getAllByRole('button').map((b) => b.getAttribute('data-testid'))).toEqual(['pane-minimise']);
  });
});
