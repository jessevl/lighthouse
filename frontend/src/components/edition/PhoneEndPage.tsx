/**
 * @file PhoneEndPage.tsx
 * @description The last page of Today on the phone: the coast, "That's today", what was read and when the next edition comes, then "Mark the other N read" (with Undo) and the way back to the front page. The picture gives way first on a short stage. Stories held for tomorrow wait in it as boats, and the words say so.
 * Used by: EditionView.
 */
import { CoastPicture } from '@/components/pictures/LazyPictures';
import { nextBindTime, useEditionStore } from '@/stores/edition';
import { useTally } from './useTally';

const stories = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'story' : 'stories'}`;

export function PhoneEndPage() {
  const kind = useEditionStore((s) => s.binding?.kind);
  const issue = useEditionStore((s) => s.issue);
  const markRest = useEditionStore((s) => s.markRest);
  const home = useEditionStore((s) => s.home);
  const { total, rest, held } = useTally();
  const read = total - rest;
  const tally = rest === 0 ? 'You read every story.' : read === 0 ? `${stories(total)}, none read yet.` : `You read ${read.toLocaleString('en-GB')} of ${stories(total)}.`;
  return (
    <div className="ed-pe" data-testid="edition-end">
      <div className="ed-pe-coast" data-testid="edition-coast">
        <CoastPicture kind={kind} held={held} />
      </div>
      <h2>{issue !== null ? "That's this edition" : "That's today"}</h2>
      <p data-testid="edition-tally">
        {tally}
        {issue === null ? ` The next edition comes at ${nextBindTime()}.` : null}
        {held.length > 0 ? <span data-testid="edition-held-note"> {stories(held.length)} {held.length === 1 ? 'waits' : 'wait'} for tomorrow.</span> : null}
      </p>
      {rest > 0 ? (
        <button type="button" className="ed-pe-mark" data-testid="edition-mark-rest" onClick={() => void markRest()}>
          Mark the other {rest.toLocaleString('en-GB')} read
        </button>
      ) : null}
      <button type="button" className="ed-pe-back" data-testid="edition-leave" onClick={home}>
        Back to the front page
      </button>
    </div>
  );
}
