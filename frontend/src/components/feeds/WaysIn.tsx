/**
 * @file WaysIn.tsx
 * @description The Add dialog's ways in: a row of cards, each a clay object, a name and one line. They replace the Link / Find / OPML tabs. The row scrolls sideways; every card is a real button, so keyboard users reach and press them as they would the tabs (the arrow keys also move between cards). A card that picks a pane is a toggle (`aria-pressed`); the book card is an action: it opens the file chooser for an EPUB.
 * The pictures are decoration (hidden from assistive technology); the name and the line carry the meaning.
 *
 * Used by: SubscribeDialog.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { LineIcon } from "@/icons/LineIcon";
import { EmptyPicture } from "@/components/pictures/LazyPictures";
import type { Way, WayId } from "./addModel";

interface WaysInProps {
  ways: readonly Way[];
  /** The picked way. */
  value: WayId;
  onPick: (id: WayId) => void;
  /** An EPUB was chosen (the book card). */
  onBook: (file: File) => void;
}

function WayCard({
  way,
  picked,
  onPick,
}: {
  way: Way;
  picked: boolean;
  onPick: () => void;
}) {
  // Hover and focus wake a resting picture (the letterbox's letters, the radio's needle).
  const [wake, setWake] = useState(0);
  const nudge = () => setWake((n) => n + 1);
  return (
    <button
      type="button"
      className="lh-way"
      data-way={way.id}
      // The book is an action, not a place to stay: it has no pressed state.
      aria-pressed={way.tab === null ? undefined : picked}
      onClick={onPick}
      onPointerEnter={nudge}
      onFocus={nudge}
    >
      <span className="lh-way-pic">
        <EmptyPicture scene={way.object} wake={wake} />
      </span>
      <b>{way.name}</b>
      <span className="lh-way-line">{way.line}</span>
    </button>
  );
}

export function WaysIn({ ways, value, onPick, onBook }: WaysInProps) {
  const row = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  // Which sides still hold cards out of view: they draw an edge fade, and on a desktop an arrow button (a phone just swipes).
  const [more, setMore] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setMore((m) =>
      m.left === left && m.right === right ? m : { left, right },
    );
  }, []);
  useEffect(() => {
    measure();
    const el = row.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, ways.length]);
  const scrollBy = (dir: -1 | 1) => {
    const el = row.current;
    if (el)
      el.scrollBy({
        left: dir * Math.round(el.clientWidth * 0.8),
        behavior: "smooth",
      });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    const cards = Array.from(
      row.current?.querySelectorAll<HTMLButtonElement>("button.lh-way") ?? [],
    );
    const at = cards.findIndex((c) => c === document.activeElement);
    if (at < 0) return;
    const next =
      cards[
        (at + (event.key === "ArrowRight" ? 1 : cards.length - 1)) %
          cards.length
      ];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  return (
    <div
      className="lh-ways-wrap"
      data-more-left={more.left || undefined}
      data-more-right={more.right || undefined}
    >
      {more.left ? (
        <button
          type="button"
          className="lh-ways-arrow"
          data-side="left"
          aria-label="Earlier ways to add"
          title="Earlier"
          tabIndex={-1}
          onClick={() => scrollBy(-1)}
        >
          <LineIcon name="back" size={16} inherit />
        </button>
      ) : null}
      <div
        ref={row}
        className="lh-ways"
        role="group"
        aria-label="Add by"
        onKeyDown={onKeyDown}
        onScroll={measure}
      >
        {ways.map((way) => (
          <WayCard
            key={way.id}
            way={way}
            picked={value === way.id}
            onPick={() =>
              way.tab === null ? file.current?.click() : onPick(way.id)
            }
          />
        ))}
        <input
          ref={file}
          type="file"
          accept=".epub,application/epub+zip"
          hidden
          aria-label="EPUB file"
          data-testid="epub-file"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = "";
            if (chosen) onBook(chosen);
          }}
        />
      </div>
      {more.right ? (
        <button
          type="button"
          className="lh-ways-arrow"
          data-side="right"
          aria-label="More ways to add"
          title="More"
          tabIndex={-1}
          onClick={() => scrollBy(1)}
        >
          <LineIcon name="chevright" size={16} inherit />
        </button>
      ) : null}
    </div>
  );
}
