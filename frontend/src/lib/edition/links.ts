/**
 * @file links.ts
 * @description What a story's link says about it on a page. The server reads an aggregator's points and comments into the card (backend/internal/edition); `aggregatorLine` and `listMeta` give such a story the site it links to with its points and comments in place of the feed's name ("news.example · 77 points · 40 comments"); any other story keeps its feed and minutes. Pure.
 * Used by: components/edition/templates (Briefing, parts).
 */
import type { StoryCard } from './types';

/** The site a link points at, without `www.`; null when the link does not parse. */
export function siteOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

export interface ListMeta {
  /** The meta line, e.g. "news.example · 77 points · 40 comments" or "TechCrunch · 2 min". */
  line: string;
  /** The excerpt worth showing, '' for an aggregator's boilerplate. */
  excerpt: string;
}

/** What is left of a Lobsters item's text: the word "Comments" (its link). */
const LEFTOVER = /^comments$/i;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** An aggregator's story: the site it links to with its points and comments; null for any other story. */
export function aggregatorLine(card: StoryCard): string | null {
  const counted = card.points !== undefined || card.comments !== undefined;
  if (!counted && !LEFTOVER.test(card.excerpt.trim())) return null;
  const parts = [siteOf(card.url) ?? card.feedTitle];
  if (card.points !== undefined) parts.push(plural(card.points, 'point'));
  if (card.comments !== undefined) parts.push(plural(card.comments, 'comment'));
  return parts.join(' · ');
}

/** The excerpt worth showing: none for a Lobsters leftover. */
export const excerptOf = (card: StoryCard): string => (LEFTOVER.test(card.excerpt.trim()) ? '' : card.excerpt.trim());

/** The meta line and excerpt of a Briefing row. */
export function listMeta(card: StoryCard): ListMeta {
  return { line: aggregatorLine(card) ?? [card.feedTitle, `${Math.max(1, card.minutes)} min`].filter(Boolean).join(' · '), excerpt: excerptOf(card) };
}
