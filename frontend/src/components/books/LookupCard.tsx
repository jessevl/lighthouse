/**
 * @file LookupCard.tsx
 * @description The card the reader's selection menu opens for "Look up": the word, then its definitions by part of speech with an example, in the book's language, from the server's Wiktionary route. It answers at once with a placeholder line ("Looking up ..."), then the entry; a word without an entry says "No entry for ..." with a link to open Wiktionary, and a failure says it could not look up with Try again. Docks as a side panel on desktop (the side away from the selection) and is a bottom sheet on the phone. Escape and the scrim close it (the selection hook owns both).
 * Used by: EpubReaderChrome (useEpubSelection), entries/useArticleHighlights.
 */
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { DictionaryEntry } from '@/types/api';
import { LineIcon } from '@/icons/LineIcon';
import { wiktionaryUrl } from './lookup';
import './epubReader.css';

type State = { kind: 'loading' } | { kind: 'entry'; entry: DictionaryEntry } | { kind: 'none' } | { kind: 'error' };

interface LookupCardProps {
  word: string;
  /** The book's language tag ("nl", "en-GB"); the server reduces it to its code. */
  language: string;
  tone: React.CSSProperties;
  dark: boolean;
  einkMode: boolean;
  /** The side of the screen a desktop panel docks at (away from the selection); the phone's is a bottom sheet. */
  side?: 'left' | 'right';
  onClose: () => void;
}

export function LookupCard({ word, language, tone, dark, einkMode, side, onClose }: LookupCardProps) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .lookupWord(language, word)
      .then((entry) => live && setState({ kind: 'entry', entry }))
      .catch((error: unknown) => {
        if (!live) return;
        setState(String((error as Error)?.message).startsWith('API Error 404') ? { kind: 'none' } : { kind: 'error' });
      });
    return () => {
      live = false;
    };
  }, [language, word, attempt]);

  return (
    <div
      className="ep-sel ep-lookup"
      role="dialog"
      aria-label={`Look up ${word}`}
      aria-busy={state.kind === 'loading'}
      data-testid="lookup-card"
      data-dark={dark}
      data-eink={einkMode}
      data-dock={side ? 'side' : undefined}
      data-side={side}
      style={tone}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="lk-head">
        <span className="lk-word">{word}</span>
        <button type="button" className="lk-x" aria-label="Close" onClick={onClose}>
          <LineIcon name="close" size={14} inherit />
        </button>
      </div>
      {state.kind === 'loading' && <p className="lk-note">Looking up {word}...</p>}
      {state.kind === 'none' && (
        <p className="lk-note">
          No entry for {'‘'}
          {word}
          {'’'}.{' '}
          <a href={wiktionaryUrl(word)} target="_blank" rel="noreferrer noopener">
            Open Wiktionary
          </a>
        </p>
      )}
      {state.kind === 'error' && (
        <p className="lk-note">
          Could not look that up.{' '}
          <button type="button" className="lk-link" onClick={() => { setState({ kind: 'loading' }); setAttempt((n) => n + 1); }}>
            Try again
          </button>
        </p>
      )}
      {state.kind === 'entry' && (
        <div className="lk-body">
          {state.entry.parts.map((part) => (
            <section key={part.part_of_speech} className="lk-part">
              <h4>{part.part_of_speech}</h4>
              <ol>
                {part.senses.map((sense) => (
                  <li key={sense.definition}>
                    {sense.definition}
                    {sense.example ? <em>{sense.example}</em> : null}
                  </li>
                ))}
              </ol>
            </section>
          ))}
          <a className="lk-src" href={state.entry.url} target="_blank" rel="noreferrer noopener">
            Wiktionary
          </a>
        </div>
      )}
    </div>
  );
}
