/**
 * @file WaysIn.test.tsx
 * @description The Add dialog's ways in: six real buttons (five without Books), the picked one pressed, picking by press (they are real buttons, so Enter and Space press them), arrow keys moving between cards, and the book card choosing a file rather than a pane.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WAYS, waysFor } from './addModel';
import { WaysIn } from './WaysIn';

vi.mock('@/components/pictures/LazyPictures', () => ({
  EmptyPicture: ({ scene }: { scene: string }) => <span data-testid="clay" data-scene={scene} />,
}));

const setup = (booksOn = true, value: 'website' | 'opml' = 'website') => {
  const onPick = vi.fn();
  const onBook = vi.fn();
  render(<WaysIn ways={waysFor(booksOn)} value={value} onPick={onPick} onBook={onBook} />);
  return { onPick, onBook };
};

describe('WaysIn', () => {
  it('shows a card with its object for every way, the book only where Books is on', () => {
    setup(true);
    expect(screen.getAllByRole('button')).toHaveLength(WAYS.length);
    expect(screen.getAllByTestId('clay').map((n) => n.getAttribute('data-scene'))).toEqual(['letterbox', 'letterCrate', 'radio', 'tv', 'noticeboard', 'bookStack']);
    document.body.innerHTML = '';
    setup(false);
    expect(screen.getAllByRole('button')).toHaveLength(WAYS.length - 1);
    expect(screen.queryByRole('button', { name: /A book/ })).toBeNull();
  });

  it('presses the picked card only', () => {
    setup(true, 'opml');
    expect(screen.getByRole('button', { name: /Your OPML file/ }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /A website/ }).getAttribute('aria-pressed')).toBe('false');
    // The book is an action, not a place to stay.
    expect(screen.getByRole('button', { name: /A book/ }).hasAttribute('aria-pressed')).toBe(false);
  });

  it('picks the card that is pressed', () => {
    const { onPick } = setup();
    fireEvent.click(screen.getByRole('button', { name: /A podcast/ }));
    expect(onPick).toHaveBeenLastCalledWith('podcast');
    fireEvent.click(screen.getByRole('button', { name: /A subreddit/ }));
    expect(onPick).toHaveBeenLastCalledWith('subreddit');
  });

  it('moves focus between cards with the arrow keys, wrapping at the ends', () => {
    setup();
    const at = (name: RegExp) => screen.getByRole('button', { name });
    at(/A website/).focus();
    fireEvent.keyDown(at(/A website/), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(at(/Your OPML file/));
    fireEvent.keyDown(at(/Your OPML file/), { key: 'ArrowLeft' });
    fireEvent.keyDown(at(/A website/), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(at(/A book/));
  });

  it('opens the file chooser for the book and passes the chosen EPUB on', () => {
    const { onPick, onBook } = setup();
    const input = screen.getByTestId('epub-file') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: /A book/ }));
    expect(click).toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
    const file = new File(['x'], 'moby.epub', { type: 'application/epub+zip' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(onBook).toHaveBeenCalledWith(file);
  });
});
