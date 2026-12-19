/**
 * @file event-target.ts
 * @description Safe lookups on a key or pointer event's target. The target of a key forwarded from the EPUB iframe can be the window, a document, a Text node, or an element of the iframe's own document, none of which a handler can assume has `closest`. `closestOf` answers null for those instead of throwing, and looks up from the parent for a text node.
 * Used by: the global keyboard handlers (MenusHost, NowPlaying, SearchModal, useTvKeys, DesktopShell, useKeyboardShortcuts).
 */

/** The nearest element at or above the target that matches the selector, or null. */
export function closestOf(target: EventTarget | null | undefined, selector: string): Element | null {
  if (!target) return null;
  const node = target as Partial<Node>;
  const start = node.nodeType === 3 ? (node.parentElement ?? null) : (target as Partial<Element>);
  if (!start || typeof start.closest !== 'function') return null;
  return start.closest(selector);
}

/** Whether the target is a place to type (so a shortcut stands down). False for a window, a document or a text node. */
export function isTypingTarget(target: EventTarget | null | undefined): boolean {
  if (!target) return false;
  const el = target as Partial<HTMLElement>;
  if (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return closestOf(target, 'input, textarea, select, [contenteditable="true"], [role="textbox"]') !== null;
}
