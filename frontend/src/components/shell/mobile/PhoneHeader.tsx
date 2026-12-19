/**
 * @file PhoneHeader.tsx
 * @description The phone header, Frameer's PhoneHeader with Lighthouse's pieces in its slots: the mark (a back button inside a drill-down, otherwise the still Lighthouse mark) the title always shown with the sync dot right after it (SyncStatus, also the refresh button), the tools Search and More as flat icons, and under the bar the large title with its quiet subtitle. Scrolling the list collapses the large title and fades a compact title pill in between the buttons (Frameer's `--title-p` on the `.lh-phone` root, no re-render per scroll event). The header sits in the flow above the screen, so the views start right under it (`--app-header-offset` is 0 on the phone).
 * Used by: PhoneShell.
 */
import type { ReactNode } from 'react';
import { PhoneHeader as FrameerPhoneHeader, PhoneTool } from '@frameer/shell';
import { LineIcon } from '@/icons/LineIcon';
import { LighthouseMark } from '@/components/brand/LighthouseMark';
import { SyncStatus } from '../SyncStatus';
import { EinkPageCount } from '../EinkPageCount';

interface PhoneHeaderProps {
  title: string;
  subtitle?: string;
  /** The subtitle opens something (Today's issues): it is drawn as a button. */
  onSubtitle?: () => void;
  /** Shown instead of the mark: a drill-down view returns to where it came from. */
  onBack?: () => void;
  backLabel?: string;
  onSearch?: () => void;
  onMore: () => void;
  /** Tools of the section (Books' upload), between the title and the pills. */
  actions?: ReactNode;
  /** Hides the large title and keeps the compact pill showing (a screen with its own heading). */
  compact?: boolean;
  /** Replaces the compact title pill and stays visible (the Saved segments). */
  center?: ReactNode;
  /** The screen, so the collapse starts again from the top when it changes. */
  scrollKey?: string;
}

/**
 * The lists collapse the large title. While a story is open over them nothing does: the list scrolls itself to the story behind it and
 * the story scrolls too, and either would shrink the header under the overlay, a 0.079 layout shift on the story tap. PhoneShell
 * brings the title back in step with the list when the story closes.
 */
const listScroller = (el: HTMLElement) =>
  el.matches('.content-below-header, [data-phone-scroll]') && !el.closest('[data-phone-reader]') && document.documentElement.dataset.phoneReader !== 'open';

export function PhoneHeader({ title, subtitle, onSubtitle, onBack, backLabel = 'Back', onSearch, onMore, actions, compact, center, scrollKey }: PhoneHeaderProps) {
  return (
    <FrameerPhoneHeader
      title={title}
      subtitle={subtitle}
      onSubtitle={onSubtitle}
      leading={<LighthouseMark size={30} />}
      status={<SyncStatus />}
      back={onBack ? { label: backLabel, onClick: onBack } : undefined}
      center={
        center ?? (
          // Frameer's own pill centres its text in a flex box, which clips the start of a long name; this one truncates at the end and carries the full name as its tooltip.
          <span className="fr-phead-title lh-phead-title" aria-hidden="true" data-compact={compact ? 'true' : undefined} title={title}>
            {title}
          </span>
        )
      }
      compact={compact}
      scrollKey={scrollKey}
      scrollRoot=".lh-phone"
      scrollers={listScroller}
      subtitleLabel="Issues"
      subtitleTestId="edition-issues"
      actions={
        <>
          {actions}
          <EinkPageCount />
        </>
      }
      tools={
        <>
          {onSearch ? (
            <PhoneTool label="Search" onClick={onSearch}>
              <LineIcon name="search" size={19} inherit />
            </PhoneTool>
          ) : null}
          <PhoneTool label="More" onClick={onMore} aria-haspopup="dialog">
            <LineIcon name="more" size={19} inherit />
          </PhoneTool>
        </>
      }
    />
  );
}
