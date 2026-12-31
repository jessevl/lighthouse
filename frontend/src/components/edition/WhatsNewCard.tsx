/**
 * @file WhatsNewCard.tsx
 * @description This build's release notes as a list, each with its kind. Its frame is the caller's: a popover under the bar's pill, or the phone's sheet.
 * Used by: TodayPills, TodayMore.
 */
import type { bundledWhatsNew } from '@/lib/whatsNew';

export function WhatsNewCard({ release }: { release: ReturnType<typeof bundledWhatsNew>['release'] }) {
  return (
    <section className="tp-news-card" data-testid="whats-new-card">
      <h2>What&apos;s new in {release.version}</h2>
      <ul>
        {release.notes.map((note, i) => (
          <li key={i}>
            <span className="tp-kind">{note.kind}</span>
            {note.text}
          </li>
        ))}
      </ul>
    </section>
  );
}
