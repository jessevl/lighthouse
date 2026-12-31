/**
 * @file EditionGallery.tsx
 * @description Dev-only gallery of Today's pages (route /dev/icons?edition): every template at the four reference grids (7x6, 6x4, 4x6, 2x5) with fixture stories, in Light, Dark and E-ink (`&mode=dark` or `&mode=eink` opens in one), with or without pictures, and with some stories marked read (the "Read" chip). Each frame has the page box's inset (20 px, 12 on the phone) around the grid, as the Today stage does. `?edition=fit` draws every template, and a whole bound edition, at the size of the window instead, which is what the Playwright spec measures. At a phone's size that is the whole edition alone: the phone has no templates (PhonePage).
 * Pictures are data URIs made here, so the gallery needs no network.
 * Used by: routes/dev.icons.tsx.
 */
import { hashId } from '@/lib/id-hash';
import { useEffect, useMemo, useState } from 'react';
import { bindPages, sectionSummaries } from '@/lib/edition/binder';
import { gridFor, gridOf } from '@/lib/edition/grid';
import { makeBinding } from '@/lib/edition/test-fixtures';
import { TEMPLATES, type PickCtx } from '@/lib/edition/templates';
import type { EditionBinding, EditionPage, Grid, SectionSummary, StoryCard, TemplateId } from '@/lib/edition/types';
import { PageView } from '../PageView';

type Mode = 'light' | 'dark' | 'eink';
const MODES: { id: Mode; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'eink', label: 'E-ink' },
];
const IDS: TemplateId[] = ['cover', 'opener', 'lead3', 'mosaic', 'spotlight', 'duo', 'quote', 'briefing'];
const NAMES: Record<TemplateId, string> = { cover: 'Cover', opener: 'Opener', lead3: 'Lead and three', mosaic: 'Mosaic', spotlight: 'Spotlight', duo: 'Duo', quote: 'Quote', briefing: 'Briefing' };
/** The four reference grids. */
const GRIDS: [number, number][] = [[7, 6], [6, 4], [4, 6], [2, 5]];
const NO_READ: ReadonlySet<string> = new Set();
/** The page box's inset around the grid. */
const inset = (grid: Grid) => (grid.phone ? 12 : 20);

function applyMode(mode: Mode) {
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'dark');
  root.classList.toggle('theme-eink', mode === 'eink');
}

/** A picture drawn from the story's id: a gradient sky, a hill and a sun, so object-fit and the scrim have something to work on. */
function pictureOf(id: string): string {
  const n = hashId(id);
  const hue = (n * 47) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue} 60% 82%)"/><stop offset=".6" stop-color="hsl(${(hue + 30) % 360} 45% 52%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360} 40% 22%)"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/><circle cx="${90 + (n % 5) * 55}" cy="${80 + (n % 3) * 20}" r="34" fill="hsl(${hue} 90% 92%)" fill-opacity=".7"/><path d="M0 230 Q90 ${170 + (n % 4) * 12} 190 215 T400 200 V300 H0Z" fill="hsl(${(hue + 80) % 360} 35% 16%)" fill-opacity=".8"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

interface Data {
  binding: EditionBinding;
  all: StoryCard[];
}

function dataFor(withPictures: boolean): Data {
  const base = makeBinding({ count: 70, pictures: 0.6, seed: 11, quoteAt: 3 });
  const cards: Record<string, StoryCard> = {};
  for (const [key, card] of Object.entries(base.cards)) {
    const picture = withPictures && card.picture ? pictureOf(card.id) : null;
    cards[Number(key)] = { ...card, picture, strongPicture: withPictures && card.strongPicture };
  }
  const all = Object.values(cards).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return { binding: { ...base, cards }, all };
}

function windowFor(id: TemplateId, all: StoryCard[]): StoryCard[] {
  const first = (pred: (c: StoryCard) => boolean) => [...all.filter(pred), ...all.filter((c) => !pred(c))].slice(0, 12);
  switch (id) {
    case 'lead3':
      return first((c) => !!c.picture);
    case 'mosaic':
      return all.filter((c) => !!c.picture).slice(0, 12);
    case 'spotlight':
      return first((c) => c.minutes >= 12);
    case 'quote':
      return first((c) => !!c.quote);
    case 'briefing':
      return first((c) => c.minutes < 3 || !c.picture);
    default:
      return all.slice(0, 12);
  }
}

/** A page of one template on a grid, made the way the binder makes it; null when the template is not offered there. */
function manualPage(id: TemplateId, grid: Grid, data: Data, sections: SectionSummary[]): EditionPage | null {
  const spec = TEMPLATES[id];
  const section = sections.find((s) => s.kind === 'folder') ?? sections[0];
  const window = windowFor(id, data.all);
  const ctx: PickCtx = { grid, band: false, start: null, quoteStoryId: null, quoteUsed: false, tail: true, pictures: window.filter((c) => c.picture).length };
  const picks = spec.pick(window, ctx);
  if (!picks) return null;
  const slots = spec.place(grid, picks, { band: false, sectionId: section?.id, sectionTitle: section?.title, force: true });
  if (!slots) return null;
  return { index: 0, kind: 'page', template: id, sectionId: section?.id ?? null, sectionPage: 1, sectionPages: 1, band: false, slots, next: null };
}

function pagesFor(id: TemplateId, grid: Grid, data: Data): { page: EditionPage | null; sections: SectionSummary[] } {
  const pages = bindPages(data.binding, grid, { read: NO_READ });
  const sections = sectionSummaries(data.binding, pages, NO_READ);
  return { page: id === 'cover' ? pages[0] : manualPage(id, grid, data, sections), sections };
}

function Frame({ label, grid, data, page, sections, numbers, read }: { label: string; grid: Grid; data: Data; page: EditionPage | null; sections: SectionSummary[]; numbers: boolean; read: ReadonlySet<string> }) {
  return (
    <figure style={{ margin: 0, flex: 'none' }}>
      <figcaption style={{ font: '500 11px/1 var(--font-sans, system-ui)', fontVariantNumeric: 'tabular-nums', color: 'var(--ink-2)', margin: '0 0 8px' }}>
        {label} &middot; {grid.key} &middot; {Math.round(grid.width)}&times;{Math.round(grid.height)}
      </figcaption>
      <div
        data-frame
        style={{ width: grid.width, height: grid.height, borderRadius: 16, border: '1px solid var(--line-2)', boxShadow: 'var(--shadow-card)', overflow: 'hidden', background: 'var(--paper)', boxSizing: 'content-box', padding: inset(grid) }}
      >
        {page ? (
          <PageView page={page} cards={data.binding.cards} grid={grid} sections={sections} readIds={read} showNumbers={numbers} onOpen={() => {}} onJumpSection={() => {}} />
        ) : (
          <div style={{ height: '100%', display: 'grid', placeItems: 'center', padding: 16, textAlign: 'center', color: 'var(--ink-2)', fontSize: 13 }}>Not offered here with these stories</div>
        )}
      </div>
    </figure>
  );
}

function useWindowSize() {
  const [size, set] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const on = () => set({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return size;
}

export default function EditionGallery() {
  const fit = new URLSearchParams(window.location.search).get('edition') === 'fit';
  const [mode, setMode] = useState<Mode>(() => {
    const m = new URLSearchParams(window.location.search).get('mode');
    return m === 'dark' || m === 'eink' ? m : 'light';
  });
  const [pictures, setPictures] = useState(true);
  const [numbers, setNumbers] = useState(true);
  const [someRead, setSomeRead] = useState(false);
  const size = useWindowSize();
  useEffect(() => {
    applyMode(mode);
  }, [mode]);
  useEffect(() => () => applyMode('light'), []);
  const data = useMemo(() => dataFor(pictures), [pictures]);
  const read = useMemo<ReadonlySet<string>>(() => (someRead ? new Set(data.all.filter((_, i) => i % 3 === 1).map((c) => c.id)) : NO_READ), [someRead, data]);

  const fitGrid = useMemo(() => {
    const phone = size.w < 600;
    const pad = 2 * (phone ? 12 : 20);
    return gridFor(Math.max(300, size.w - 32 - pad), Math.max(360, size.h - 96 - pad), { phone });
  }, [size.w, size.h]);
  const wholeEdition = useMemo(() => (fit ? bindPages(data.binding, fitGrid, { read: NO_READ }) : []), [fit, data, fitGrid]);
  const wholeSections = useMemo(() => sectionSummaries(data.binding, wholeEdition, NO_READ), [data, wholeEdition]);

  return (
    <main style={{ padding: 16, background: 'var(--canvas)', color: 'var(--ink)', minHeight: '100vh', boxSizing: 'border-box' }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14, marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em' }}>Today&rsquo;s pages</h1>
        <div role="group" aria-label="Theme" style={{ display: 'flex', gap: 6 }}>
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)} style={{ padding: '4px 12px', borderRadius: 999, border: '1px solid var(--line-2)', background: mode === m.id ? 'var(--ink)' : 'var(--paper)', color: mode === m.id ? 'var(--paper)' : 'var(--ink)', cursor: 'pointer' }}>
              {m.label}
            </button>
          ))}
        </div>
        <label style={{ fontSize: 13 }}>
          <input type="checkbox" checked={pictures} onChange={(e) => setPictures(e.target.checked)} /> Pictures
        </label>
        <label style={{ fontSize: 13 }}>
          <input type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} /> Number badges
        </label>
        <label style={{ fontSize: 13 }}>
          <input type="checkbox" checked={someRead} onChange={(e) => setSomeRead(e.target.checked)} /> Some read
        </label>
        <a href={fit ? '?edition' : '?edition=fit'} style={{ fontSize: 13, color: 'var(--ink-2)' }}>
          {fit ? 'Reference grids' : 'Fit to this window'}
        </a>
      </header>

      {(fit && fitGrid.phone ? [] : IDS).map((id) => (
        <section key={id} data-template-section={id} style={{ marginBottom: 36 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 650 }}>{NAMES[id]}</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
            {(fit ? [fitGrid] : GRIDS.map(([c, r]) => gridOf(c, r))).map((grid) => {
              const { page, sections } = pagesFor(id, grid, data);
              return <Frame key={grid.key + grid.width} label={NAMES[id]} grid={grid} data={data} page={page} sections={sections} numbers={numbers} read={read} />;
            })}
          </div>
        </section>
      ))}

      {fit && (
        <section data-template-section="edition" style={{ marginBottom: 36 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: 14, fontWeight: 650 }}>The whole edition at this size ({wholeEdition.length} pages)</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
            {wholeEdition
              .filter((p) => p.kind !== 'end')
              .map((p) => (
                <Frame key={p.index} label={`Page ${p.index + 1}`} grid={fitGrid} data={data} page={p} sections={wholeSections} numbers={numbers} read={read} />
              ))}
          </div>
        </section>
      )}
    </main>
  );
}
