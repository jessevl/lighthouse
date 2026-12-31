/**
 * @file TodayMore.tsx
 * @description What the phone's More sheet adds on Today: the new stories that came since the edition was made (or the new edition that is ready), "New edition now", "While you were away" after an absence, and "What's new" until this build's notes have been opened on this device. The last two open a sheet of their own (`TodayMoreSheet`) in More's place.
 * On a past edition only What's new and While you were away are left: the others would change today's.
 * Used by: shell/mobile/ViewSheet.
 */
import { useState } from 'react';
import { PhoneSheet, SheetRow } from '@/components/shell/mobile/PhoneSheet';
import { useAway } from '@/hooks/useAway';
import { useEffectiveOfflineState } from '@/hooks/useEffectiveOfflineState';
import { LineIcon } from '@/icons/LineIcon';
import { awayDays } from '@/lib/away';
import { bundledWhatsNew } from '@/lib/whatsNew';
import { useEditionStore } from '@/stores/edition';
import { AwayCard } from './AwayCard';
import { useUnreadTotal } from './IssuesMenu';
import { WhatsNewCard } from './WhatsNewCard';
import './todayPills.css';
import './phonePages.css';

/** The card a row opens: the digest since a time, or this build's notes. */
export type TodayCard = { kind: 'away'; since: number } | { kind: 'news' };

export function TodayMoreRows({ onDone, onShow }: { onDone(): void; onShow(card: TodayCard): void }) {
  const pastIssue = useEditionStore((s) => s.issue !== null);
  const due = useEditionStore((s) => s.dueWhileShown);
  const newCount = useEditionStore((s) => s.newCount);
  const { bindNow, addNew, bindManual } = useEditionStore.getState();
  const { effectiveOffline } = useEffectiveOfflineState();
  const unread = useUnreadTotal();
  const away = useAway();
  const [news] = useState(() => {
    const { hasUnseen, release } = bundledWhatsNew();
    return hasUnseen() ? release : null;
  });
  const run = (action: () => Promise<void>) => () => {
    onDone();
    void action();
  };
  const paper = <LineIcon name="edition" size={18} />;
  return (
    <>
      {pastIssue || effectiveOffline ? null : (
        <>
          {due ? (
            <SheetRow icon={paper} label="Open the new edition" onClick={run(bindNow)} />
          ) : newCount > 0 ? (
            <SheetRow icon={<LineIcon name="plus" size={18} />} label={newCount === 1 ? 'Add the new story' : `Add the ${newCount.toLocaleString('en-GB')} new stories`} onClick={run(addNew)} />
          ) : null}
          <SheetRow icon={paper} label="New edition now" value={unread ? `${unread.toLocaleString('en-GB')} unread` : undefined} onClick={run(bindManual)} />
        </>
      )}
      {away !== null ? <SheetRow icon={<LineIcon name="recent" size={18} />} label="While you were away" value={`${awayDays(away)} days`} onClick={() => onShow({ kind: 'away', since: away })} /> : null}
      {news ? <SheetRow icon={<LineIcon name="info" size={18} />} label={`What's new in ${news.version}`} onClick={() => onShow({ kind: 'news' })} /> : null}
    </>
  );
}

/** The sheet of the card that is on show. Closing What's new marks its notes seen. */
export function TodayMoreSheet({ card, onClose }: { card: TodayCard | null; onClose(): void }) {
  const [whatsNew] = useState(bundledWhatsNew);
  const close = () => {
    if (card?.kind === 'news') whatsNew.markSeen();
    onClose();
  };
  return (
    <PhoneSheet open={card !== null} onClose={close} label={card?.kind === 'news' ? `What's new in ${whatsNew.release.version}` : 'While you were away'}>
      {card?.kind === 'away' ? <AwayCard since={card.since} onDone={close} /> : card ? <WhatsNewCard release={whatsNew.release} /> : null}
    </PhoneSheet>
  );
}
