/**
 * @file SectionMenu.tsx
 * @description The section pill and its menu: a dot, the section's name, "n/N" inside a section and a chevron. It opens the app's context menu under the pill (Cover, every section with its count and best headline, The end); on the phone it opens a PhoneSheet (which registers the back gesture).
 * Also home of `useEditionWhere` (where the reader is in the edition, shared by the bar and the foot map) and of the one place a section gets its color: a folder uses its hue, Top stories the coral, the rest the neutral ink.
 * Used by: EditionBar, EditionStrip, EditionView (the cover's "+N more" tile asks for it through the bar).
 */
/* eslint-disable react-refresh/only-export-components -- tone and place helpers are shared with the cover and other bars and live with the menu (hot reload falls back to a full reload) */
import { useCallback, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { LineIcon } from '@/icons/LineIcon';
import { hueVar, type HueName } from '@frameer/lib/hues';
import { Menu, type MenuNode } from '@/components/ui/Menu';
import { PhoneSheet, SheetRow } from '@/components/shell/mobile/PhoneSheet';
import { defaultHue, useHuesStore } from '@/stores/hues';
import { useEditionStore } from '@/stores/edition';
import type { EditionPage, SectionSummary } from '@/lib/edition/types';

export interface SectionTone {
  /** The dot of the pill and a menu row. */
  dot: string;
  /** The tinted fill and text (kept for callers that tint). */
  fill: string;
  ink: string;
}

const NEUTRAL: SectionTone = { dot: 'var(--ink-2)', fill: 'var(--paper-3)', ink: 'var(--ink)' };

/** The color of a section. A folder uses `useFolderHue`'s hue, Top stories the coral for its dot only, Long reads and Briefing the neutral ink. */
export function toneOf(section: Pick<SectionSummary, 'kind' | 'folderId'>, folderHues: Record<string, HueName>): SectionTone {
  if (section.kind === 'folder' && section.folderId != null) {
    const hue = folderHues[section.folderId] ?? defaultHue(section.folderId);
    return { dot: hueVar(hue, 'stroke'), fill: hueVar(hue, 'fill'), ink: hueVar(hue, 'ink') };
  }
  if (section.kind === 'top') return { dot: 'var(--coral)', fill: 'var(--coral-soft)', ink: 'var(--coral-ink)' };
  return NEUTRAL;
}

/** `toneOf` bound to the stored hues, so a hue change repaints the bar. */
export function useSectionTones(): (section: Pick<SectionSummary, 'kind' | 'folderId'>) => SectionTone {
  const folderHues = useHuesStore((s) => s.folderHues);
  return useCallback((section) => toneOf(section, folderHues), [folderHues]);
}

export interface Place {
  /** `cover`, a section id or `end`. */
  id: string;
  title: string;
  /** Stories in the section; null for the cover and the end. */
  count: number | null;
  /** The section's best headline, shown under its name in the menu. */
  hint: string | null;
  /** Pages the place spans (the foot map's width). */
  pages: number;
  tone: SectionTone;
}

export interface EditionWhere {
  places: Place[];
  /** `cover`, a section id or `end`. */
  currentId: string;
  currentIndex: number;
  kind: EditionPage['kind'];
  here: EditionPage | undefined;
  /** The section the page belongs to (undefined on the cover and the end page). */
  currentSection: SectionSummary | undefined;
  /** "2/4" inside a section, else null. */
  progress: string | null;
  /** The label the pill shows for the place. */
  label: string;
  tone: SectionTone;
}

/** Where the reader is in the edition, and the places the map and the menu list: the cover, each section with pages, the end. */
export function useEditionWhere(): EditionWhere {
  const { pages, page, sections } = useEditionStore(useShallow((s) => ({ pages: s.pages, page: s.page, sections: s.sections })));
  const toneFor = useSectionTones();
  return useMemo(() => {
    const here = pages[page];
    const kind = here?.kind ?? 'cover';
    const neutral = toneFor({ kind: 'briefing', folderId: null });
    const live = sections.filter((s) => s.pages > 0);
    const places: Place[] = [
      { id: 'cover', title: 'Cover', count: null, hint: null, pages: 1, tone: neutral },
      ...live.map((s) => ({ id: s.id, title: s.title, count: s.count, hint: s.bestTitle || null, pages: s.pages, tone: toneFor(s) })),
      { id: 'end', title: 'The end', count: null, hint: null, pages: 1, tone: neutral },
    ];
    const currentId = kind === 'cover' ? 'cover' : kind === 'end' ? 'end' : (here?.sectionId ?? 'cover');
    const currentSection = live.find((s) => s.id === currentId);
    const progress = kind === 'page' && here ? `${here.sectionPage}/${here.sectionPages}` : null;
    const place = places.find((p) => p.id === currentId) ?? places[0];
    return { places, currentId, currentIndex: Math.max(0, places.indexOf(place)), kind, here, currentSection, progress, label: place.title, tone: place.tone };
  }, [pages, page, sections, toneFor]);
}

interface SectionMenuProps {
  places: Place[];
  /** The place the reader is in (`cover`, a section id, or `end`). */
  current: string;
  /** The pill's label. */
  label: string;
  /** "2/4" inside a section. */
  progress: string | null;
  tone: SectionTone;
  phone: boolean;
  onPick: (id: string) => void;
  /** Opened from elsewhere (the cover's "+N more" tile). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function SectionMenu({ places, current, label, progress, tone, phone, onPick, open: controlled, onOpenChange }: SectionMenuProps) {
  const [inner, setInner] = useState(false);
  const open = controlled ?? inner;
  const setOpen = (value: boolean) => {
    setInner(value);
    onOpenChange?.(value);
  };
  // The button lives in state, not a ref, so the menu can be placed from it while rendering.
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const rect = open ? anchor?.getBoundingClientRect() : undefined;
  const inSection = current !== 'cover' && current !== 'end';

  const nodes: MenuNode[] = places.map((p) => ({
    type: 'item',
    id: p.id,
    label: p.title,
    hint: p.hint ?? undefined,
    checked: p.id === current,
    icon: p.id === 'cover' || p.id === 'end' ? undefined : <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 3, background: p.tone.dot, flex: 'none' }} />,
    shortcut: p.count == null ? undefined : String(p.count),
    onSelect: () => onPick(p.id),
  }));

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="ed-pl"
        data-testid="edition-section-menu"
        aria-haspopup={phone ? 'dialog' : 'menu'}
        aria-expanded={open}
        aria-label={`Sections: ${label}${progress ? ` ${progress}` : ''}`}
        onClick={() => setOpen(!open)}
      >
        {inSection ? <span className="d" aria-hidden="true" style={{ background: tone.dot }} /> : null}
        <span className="t">{label}</span>
        {progress ? <span className="m">{progress}</span> : null}
        <LineIcon name="chevdown" size={14} />
      </button>
      {phone ? (
        <PhoneSheet open={open} onClose={() => setOpen(false)} label="Sections">
          <div className="lh-sheet-list" data-testid="edition-section-sheet">
            {places.map((p) => (
              <SheetRow
                key={p.id}
                icon={p.id === 'cover' || p.id === 'end' ? <LineIcon name="edition" size={18} /> : <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 3, background: p.tone.dot }} />}
                label={p.title}
                value={p.count == null ? undefined : p.count}
                on={p.id === current}
                onClick={() => {
                  onPick(p.id);
                  setOpen(false);
                }}
              />
            ))}
          </div>
        </PhoneSheet>
      ) : open && rect ? (
        <Menu nodes={nodes} ariaLabel="Sections" x={rect.left} y={rect.bottom + 6} onClose={() => setOpen(false)} restoreFocus={anchor} toggleAnchor={anchor} />
      ) : null}
    </>
  );
}
