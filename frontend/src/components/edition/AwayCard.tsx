/**
 * @file AwayCard.tsx
 * @description "While you were away": after three days or more away (lib/away), a pill in Today's bar ("While you
 * were away · 5 days", the AI spark first) opens a card that asks the server for an AI digest of what came in since
 * (Compass, on demand) and streams it into "While you were away, by AI": at most five lines, each followed by the
 * stories it cites as pills (the feed's name; a tap opens the story). Shown only when the person sees AI digests and
 * Compass offers them now; once the card was opened, the offer is gone. A failed digest says nothing: the card closes
 * to its plain words.
 * Used by: components/edition/TodayPills, TodayMore.
 */
import { useEffect, useRef, useState } from 'react';
import { AiBlock, AiCite, AiSpark, AiStreamingText } from '@frameer/components/ui/ai';
import { api } from '@/api/client';
import { shortSource, openStory } from '@/lib/also-fold';
import { awayDays, markAwayHandled } from '@/lib/away';
import { useAiStore } from '@/stores/ai';
import type { AiDigest } from '@/types/api';

type Phase = { phase: 'writing'; text: string } | { phase: 'ready'; digest: AiDigest } | { phase: 'empty' };

export function AwayCard({ since, onDone }: { since: number; onDone: () => void }) {
  const [state, setState] = useState<Phase>({ phase: 'writing', text: '' });
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    const ctrl = new AbortController();
    api
      .streamDigest(since, (text) => setState({ phase: 'writing', text }), ctrl.signal)
      .then((digest) => {
        markAwayHandled();
        setState(digest.lines.length > 0 ? { phase: 'ready', digest } : { phase: 'empty' });
      })
      .catch(() => setState({ phase: 'empty' }));
    return () => ctrl.abort();
  }, [since]);

  if (state.phase === 'empty') {
    return (
      <section className="tp-away-card" data-testid="away-card">
        <p className="tp-away-quiet">Nothing much happened while you were away.</p>
      </section>
    );
  }
  const names = state.phase === 'ready' ? new Map(state.digest.stories.map((s) => [s.id, s])) : null;
  return (
    <section className="tp-away-card" data-testid="away-card">
      <AiBlock
        label="While you were away, by AI"
        state={state.phase === 'writing' && state.text === '' ? 'loading' : 'ready'}
        loadingText="Reading what came in…"
        model={state.phase === 'ready' ? state.digest.model : useAiStore.getState().status?.models.text}
        source={`your stories of the last ${awayDays(since)} days`}
        actions={[{ label: 'Hide AI digests', onSelect: () => { void useAiStore.getState().setHidden('digest', true); onDone(); } }]}
        testId="away-digest"
      >
        {state.phase === 'writing' ? (
          <AiStreamingText text={state.text} className="tp-away-stream" />
        ) : (
          <ul className="tp-away-lines">
            {state.digest.lines.map((line, i) => (
              <li key={i}>
                {line.text}{' '}
                {line.ids.map((id) => {
                  const s = names?.get(id);
                  if (!s) return null;
                  return (
                    <AiCite key={id} title={`${s.feed}: ${s.title}`} onClick={() => { onDone(); openStory(id); }}>
                      {shortSource(s.feed)}
                    </AiCite>
                  );
                })}
              </li>
            ))}
          </ul>
        )}
      </AiBlock>
    </section>
  );
}

/** The pill's own words: the spark, then how long the person was away. */
export function AwayPillLabel({ from }: { from: number }) {
  return (
    <>
      <AiSpark size={13} />
      <span>While you were away</span>
      <span className="tp-meta">{awayDays(from)} days</span>
    </>
  );
}
