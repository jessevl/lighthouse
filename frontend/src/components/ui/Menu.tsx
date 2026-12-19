/**
 * @file Menu.tsx
 * @description The app's context menu: a 284px card of 32px rows with a header, a quick row of four, a hue row, separators and flyout submenus one level down. Built from data (MenuNode) so the article, feed and folder menus share it.
 * Keyboard: Up/Down and Home/End move focus, Enter and Space activate, Right opens a submenu, Left or Esc closes it, Esc closes the menu and focus returns to where it came from. Frameer's ContextMenu has no keyboard model, so this wraps nothing of it; it is the app-level menu D6 allows.
 * Used by: MenusHost (article, feed and folder menus).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { HUES, hueVar, type HueName } from '@frameer/lib/hues';
import './menus.css';

export interface QuickItem {
  id: string;
  label: string;
  icon: ReactNode;
  /** Set for a toggle (Read later): the tile shows as pressed. */
  pressed?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export type MenuNode =
  | { type: 'header'; icon?: ReactNode; label: string }
  | { type: 'label'; label: string }
  | { type: 'quick'; items: QuickItem[] }
  | { type: 'item'; id: string; label: string; /** A second, quieter line under the label (Views .mi .sub); aria-hidden, so the row keeps its short name. */ hint?: string; /** A quiet row, like Make this the default. */ muted?: boolean; icon?: ReactNode; shortcut?: string; /** A choice or a toggle: the row ticks when true (role menuitemradio). */ checked?: boolean; danger?: boolean; disabled?: boolean; onSelect?: () => void; /** A link row: drawn as an anchor that opens the address in a new tab (so middle-click and "Copy link address" work); `onSelect` still runs. */ href?: string; submenu?: MenuNode[]; submenuLabel?: string; /** Extra attributes for the row (a test id, a data attribute, a fuller accessible name). */ attrs?: Record<string, string> }
  | { type: 'hues'; label: string; value: HueName; onPick: (hue: HueName) => void }
  | { type: 'sep' };

export interface MenuProps {
  nodes: MenuNode[];
  ariaLabel: string;
  /** Where the pointer was (viewport coordinates) or, from the keyboard, the corner of the element. */
  x: number;
  y: number;
  onClose: () => void;
  /** The element that gets focus back when the menu closes. */
  restoreFocus?: HTMLElement | null;
  /** The button that opened the menu and toggles it itself: pressing it is not an outside press. */
  toggleAnchor?: HTMLElement | null;
}

const MARGIN = 8;
const FOCUSABLE = '[data-mi]:not([aria-disabled="true"])';

function focusables(panel: HTMLElement | null): HTMLElement[] {
  return panel ? Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)) : [];
}

interface PanelProps {
  nodes: MenuNode[];
  ariaLabel: string;
  anchor: { x: number; y: number; /** a flyout is placed beside this box instead of at the point */ box?: DOMRect };
  depth: number;
  autoFocus: boolean;
  onSelectDone: () => void;
  onEscape: () => void;
}

function MenuPanel({ nodes, ariaLabel, anchor, depth, autoFocus, onSelectDone, onEscape }: PanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [open, setOpen] = useState<{ id: string; focus: boolean; el: HTMLElement } | null>(null);

  const boxLeft = anchor.box?.left;
  const boxRight = anchor.box?.right;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { offsetWidth: w, offsetHeight: h } = el;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = anchor.x;
    let top = anchor.y;
    if (boxLeft !== undefined && boxRight !== undefined) {
      // A flyout: to the right of its parent, or to the left if there is no room; top aligned with its row.
      left = boxRight + 4;
      if (left + w > vw - MARGIN) left = boxLeft - w - 4;
      top = anchor.y - 6;
    }
    left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));
    top = Math.max(MARGIN, Math.min(top, vh - h - MARGIN));
    setPos({ left, top });
  }, [anchor.x, anchor.y, boxLeft, boxRight]);

  useEffect(() => {
    // Only once placed: an element that is still hidden cannot take focus.
    if (!autoFocus || !pos) return;
    focusables(ref.current)[0]?.focus({ preventScroll: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- focus moves once the menu is placed (pos goes from null to set), not on every move
  }, [autoFocus, pos !== null]);

  const move = (current: HTMLElement | null, to: 'next' | 'prev' | 'first' | 'last') => {
    const list = focusables(ref.current);
    if (list.length === 0) return;
    const index = current ? list.indexOf(current) : -1;
    const target = to === 'first' ? 0 : to === 'last' ? list.length - 1 : to === 'next' ? (index + 1) % list.length : (index - 1 + list.length) % list.length;
    list[target]?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Nothing the menu is open over should react to keys meant for the menu (j/k, m, s and Enter are global shortcuts).
    if (event.key !== 'Tab') event.stopPropagation();
    const current = (event.target as HTMLElement).closest<HTMLElement>('[data-mi]');
    const inGrid = current?.hasAttribute('data-grid');
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(current, 'next');
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(current, 'prev');
        break;
      case 'Home':
        event.preventDefault();
        move(current, 'first');
        break;
      case 'End':
        event.preventDefault();
        move(current, 'last');
        break;
      case 'ArrowRight': {
        event.preventDefault();
        const id = current?.getAttribute('data-mi-id');
        if (inGrid) move(current, 'next');
        else if (id && current?.getAttribute('aria-haspopup')) setOpen({ id, focus: true, el: current });
        break;
      }
      case 'ArrowLeft':
        event.preventDefault();
        if (inGrid) move(current, 'prev');
        else if (depth > 0) onEscape();
        break;
      case 'Escape':
        event.preventDefault();
        onEscape();
        break;
      case 'Tab':
        event.preventDefault();
        move(current, event.shiftKey ? 'prev' : 'next');
        break;
      case ' ':
        // Enter follows a link row natively; Space does not, so it clicks the anchor like a button.
        if (current instanceof HTMLAnchorElement) {
          event.preventDefault();
          current.click();
        }
        break;
    }
  };

  const select = (action?: () => void) => {
    action?.();
    onSelectDone();
  };

  return (
    <>
      <div
        ref={ref}
        className="lh-menu"
        role="menu"
        aria-label={ariaLabel}
        data-menu-panel=""
        data-depth={depth}
        tabIndex={-1}
        style={{ left: pos?.left ?? anchor.x, top: pos?.top ?? anchor.y, visibility: pos ? 'visible' : 'hidden' }}
        onKeyDown={onKeyDown}
        onContextMenu={(event) => event.preventDefault()}
      >
        {nodes.map((node, index) => {
          switch (node.type) {
            case 'header':
              return (
                <div key={`h${index}`} className="lh-menu-head">
                  {node.icon}
                  <span>{node.label}</span>
                </div>
              );
            case 'label':
              return (
                <div key={`l${index}`} className="lh-mk" role="presentation">
                  {node.label}
                </div>
              );
            case 'sep':
              return <div key={`s${index}`} className="lh-msep" role="separator" />;
            case 'quick':
              return (
                <div key={`q${index}`} className="lh-quick" role="presentation">
                  {node.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="lh-qb"
                      data-mi=""
                      data-grid=""
                      data-mi-id={item.id}
                      role={item.pressed === undefined ? 'menuitem' : 'menuitemcheckbox'}
                      aria-checked={item.pressed === undefined ? undefined : item.pressed}
                      data-pressed={item.pressed ? 'true' : undefined}
                      aria-disabled={item.disabled || undefined}
                      tabIndex={-1}
                      onClick={() => !item.disabled && select(item.onSelect)}
                      onMouseEnter={() => setOpen(null)}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              );
            case 'hues':
              return (
                <div key={`u${index}`} className="lh-hues" role="group" aria-label={node.label}>
                  {HUES.map((hue) => (
                    <button
                      key={hue.name}
                      type="button"
                      className="lh-hue"
                      data-mi=""
                      data-grid=""
                      data-hue={hue.name}
                      data-mi-id={`hue-${hue.name}`}
                      role="menuitemradio"
                      aria-checked={node.value === hue.name}
                      aria-label={hue.label}
                      title={hue.label}
                      tabIndex={-1}
                      style={{ background: hueVar(hue.name, 'fill'), ['--hue-stroke' as string]: hueVar(hue.name, 'stroke') }}
                      onClick={() => select(() => node.onPick(hue.name))}
                      onMouseEnter={() => setOpen(null)}
                    />
                  ))}
                </div>
              );
            case 'item': {
              const hasSub = !!node.submenu;
              const expanded = hasSub && open?.id === node.id;
              const content = (
                <>
                  {node.icon}
                  {node.hint ? (
                    <span className="lh-mi-text">
                      <span className="lh-mi-label">{node.label}</span>
                      <span className="lh-mi-sub" aria-hidden="true">{node.hint}</span>
                    </span>
                  ) : (
                    <span className="lh-mi-label">{node.label}</span>
                  )}
                  {hasSub ? (
                    <span className="k lh-mi-chev" aria-hidden="true">
                      ›
                    </span>
                  ) : node.shortcut ? (
                    <span className="k">{node.shortcut}</span>
                  ) : null}
                  {node.checked ? (
                    <svg className="lh-mi-tick" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : null}
                </>
              );
              const className = `lh-mi${node.danger ? ' del' : ''}${node.muted ? ' lh-mi-muted' : ''}`;
              if (node.href !== undefined && !hasSub) {
                return (
                  <a
                    key={node.id}
                    href={node.disabled ? undefined : node.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={className}
                    data-mi=""
                    data-mi-id={node.id}
                    role="menuitem"
                    aria-disabled={node.disabled || undefined}
                    tabIndex={-1}
                    {...node.attrs}
                    onClick={(event) => {
                      if (node.disabled) {
                        event.preventDefault();
                        return;
                      }
                      select(node.onSelect);
                    }}
                    onMouseEnter={() => setOpen(null)}
                  >
                    {content}
                  </a>
                );
              }
              return (
                <button
                  key={node.id}
                  type="button"
                  className={className}
                  data-mi=""
                  data-mi-id={node.id}
                  role={node.checked === undefined ? 'menuitem' : 'menuitemradio'}
                  aria-checked={node.checked === undefined ? undefined : node.checked}
                  data-checked={node.checked ? 'true' : undefined}
                  aria-haspopup={hasSub ? 'menu' : undefined}
                  aria-expanded={hasSub ? expanded : undefined}
                  aria-disabled={node.disabled || undefined}
                  tabIndex={-1}
                  {...node.attrs}
                  onClick={(event) => {
                    if (node.disabled) return;
                    if (hasSub) setOpen({ id: node.id, focus: true, el: event.currentTarget });
                    else select(node.onSelect);
                  }}
                  onMouseEnter={(event) => setOpen(hasSub ? { id: node.id, focus: false, el: event.currentTarget } : null)}
                >
                  {content}
                </button>
              );
            }
          }
        })}
      </div>
      {nodes.map((node) => {
        if (node.type !== 'item' || !node.submenu || open?.id !== node.id) return null;
        const el = open.el;
        const box = el.getBoundingClientRect();
        return (
          <MenuPanel
            key={`sub-${node.id}`}
            nodes={node.submenu}
            ariaLabel={node.submenuLabel ?? node.label}
            anchor={{ x: box.right, y: box.top, box }}
            depth={depth + 1}
            autoFocus={open.focus}
            onSelectDone={onSelectDone}
            onEscape={() => {
              setOpen(null);
              el?.focus({ preventScroll: true });
            }}
          />
        );
      })}
    </>
  );
}

export function Menu({ nodes, ariaLabel, x, y, onClose, restoreFocus, toggleAnchor }: MenuProps) {
  const opener = useRef<HTMLElement | null>(restoreFocus ?? (document.activeElement as HTMLElement | null));
  const closed = useRef(false);

  const close = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    onClose();
    const target = opener.current;
    if (target && target.isConnected) target.focus({ preventScroll: true });
  }, [onClose]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if ((event.target as HTMLElement | null)?.closest?.('[data-menu-panel]')) return;
      if (toggleAnchor?.contains(event.target as Node)) return;
      // Outside: close without stealing focus from what was clicked.
      closed.current = true;
      onClose();
    };
    const onDismiss = () => close();
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('blur', onDismiss);
    window.addEventListener('scroll', onDismiss, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('blur', onDismiss);
      window.removeEventListener('scroll', onDismiss, true);
    };
  }, [close, onClose, toggleAnchor]);

  return createPortal(
    <MenuPanel nodes={nodes} ariaLabel={ariaLabel} anchor={{ x, y }} depth={0} autoFocus onSelectDone={close} onEscape={close} />,
    document.body,
  );
}
