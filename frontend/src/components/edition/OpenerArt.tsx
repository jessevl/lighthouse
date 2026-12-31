/**
 * @file OpenerArt.tsx
 * @description The section's object, large, in the head of an Opener whose stories have no photos: a clay object of the folder's topic on the folder's hue, to the right of the name. Which object is picked once the Pictures chunk is in (the topic words live there), and not one the section's own pages show that day. Decoration: hidden from assistive technology. The head keeps its room while the object is on its way, so nothing moves when it arrives.
 *
 * Used by: templates/Opener.
 */
/* eslint-disable react-refresh/only-export-components -- the size rules sit beside the art they size, and the opener template and its tests import them from here (hot reload falls back to a full reload) */
import { useEffect, useState } from 'react';
import { StoryPicture } from '@/components/pictures/LazyPictures';
import { hueVar } from '@frameer/lib/hues';
import type { EditionPage, EditionSection, StoryCard } from '@/lib/edition/types';
import type { StoryObject } from '@/lib/pictures/topics';
import { useFolderHue } from '@/stores/hues';

/** The head is wide and tall enough for an object beside the name from this size on. */
export const OPENER_ART_MIN = { w: 420, h: 140 };
/** The object's proportions, 340 x 260 as drawn. */
const ASPECT = 340 / 260;
/** The share of the head's width the object may take, and the gap between it and the text. */
const MAX_SHARE = 0.38;
export const OPENER_ART_GAP = 16;

/** The width of the object's box in a head of this size. */
export const openerArtWidth = (headW: number, headH: number): number => Math.min(Math.round(headW * MAX_SHARE), Math.round(headH * ASPECT));

/** Whether an Opener shows its object: a folder's section, no photo among the stories placed on its page, and a head big enough. */
export function wantsOpenerArt(kind: string | undefined, placed: readonly (StoryCard | undefined)[], head: { w: number; h: number } | null): boolean {
  if (kind !== 'folder' || !head || head.w < OPENER_ART_MIN.w || head.h < OPENER_ART_MIN.h) return false;
  return !placed.some((card) => card?.picture);
}

interface OpenerArtProps {
  section: { id: string; title: string; folderId: string | null };
  /** The Opener's own page: the objects its tiles show are not repeated in the head. */
  page: EditionPage;
  cards: Record<string, StoryCard>;
  /** The edition's sections, for what the section's own pages show; the page's own stories when the edition is not in the store. */
  sections: readonly EditionSection[];
  width: number;
  /** No fill of its own: it sits on a band that already has the section's fill (templates/Band). */
  bare?: boolean;
}

export function OpenerArt({ section, page, cards, sections, width, bare = false }: OpenerArtProps) {
  const hue = useFolderHue(section.folderId ?? '');
  const [object, setObject] = useState<StoryObject | null>(null);
  useEffect(() => {
    let current = true;
    void Promise.all([import('@/lib/pictures/topics'), import('./pageObjectsModel')]).then(([topics, model]) => {
      if (current) setObject(topics.sectionOpenerObject(sections, cards, section.id, [...model.objectsOfPage(page, cards).values()]));
    });
    return () => {
      current = false;
    };
  }, [sections, cards, section.id, page]);
  return (
    <span aria-hidden="true" className="ed-opener-art" data-testid="opener-art" style={{ width, background: bare ? undefined : hueVar(hue, 'fill') }}>
      {object && <StoryPicture story={{ id: section.folderId ?? '', title: section.title, feedId: section.folderId ?? '' }} hue={hue} object={object} />}
    </span>
  );
}
