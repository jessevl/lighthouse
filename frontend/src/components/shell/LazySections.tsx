/**
 * @file LazySections.tsx
 * @description Books, Listen and Watch are separate chunks: the app opens on Today, and these three bring the EPUB engine, the players and
 * their views (about a third of the code) that a cold start does not need. They are fetched when the browser is idle after the first paint
 * (`usePreloadSections`), so by the time the rail is pressed the chunk is already here and the section is drawn in the same frame.
 * Used by: routes/_app.tsx.
 */
import { lazy, Suspense } from 'react';
import { load } from './sectionChunks';

const Books = lazy(() => load.books().then((m) => ({ default: m.BooksView })));
const Listen = lazy(() => load.listen().then((m) => ({ default: m.ListenView })));
const Watch = lazy(() => load.watch().then((m) => ({ default: m.WatchView })));

export function LazyBooksView() {
  return (
    <Suspense fallback={null}>
      <Books />
    </Suspense>
  );
}

export function LazyListenView(props: { onAdd?: () => void }) {
  return (
    <Suspense fallback={null}>
      <Listen {...props} />
    </Suspense>
  );
}

export function LazyWatchView(props: { onAdd?: () => void }) {
  return (
    <Suspense fallback={null}>
      <Watch {...props} />
    </Suspense>
  );
}
