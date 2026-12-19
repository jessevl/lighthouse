/**
 * @file StageBar.tsx
 * @description The presentational part of the desktop top bar: an icon, the view's name, a quiet meta line, then tools on the right. DockedBar builds on `StageBarTitle`; Listen and Watch draw their own bar with `StageBar` (Frameer's DockedBar; they have no DockedBar of Lighthouse's). `onBack` adds a Back button before the icon, for the show, channel and video pages.
 * Used by: DockedBar, ListenView, WatchView.
 */
import type { ReactNode } from 'react';
import { DockedBar } from '@frameer/shell';
import { LineIcon } from '@/icons/LineIcon';
import { BarSync } from './SyncStatus';

interface StageBarTitleProps {
  /** The glyph before the name (20 px). */
  icon: ReactNode;
  title: string;
  /** The quiet text after the name (a count, a date). */
  meta?: ReactNode;
  /** The full text of the meta line, for the tooltip when a narrow bar drops parts of it. */
  metaTitle?: string;
}

/** The icon, name and quiet count of the bar, exactly as DockedBar draws them. */
export function StageBarTitle({ icon, title, meta, metaTitle }: StageBarTitleProps) {
  return (
    <>
      <span style={{ display: 'inline-flex', flex: 'none', color: 'var(--ink-2)' }}>{icon}</span>
      <b id="stage-title" data-testid="stage-title" className="lh-dock-title" title={title}>{title}</b>
      <span className="lh-dock-count" data-testid="stage-count" title={metaTitle}>{meta}</span>
    </>
  );
}

interface StageBarProps extends StageBarTitleProps {
  actions?: ReactNode;
  onBack?: () => void;
  'data-testid'?: string;
}

export function StageBar({ icon, title, meta, actions, onBack, ...rest }: StageBarProps) {
  return (
    <DockedBar
      testId={rest['data-testid'] ?? 'stage-bar'}
      data-story="false"
      crumbs={
        <span className="flex min-w-0 flex-1 items-center gap-2 pl-2.5">
          {onBack ? (
            <button type="button" className="lh-tool" aria-label="Back" title="Back" onClick={onBack}>
              <LineIcon name="back" size={18} />
            </button>
          ) : null}
          <StageBarTitle icon={icon} title={title} meta={meta} />
        </span>
      }
      status={<BarSync />}
      trailing={actions ? <div className="flex items-center gap-2">{actions}</div> : undefined}
    />
  );
}
