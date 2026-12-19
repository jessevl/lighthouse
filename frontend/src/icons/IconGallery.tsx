/**
 * Dev-only gallery (route /dev/icons): every line icon with its label, the ten hue swatches, and a Light, Dark and
 * E-ink switch. Hover or focus an icon to play its gesture.
 */
import { useEffect, useState } from 'react';
import { LineIcon, type LineName } from './LineIcon';
import { lineLabel } from '@frameer/icons/line.ts';
import { LIGHTHOUSE_LINE_NAMES } from './lighthouseLine';
import { HUES, hueAt, hueVar } from '@frameer/lib/hues';
import { LighthouseMark, type BeamState, type MarkVariant } from '@/components/brand/LighthouseMark';
import { FeedPattern } from '@/components/ui/FeedPattern';
import { feedPattern, patternFamily } from '@/lib/covers';

type Mode = 'light' | 'dark' | 'eink';
const MODES: { id: Mode; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'eink', label: 'E-ink' },
];

function applyMode(mode: Mode) {
  const root = document.documentElement;
  root.classList.toggle('dark', mode === 'dark');
  root.classList.toggle('theme-eink', mode === 'eink');
}

function Grid({ names, title }: { names: readonly LineName[]; title: string }) {
  return (
    <section style={{ marginBottom: 32 }}>
      <h2 style={{ fontSize: 12, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--ink-2)', margin: '0 0 12px' }}>{title} ({names.length})</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))', gap: 10 }}>
        {names.map((name) => (
          <button
            key={name}
            type="button"
            className="icon-hv"
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 9, height: 96, borderRadius: 16, border: '1px solid var(--line)', background: 'var(--paper)', cursor: 'pointer', color: 'inherit' }}
          >
            <LineIcon name={name} size={30} />
            <span style={{ fontSize: 12, color: 'var(--ink-2)' }}>{lineLabel(name)}</span>
            <code style={{ fontSize: 10, color: 'var(--ink-3)' }}>{name}</code>
          </button>
        ))}
      </div>
    </section>
  );
}

const heading = { fontSize: 12, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--ink-2)', margin: '0 0 12px' } as const;

function MarkRow({ title, items, dark = false }: { title: string; items: { size: number; variant?: MarkVariant; refreshing?: boolean; state?: BeamState; label?: string }[]; dark?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 20, padding: 16, marginBottom: 10, borderRadius: 16, border: '1px solid var(--line)', background: dark ? '#1D1A1A' : 'var(--paper)', color: dark ? '#ADA69E' : 'var(--ink-2)', fontSize: 12 }}>
      <span style={{ width: 150 }}>{title}</span>
      {items.map((it, i) => (
        <button key={i} type="button" style={{ all: 'unset', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <LighthouseMark size={it.size} variant={it.variant} refreshing={it.refreshing} state={it.state} />
          <code style={{ fontSize: 10 }}>{it.label ?? it.size}</code>
        </button>
      ))}
    </div>
  );
}

/** Twelve feed ids, each in light, dark and e-ink. The two themes are drawn in place; the e-ink one is forced with its own class so all three show at once. */
function PatternGrid() {
  const ids = Array.from({ length: 12 }, (_, i) => String(i + 1));
  return (
    <section style={{ marginBottom: 32 }}>
      <h2 style={heading}>Feed patterns (light and dark follow the theme above; the second tile is always the e-ink drawing)</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
        {ids.map((id) => (
          <div key={id} style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 11, color: 'var(--ink-2)' }}>
            <div style={{ height: 80, borderRadius: 12, overflow: 'hidden' }}>
              <FeedPattern feedId={id} hue={hueAt(Number(id))} />
            </div>
            <div
              style={{ height: 80, borderRadius: 12, overflow: 'hidden', background: 'var(--paper)', outline: '1.5px solid var(--ink)', outlineOffset: -1.5, lineHeight: 0 }}
              dangerouslySetInnerHTML={{ __html: feedPattern(id, { hue: hueAt(Number(id)), width: 160, height: 100, mode: 'eink' }).replace('<svg ', '<svg width="100%" height="100%" ') }}
            />
            <code>feed {id}, {patternFamily(id)}</code>
          </div>
        ))}
      </div>
    </section>
  );
}

function MarkRows() {
  return (
    <section style={{ marginBottom: 32 }}>
      <h2 style={heading}>The mark</h2>
      <MarkRow title="Default" items={[16, 24, 38, 48, 96].map((size) => ({ size }))} />
      <MarkRow title="Inverted (dark surface)" dark items={[{ size: 48, variant: 'inverted' }, { size: 96, variant: 'inverted' }]} />
      <MarkRow title="Mono" items={[{ size: 24, variant: 'mono' }, { size: 48, variant: 'mono' }, { size: 96, variant: 'mono' }]} />
      <MarkRow title="No backdrop" items={[{ size: 64, variant: 'noBackdrop' }, { size: 96, variant: 'noBackdrop' }]} />
      <MarkRow title="Refreshing" items={[{ size: 38, refreshing: true }, { size: 96, refreshing: true }]} />
      <MarkRow
        title="The beam (38, 96)"
        items={(['idle', 'sweep', 'syncing', 'off'] as const).flatMap((state) => [{ size: 38, state, label: state }, { size: 96, state, label: state }])}
      />
    </section>
  );
}

export default function IconGallery() {
  const [mode, setMode] = useState<Mode>('light');
  useEffect(() => {
    applyMode(mode);
  }, [mode]);
  useEffect(() => () => applyMode('light'), []);

  return (
    <div style={{ minHeight: '100vh', padding: '32px 24px', background: 'var(--canvas)', color: 'var(--ink)' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24 }}>
        <h1 style={{ fontSize: 20, fontWeight: 650, margin: 0 }}>Line icons and hues</h1>
        <div role="group" aria-label="Theme" style={{ display: 'flex', gap: 4 }}>
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={mode === m.id}
              onClick={() => setMode(m.id)}
              style={{ padding: '6px 12px', borderRadius: 999, border: '1px solid var(--line-2)', background: mode === m.id ? 'var(--ink)' : 'var(--paper)', color: mode === m.id ? 'var(--paper)' : 'var(--ink)', cursor: 'pointer', fontSize: 13 }}
            >
              {m.label}
            </button>
          ))}
        </div>
      </header>

      <MarkRows />
      <PatternGrid />

      <Grid names={LIGHTHOUSE_LINE_NAMES} title="New in Lighthouse" />

      <section>
        <h2 style={{ fontSize: 12, fontWeight: 600, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--ink-2)', margin: '0 0 12px' }}>Hues</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {HUES.map((h) => (
            <div key={h.name} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--ink-2)' }}>
              <span
                style={{ width: 56, height: 56, borderRadius: 14, background: hueVar(h.name, 'fill'), boxShadow: `inset 0 0 0 2px ${hueVar(h.name, 'stroke')}`, color: hueVar(h.name, 'ink'), display: 'grid', placeItems: 'center', fontWeight: 600 }}
              >
                Aa
              </span>
              {h.label}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
