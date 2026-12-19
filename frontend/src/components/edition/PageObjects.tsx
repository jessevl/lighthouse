/**
 * @file PageObjects.tsx
 * @description Hands a page's story panels the clay objects the page shared out among them, so no object repeats down the page. The sharing (the topic word lists and the pick) is loaded when a page is shown, not with the app, so it stays out of the entry chunk; until it is ready a panel draws nothing but its hue. A panel outside a page picks its own object.
 *
 * Used by: PageView, templates/parts.
 */
/* eslint-disable react-refresh/only-export-components -- usePageObject sits with the components that use it; hot reload falls back to a full reload (hot reload falls back to a full reload) */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { EditionPage, StoryCard } from '@/lib/edition/types';
import type { StoryObject } from '@/lib/pictures/topics';

/** `undefined`: no page around, a story picks its own. `null`: the page is still sharing its objects out. */
const Objects = createContext<ReadonlyMap<string, StoryObject> | null | undefined>(undefined);

export function PageObjects({ page, cards, children }: { page: EditionPage; cards: Record<string, StoryCard>; children: ReactNode }) {
  const [objects, setObjects] = useState<ReadonlyMap<string, StoryObject> | null>(null);
  useEffect(() => {
    let current = true;
    void import('./pageObjectsModel').then((m) => {
      if (current) setObjects(m.objectsOfPage(page, cards));
    });
    return () => {
      current = false;
    };
  }, [page, cards]);
  return <Objects.Provider value={objects}>{children}</Objects.Provider>;
}

/** The object the page chose for a story, or that the page has not chosen yet. A story the page did not list (or no page) picks on its own. */
export function usePageObject(storyId: string): { object?: StoryObject; pending: boolean } {
  const objects = useContext(Objects);
  if (objects === undefined) return { pending: false };
  if (objects === null) return { pending: true };
  return { object: objects.get(storyId), pending: false };
}
