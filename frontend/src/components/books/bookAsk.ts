/**
 * @file bookAsk.ts
 * @description The question the Books section asks in place of window.prompt and window.confirm: askName(), askConfirm() and askChoice() return a
 * promise; BookAsk.tsx's host registers itself here and draws it. Without a host (a test, another section) they resolve to null / false.
 * Used by: BookAsk, BookGrid, SelectionBar, BooksBar, BooksView, BookSidePanel.
 */
export type Ask =
  | { kind: 'name'; title: string; label: string; save: string; resolve: (value: string | null) => void }
  | { kind: 'confirm'; title: string; label: string; save: string; resolve: (value: boolean) => void }
  | { kind: 'choice'; title: string; label: string; first: string; second: string; stage?: boolean; resolve: (value: 'first' | 'second' | null) => void };

let show: ((ask: Ask | null) => void) | null = null;
export function registerAskHost(fn: ((ask: Ask | null) => void) | null): void {
  show = fn;
}
/** Where the last pointer went down: the popover opens beside the menu item that asked. */
let lastPoint = { x: 0, y: 0 };
export function lastPointer(): { x: number; y: number } {
  return lastPoint;
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (event) => { lastPoint = { x: event.clientX, y: event.clientY }; }, true);
}

/** Ask for a short name ("Name of the new collection"). Resolves to the trimmed name, or null when cancelled or empty. */
export function askName(title: string, save = 'Create'): Promise<string | null> {
  return new Promise((resolve) => {
    if (!show) return resolve(null);
    show({ kind: 'name', title, label: title, save, resolve });
  });
}

/** Ask a yes/no question ("Delete this book?"). Resolves to true only on the confirming button or Enter. */
export function askConfirm(title: string, save: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) return resolve(false);
    show({ kind: 'confirm', title, label: title, save, resolve });
  });
}


/** Ask which of two things to do ("Already in your library": Open it or Add a copy). `stage` centres the card in the Books stage (a drop has no menu item to sit beside). Resolves to the one chosen, or null when dismissed. */
export function askChoice(title: string, first: string, second: string, stage = false): Promise<'first' | 'second' | null> {
  return new Promise((resolve) => {
    if (!show) return resolve(null);
    show({ kind: 'choice', title, label: title, first, second, stage, resolve });
  });
}
