/**
 * @file EditionAi.tsx
 * @description The cover's editor's note, as the edition bound it (binding.ai, written by Compass on the server and kept
 * with the edition so it reads offline): "Editor's note, by AI", one or two short paragraphs of prose about what is
 * newsworthy today. Each sentence is followed by the stories it cites as small pills (the feed's name; tapping opens
 * the story); the ids behind a pill come from the app's numbering of the edition, never from the model. It shows only
 * when the person sees Today's AI text (`useAiShow('today')`); its sheet offers "Hide Today's editor's note". A cover
 * short on room shows the lead paragraph (or its first sentences) with "Read on" after it, which opens the whole note;
 * "Show less" folds it again.
 * The phone shows the whole note in its Contents sheet.
 * Used by: components/edition/templates/Cover, ContentsSheet.
 */
import { AiBlock, AiCite } from '@frameer/components/ui/ai';
import { LineIcon } from '@/icons/LineIcon';
import { shortSource } from '@/lib/also-fold';
import { noteParagraphs } from '@/lib/edition/note';
import type { EditionAiLine, StoryCard } from '@/lib/edition/types';
import { useAiStore } from '@/stores/ai';
import './edition-ai.css';

const HIDE = [{ label: "Hide Today's editor's note", onSelect: () => void useAiStore.getState().setHidden('today', true) }];

interface EditorNoteProps {
  lines: EditionAiLine[];
  model: string;
  cards: Record<string, StoryCard>;
  onOpen(id: string): void;
  /** A shortened note ('more') or an opened one ('less') ends with a toggle that calls onToggle. */
  toggle?: 'more' | 'less';
  onToggle?(): void;
}

export function EditorNote({ lines, model, cards, onOpen, toggle, onToggle }: EditorNoteProps) {
  const paras = noteParagraphs(lines);
  return (
    <AiBlock
      label="Editor's note, by AI"
      className={`ed-note${toggle === 'less' ? ' ed-note-open' : ''}`}
      testId="edition-note"
      model={model}
      source="the stories in this edition"
      actions={HIDE}
    >
      {paras.map((para, p) => (
          <p key={p} className="ed-note-para">
            {para.map((line, i) => (
              <span key={i} className="ed-note-sent">
                {line.text}
                {line.ids.map((id) => {
                  const card = cards[id];
                  if (!card) return null;
                  return (
                    <AiCite key={id} onClick={() => onOpen(id)} title={`${card.feedTitle}: ${card.title}`}>
                      {shortSource(card.feedTitle)}
                    </AiCite>
                  );
                })}{' '}
              </span>
            ))}
            {toggle && p === paras.length - 1 ? (
              <button type="button" className="ed-note-toggle" aria-expanded={toggle === 'less'} data-testid="edition-note-toggle" onClick={onToggle}>
                {toggle === 'more' ? 'Read on' : 'Show less'}
                <LineIcon name={toggle === 'more' ? 'chevdown' : 'chevup'} size={13} aria-hidden="true" />
              </button>
            ) : null}
          </p>
        ))}
    </AiBlock>
  );
}
