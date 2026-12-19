/**
 * @file PaneParts.tsx
 * @description The building blocks every pane shares: the frame with its heading row and header actions, section kickers (with a quiet note beside them), and flat rows with counts. Geometry: the heading row, then 10/10/12 padding, 32 px rows of 13.5 px text, kickers of 11 px/600 uppercase.
 * The heading row is the suite's pane heading (Frameer's `PaneHeading` in a `FRAME_PANE_HEAD` row, as AppFrame draws it): the docked bar's height, colour and hairline at the top of the pane, docked or floating, so the bar reads as one line across the card, the section's name over the pane and the view's over the stage. While the pane docks the heading also carries the sync dot after the name (SyncStatus); otherwise the bar does. Lighthouse draws its own grid rather than AppFrame, so the pane carries the row itself. The phone's Feeds screen hides it (its header names the screen).
 * Used by: the Feeds and Books panes, the Settings pane (SettingsNav).
 */
import type { ReactNode } from 'react';
import { FRAME_PANE_HEAD, PaneHeading } from '@frameer/shell';
import { LineIcon, type LineName } from '@/icons/LineIcon';
import { usePane } from './usePane';
import { failingText } from '@/lib/feed-health';
import { SyncStatus } from './SyncStatus';

export function PaneFrame({
  title,
  label,
  action,
  children,
  footer,
}: {
  title: string;
  /** Names the pane to screen readers when the title alone is not enough ("Settings sections"). */
  label?: string;
  /** The header's round button (Follow a site, Add a show, Add a channel): a plain stroke plus in the quiet round
   * button, as every pane in the suite has it, not a filled coral disc. */
  action?: { label: string; onClick: () => void };
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { docked } = usePane();
  return (
    <nav className="lh-pane" aria-label={label ?? title} data-testid="pane">
      <div className={`lh-ptl ${FRAME_PANE_HEAD}`} data-frame-pane-head="" data-testid="pane-head">
        <PaneHeading
          title={title}
          status={docked ? <SyncStatus /> : undefined}
          actions={
            <>
              {action ? (
                <button type="button" className="lh-rb sm" onClick={action.onClick} aria-label={action.label} title={action.label}>
                  <LineIcon name="plus" size={18} />
                </button>
              ) : null}
              <MinimiseButton />
            </>
          }
        />
      </div>
      <div className="lh-pane-scroll">{children}</div>
      {footer ? <div className="lh-pane-foot">{footer}</div> : null}
    </nav>
  );
}

/** Desktop only: minimise the docked pane into the rail, or keep a minimised one open again (both ⌘\). Not offered where the pane is tucked away for you (an open story, a narrow window). */
function MinimiseButton() {
  const { docked, floating, forced, none, toggle } = usePane();
  if (none || (!docked && !(floating && !forced))) return null;
  const label = docked ? 'Minimise sidebar (⌘\\)' : 'Keep sidebar open (⌘\\)';
  return (
    <button type="button" className="lh-rb sm" onClick={toggle} aria-label={label} title={label} data-testid="pane-minimise">
      <LineIcon name={docked ? 'panelempty' : 'panel'} size={20} />
    </button>
  );
}

/** An uppercase kicker with its content. A heading, so screen readers can jump between sections. */
export function PaneSection({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={title} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div className="lh-pk">
        <h3>{title}</h3>
        {note ? <span className="meta">{note}</span> : null}
      </div>
      {children}
    </section>
  );
}

export interface PaneRowProps {
  label: string;
  /** A line icon, or any node (a feed's favicon, a folder). */
  icon?: LineName | ReactNode;
  /** A quiet second line under the label (Today: "Bound at 06:00 · 14 pages"). The row grows to two lines and has no count. */
  detail?: string;
  /** Quiet trailing number; hidden when zero or absent. */
  count?: number | null;
  current?: boolean;
  disabled?: boolean;
  title?: string;
  sub?: boolean;
  /** The row only reveals more rows: clicking it leaves a floating pane open. */
  keepOpen?: boolean;
  onClick?: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  className?: string;
  /** Replaces the count: a quiet hint such as 'opens in 0.6 s' while a drag hovers. */
  note?: string;
  /** A "+N" chip that announces new stories beside the count (shown for a few seconds after a refresh). */
  chip?: number;
  onKeyDown?: (event: React.KeyboardEvent) => void;
  /** A quiet mark beside the label: the feed (or a feed in the folder) could not be fetched on its last tries. */
  /** A feed that could not be fetched, or the number of such feeds inside a folder: shown as a ringed "!" with the words in its tooltip. */
  failing?: boolean | number;
}

/** A flat pane row: a real button, `aria-current` when it is the current view. */
export function PaneRow({ label, icon, detail, count, current, disabled, title, sub, keepOpen, onClick, onContextMenu, className, note, chip, onKeyDown, failing }: PaneRowProps) {
  return (
    <button
      type="button"
      data-pane-link={keepOpen ? undefined : true}
      className={`lh-pr${sub ? ' sub' : ''}${className ? ` ${className}` : ''}`}
      aria-current={current ? 'page' : undefined}
      disabled={disabled}
      title={title}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
      // The two-line row: the glyph sits with the first line.
      style={detail ? { height: 'auto', minHeight: 'var(--lh-pr-h, 32px)', padding: '9px 10px', alignItems: 'flex-start', gap: 10, whiteSpace: 'normal' } : undefined}
    >
      {typeof icon === 'string' ? <LineIcon name={icon as LineName} size={detail ? 20 : 18} className="flex-shrink-0" style={detail ? { marginTop: 1 } : undefined} /> : icon}
      {detail ? (
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
          <span className="lb" style={{ fontWeight: 650 }}>{label}</span>
          <span data-testid="pane-detail" style={{ fontSize: 11.5, color: 'var(--ink-2)', fontWeight: 400 }}>{detail}</span>
        </span>
      ) : (
      <span className="lb">{label}</span>
      )}
      {failing ? <span className="lh-fail" role="img" aria-label={failingText(failing)} title={failingText(failing)}>!</span> : null}
      {chip && !note ? <span className="lh-newchip" data-testid="new-chip">+{chip.toLocaleString("en-GB")}</span> : null}
      {note ? <span className="c">{note}</span> : count ? <span className="c">{count.toLocaleString('en-GB')}</span> : null}
    </button>
  );
}
