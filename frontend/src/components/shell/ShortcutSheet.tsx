/**
 * @file ShortcutSheet.tsx
 * @description The keyboard shortcut sheet: `?` opens it, `?`, Esc, the close button or a click outside close it. It lists KEYBOARD_SHORTCUTS (hooks/useKeyboardShortcuts) by section, the same keys as docs/product.md "Keyboard shortcuts"; e-ink leaves out Watch. A native modal <dialog>: it holds focus while open and hands it back when it closes. Keys pressed inside it stay inside, so j, k or Esc do not also move or close the story behind it. Desktop only: the phone shell has no keyboard, so there the sheet is never shown.
 * A picture of three keycaps (j, k, space) sits in the header.
 * Used by: ShellModals.
 */
import { useEffect, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { EmptyPicture } from '@/components/pictures/LazyPictures';
import { LineIcon } from '@/icons/LineIcon';
import { KEYBOARD_SHORTCUTS } from '@/hooks/useKeyboardShortcuts';
import { useSettingsStore } from '@/stores/settings';
import { usePhoneShell } from './usePhoneShell';
import './shortcut-sheet.css';

interface ShortcutSheetProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutSheet({ open, onClose }: ShortcutSheetProps) {
  const phone = usePhoneShell();
  // E-ink has no Watch, so its keys are left out there.
  const eink = useSettingsStore((s) => s.einkMode);
  const ref = useRef<HTMLDialogElement>(null);
  const shown = open && !phone;

  useEffect(() => {
    // The window became the phone shell while the sheet was open: it closes.
    if (open && phone) onClose();
  }, [open, phone, onClose]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (shown && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!shown && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [shown]);

  if (phone) return null;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDialogElement>) => {
    // The app's own key bindings listen on window; none of them act while the sheet is up.
    event.stopPropagation();
    if (event.key === '?') {
      event.preventDefault();
      onClose();
    }
  };
  // A click on the dialog itself (not its content) is a click on the backdrop.
  const onClick = (event: ReactMouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <dialog
      ref={ref}
      // Today's page keys and the video page's keys stand down while any [role="dialog"] is in the document, so the
      // closed sheet (kept mounted to hand focus back) carries the attribute only while it is up.
      role={shown ? 'dialog' : undefined}
      className="lh-keys"
      aria-labelledby="lh-keys-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onKeyDown={onKeyDown}
      onClick={onClick}
      data-testid="shortcut-sheet"
    >
      <div className="lh-keys-in">
        <header className="lh-keys-head">
          <h2 id="lh-keys-title">Keyboard shortcuts</h2>
          {shown ? (
            // Three keycaps (j, k, space): decoration. Only mounted while the sheet is open, so the clay chunk is not fetched for a sheet nobody opened.
            <span className="lh-keys-pic">
              <EmptyPicture scene="keycaps" />
            </span>
          ) : null}
          <button type="button" className="lh-keys-x" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <LineIcon name="close" inherit size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="lh-keys-groups">
          {KEYBOARD_SHORTCUTS.filter((group) => !(group.watch && eink)).map((group) => (
            <section key={group.category} className="lh-keys-group" aria-labelledby={`lh-keys-${slug(group.category)}`}>
              <h3 id={`lh-keys-${slug(group.category)}`} className="lh-keys-kick">{group.category}</h3>
              <dl>
                {group.shortcuts.map((s) => (
                  <div key={s.description} className="lh-keys-row">
                    <dt>
                      {s.keys.map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}
                    </dt>
                    <dd>{s.description}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-');
