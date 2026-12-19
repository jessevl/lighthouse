/**
 * @file StoryAi.tsx
 * @description The machine text of an open story, each wearing Frameer's AI mark. `StorySummary`: a long read's summary
 * at the top, its one sentence on what the story is about and its three points under it, both shown on every visit;
 * the chevron folds the points away (the sentence stays) and opens them again; its sheet offers "Hide AI summaries".
 * `TranslateChip` and `StoryTranslation`: on demand, the story in the person's first language, streamed into an
 * "Translated by AI" block that takes the text's place, the original one tap away. Nothing shows an error: a
 * translation that fails gives the original back.
 * Used by: components/entries/ArticleContent.
 */
import { useState } from 'react';
import { AiBlock, AiStreamingText } from '@frameer/components/ui/ai';
import { LineIcon } from '@/icons/LineIcon';
import { useAiShow, useAiStore } from '@/stores/ai';
import { LANGUAGE_NAMES } from '@/lib/story-lang';
import type { Entry } from '@/types/api';
import type { TranslationState } from '@/hooks/useStoryTranslation';
import './story-ai.css';

export function StorySummary({ entry }: { entry: Entry }) {
  const show = useAiShow('summary');
  const ai = entry.ai;
  // Open on every story; folding hides the points of this story only.
  const [folded, setFolded] = useState<string | null>(null);
  const open = folded !== entry.id;
  if (!show || !ai) return null;
  return (
    <AiBlock
      label="AI summary"
      className="lh-story-ai"
      testId="story-summary"
      model={ai.model}
      source="this story"
      actions={[{ label: 'Hide AI summaries', onSelect: () => void useAiStore.getState().setHidden('summary', true) }]}
      tools={
        <button
          type="button"
          className={open ? 'lh-ai-tool' : 'lh-ai-tool lh-ai-unfold'}
          aria-expanded={open}
          aria-controls={`story-points-${entry.id}`}
          aria-label={open ? 'Hide the points' : `Show the ${ai.points.length} points`}
          title={open ? 'Hide the points' : undefined}
          onClick={() => setFolded(open ? entry.id : null)}
          data-testid="story-summary-toggle"
        >
          {open ? null : <span>{ai.points.length} points</span>}
          <LineIcon name={open ? 'chevup' : 'chevdown'} size={14} aria-hidden="true" />
        </button>
      }
    >
      {ai.dek ? <p className="lh-ai-dek">{ai.dek}</p> : null}
      {open ? (
        <ul className="lh-ai-points" id={`story-points-${entry.id}`}>
          {ai.points.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      ) : null}
    </AiBlock>
  );
}

export function TranslateChip({ lang, active, onToggle }: { lang: string; active: boolean; onToggle: () => void }) {
  const to = useAiStore((s) => s.status?.languages[0] ?? 'en');
  const name = LANGUAGE_NAMES[to] ?? to;
  return (
    <button
      type="button"
      className="lh-chip lh-chip-btn lh-translate"
      aria-pressed={active}
      onClick={onToggle}
      title={active ? 'Show the original' : `Translate into ${name} with AI (from ${LANGUAGE_NAMES[lang] ?? lang})`}
      data-testid="story-translate"
    >
      <LineIcon name="globe" size={14} aria-hidden="true" />
      {active ? 'Original' : `Translate · AI`}
    </button>
  );
}

export function StoryTranslation({ state, onOriginal }: { state: TranslationState; onOriginal: () => void }) {
  const model = useAiStore((s) => s.status?.models.text);
  if (state.phase === 'off') return null;
  const to = state.phase === 'ready' ? state.result.to : useAiStore.getState().status?.languages[0];
  const original = (
    <button type="button" className="lh-ai-tool" onClick={onOriginal} aria-label="Show the original" title="Show the original">
      <LineIcon name="close" size={14} aria-hidden="true" />
    </button>
  );
  return (
    <AiBlock
      label="Translated by AI"
      className="lh-story-ai lh-story-translation"
      testId="story-translation"
      state={state.phase === 'writing' && !state.text ? 'loading' : 'ready'}
      loadingText="Translating…"
      model={state.phase === 'ready' ? state.result.model : model}
      source={`this story, into ${LANGUAGE_NAMES[to ?? ''] ?? to ?? 'your language'}`}
      actions={[{ label: 'Show original', onSelect: onOriginal }]}
      tools={original}
    >
      {state.phase === 'writing' ? (
        <AiStreamingText text={state.text} className="lh-ai-stream" />
      ) : (
        <div className="lh-ai-translation">
          {state.result.title ? <h2>{state.result.title}</h2> : null}
          {state.result.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      )}
    </AiBlock>
  );
}
