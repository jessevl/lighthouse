/**
 * @file EditionAi.test.tsx
 * @description The cover's editor's note: its paragraphs of prose with the AI mark, each sentence followed by pills
 * for the stories it cites (the feed's short name, opening the story); a citation of a story not in the edition
 * draws nothing; the cover can give it its first sentences alone, with "Read on" after them that opens the rest.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EditorNote } from './EditionAi';
import type { EditionAiLine, StoryCard } from '@/lib/edition/types';

const card = (id: string, feedTitle: string, title: string) => ({ id, feedTitle, title }) as unknown as StoryCard;
const cards: Record<string, StoryCard> = { a: card('a', 'NOS Nieuws', 'Explosie in Servië'), b: card('b', 'BBC World', 'Serbia explosion'), c: card('c', 'Ars Technica', 'Discord drops Electron') };
const lines: EditionAiLine[] = [
  { text: 'A blast destroyed homes in a Serbian village.', ids: ['a', 'b'], para: 0 },
  { text: 'Rescue teams are still searching the rubble.', ids: ['a'], para: 0 },
  { text: 'In technology, Discord is moving its client to Rust.', ids: ['c', 'gone'], para: 1 },
];

describe('EditorNote', () => {
  it('reads as prose in paragraphs, the cited stories as pills after each sentence', () => {
    const onOpen = vi.fn();
    render(<EditorNote lines={lines} model="Qwen3.5-4B" cards={cards} onOpen={onOpen} />);
    const note = screen.getByTestId('edition-note');
    expect(note.textContent).toContain("Editor's note, by AI");
    const paras = note.querySelectorAll('.ed-note-para');
    expect(paras).toHaveLength(2);
    expect(paras[0].textContent).toContain('A blast destroyed homes in a Serbian village.NOS NieuwsBBC World');
    const pills = [...note.querySelectorAll('.fr-ai-cite')].map((p) => p.textContent);
    expect(pills).toEqual(['NOS Nieuws', 'BBC World', 'NOS Nieuws', 'Ars Technica']);
    fireEvent.click(screen.getByRole('button', { name: 'BBC World: Serbia explosion' }));
    expect(onOpen).toHaveBeenCalledWith('b');
  });

  it('draws only the sentences the cover gives it', () => {
    render(<EditorNote lines={lines.slice(0, 2)} model="m" cards={cards} onOpen={() => {}} />);
    expect(screen.getByTestId('edition-note').querySelectorAll('.ed-note-para')).toHaveLength(1);
    expect(screen.queryByText(/Discord/)).toBeNull();
  });

  it('ends a shortened note with "Read on" and an opened one with "Show less"', () => {
    const onToggle = vi.fn();
    const { rerender } = render(<EditorNote lines={lines.slice(0, 2)} model="m" cards={cards} onOpen={() => {}} toggle="more" onToggle={onToggle} />);
    const more = screen.getByTestId('edition-note-toggle');
    expect(more.textContent).toBe('Read on');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('edition-note').querySelector('.ed-note-para')?.lastElementChild).toBe(more);
    fireEvent.click(more);
    expect(onToggle).toHaveBeenCalledOnce();
    rerender(<EditorNote lines={lines} model="m" cards={cards} onOpen={() => {}} toggle="less" onToggle={onToggle} />);
    const less = screen.getByTestId('edition-note-toggle');
    expect(less.textContent).toBe('Show less');
    expect(less.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('edition-note').classList.contains('ed-note-open')).toBe(true);
    expect(screen.getAllByTestId('edition-note-toggle')).toHaveLength(1);
  });

  it('has no toggle when the whole note fits', () => {
    render(<EditorNote lines={lines} model="m" cards={cards} onOpen={() => {}} />);
    expect(screen.queryByTestId('edition-note-toggle')).toBeNull();
  });
});
