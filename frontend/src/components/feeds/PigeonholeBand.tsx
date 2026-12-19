/**
 * @file PigeonholeBand.tsx
 * @description The pigeonholes above Manage feeds' table: a cabinet with a cubby for each folder and an envelope for each site, with a plain legend beside it (the folder's colour, its name, "3 sites"; "and N more" past nine folders). Decoration only; the table below does everything. It shows on the Feeds tab with the All filter, nothing typed in the filter and a stage 900 px wide or more, and never on a phone. The cabinet is a lazy picture, so the entry chunk holds none of it.
 *
 * Used by: FeedsView.
 */
/* eslint-disable react-refresh/only-export-components -- the band exports its shared rule beside the component; hot reload falls back to a full reload */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { hueVar } from '@frameer/lib/hues';
import { PigeonholePicture } from '@/components/pictures/LazyPictures';
import { pigeonholeModel } from '@/lib/pictures/pigeonholes';
import { defaultHue, useHuesStore } from '@/stores/hues';
import { useArticleFeeds, useFeedsStore } from '@/stores/feeds';
import './pigeonholes.css';

/** The stage width from which the band shows. */
export const BAND_MIN_WIDTH = 900;

const sites = (n: number) => (n === 0 ? 'no sites' : `${n.toLocaleString('en-GB')} ${n === 1 ? 'site' : 'sites'}`);

export function PigeonholeBand({ show }: { show: boolean }) {
  const categories = useFeedsStore((s) => s.categories);
  const feeds = useArticleFeeds();
  const folderHues = useHuesStore((s) => s.folderHues);
  const isMobile = useIsMobile();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const model = useMemo(() => pigeonholeModel(categories, feeds, (id) => folderHues[id] ?? defaultHue(id)), [categories, feeds, folderHues]);
  const visible = show && !isMobile && width >= BAND_MIN_WIDTH && model.cubbies.length > 0;
  return (
    <div ref={ref} className="lh-ph-wrap">
      {visible ? (
        <section className="lh-ph" data-testid="pigeonholes" aria-label="Your folders">
          <div className="lh-ph-picture">
            <PigeonholePicture model={model} />
          </div>
          <div className="lh-ph-legend">
            <b>
              {sites(model.totalSites)} in {model.cubbies.length + model.more === 1 ? '1 folder' : `${model.cubbies.length + model.more} folders`}
            </b>
            <ul>
              {model.cubbies.map((c) => (
                <li key={c.id}>
                  <i aria-hidden="true" style={{ background: hueVar(c.hue, 'stroke') }} />
                  <span>{c.name}</span>
                  <em>{sites(c.sites)}</em>
                </li>
              ))}
            </ul>
            {model.more > 0 ? <p>and {model.more} more</p> : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
