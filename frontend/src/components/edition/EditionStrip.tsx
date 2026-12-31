/**
 * @file EditionStrip.tsx
 * @description Where you are in the edition. Desktop: a FootLine, "<b>Top stories</b> · page 3 of 12" on the left, "29 left · about 3 h" on the right and the section map in the middle. The map has one button per place (the cover, each section with pages, the end), each as wide as its pages, with a 4 px bar and a 10.5 px label under it: the current one in ink, past ones grey, the rest light. Under 900 px of stage only the current label shows (the others keep a title for hover). A button jumps (`edition-chip`, `data-section`, `aria-current`).
 * The phone has EditionFoot instead.
 * While the edition is bound (`loading`) the map is one quiet grey line.
 * E-ink: black, #888 and #BBB, every label shown (edition.css).
 * Used by: EditionView.
 */
import { useMemo, type CSSProperties } from 'react';
import { FootLine } from '@/components/ui/FootLine';
import { useEditionStore } from '@/stores/edition';
import { useEditionWhere, type EditionWhere } from './SectionMenu';
import { readingTotal } from './templates/parts';

/** "about 3 h" / "about 40 min" for the minutes left: the Cover's wording. */
const aboutLabel = readingTotal;

function MapLine({ where }: { where: EditionWhere }) {
  const jump = useJump();
  return (
    <nav className="ed-map" data-testid="edition-map" aria-label="Edition sections">
      {where.places.map((p, i) => {
        const state = i === where.currentIndex ? 'current' : i < where.currentIndex ? 'past' : 'ahead';
        const style = { flex: `${p.pages} 1 0` } as CSSProperties;
        return (
          <button
            key={p.id}
            type="button"
            className="ed-mp"
            data-testid="edition-chip"
            data-section={p.id}
            data-state={state}
            aria-current={state === 'current' ? 'true' : undefined}
            title={p.title}
            style={style}
            onClick={() => jump(p.id)}
          >
            <span className="bt" />
            <span className="lb">{p.title}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** The jump a map button makes. */
function useJump() {
  const home = useEditionStore((s) => s.home);
  const end = useEditionStore((s) => s.end);
  const jumpSection = useEditionStore((s) => s.jumpSection);
  return (id: string) => (id === 'cover' ? home() : id === 'end' ? end() : jumpSection(id));
}

export function EditionStrip({ loading = false }: { loading?: boolean }) {
  const where = useEditionWhere();
  const binding = useEditionStore((s) => s.binding);
  const readIds = useEditionStore((s) => s.readIds);
  const sections = useEditionStore((s) => s.sections);
  const pageCount = useEditionStore((s) => s.pages.length);
  const page = useEditionStore((s) => s.page);

  const left = useMemo(() => sections.reduce((sum, s) => sum + (s.left ?? 0), 0), [sections]);
  const minutes = useMemo(() => {
    if (!binding) return 0;
    let sum = 0;
    for (const card of Object.values(binding.cards)) if (!readIds.has(card.id)) sum += card.minutes;
    return sum;
  }, [binding, readIds]);

  if (loading) return <FootLine data-testid="edition-strip" middle={<span className="ed-map-skel" aria-hidden="true" />} />;
  if (!where.here) return null;

  return (
    <FootLine
      data-testid="edition-strip"
      className="ed-foot"
      left={
        <>
          <b>{where.label}</b>
          <span>· page {page + 1} of {pageCount}</span>
        </>
      }
      middle={<MapLine where={where} />}
      right={left > 0 ? `${left.toLocaleString('en-GB')} left · ${aboutLabel(minutes)}` : 'All read'}
    />
  );
}
