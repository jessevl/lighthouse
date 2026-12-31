/**
 * @file PhonePage.tsx
 * @description One page of Today on the phone, a single column on the canvas. The front page has the edition's date, what is in it, the lead under its picture and the next stories as headlines; a list page has the section's name, what is in it and its stories, each with a small picture when it has one. How many stories a page holds and how tall the lead's picture is come from lib/edition/phone, so nothing scrolls.
 * A story is an `<article data-slot data-story-id data-n data-read>` whose headline is its one button; the button's ::after covers the row, so a tap anywhere on it opens the story, and a long press opens the tile menu. A read story is dimmed and says "Read" beside its source, so the mark does not rest on colour alone.
 * The line under the date also carries the one thing that changes the edition itself: a new edition that came while this one is on screen, or the way back from a past one.
 * Used by: PageView.
 */
import { useState, type ReactNode } from 'react';
import { StoryArt } from '@/components/ui/StoryArt';
import { minutesText } from '@/lib/edition/colophon';
import { listMeta } from '@/lib/edition/links';
import { pictureHeight } from '@/lib/edition/phone';
import { dateLabel } from '@/lib/edition/schedule';
import type { Slot, StoryCard } from '@/lib/edition/types';
import { storyOfCard } from '@/lib/pictures/storyRef';
import { useEditionStore } from '@/stores/edition';
import { usePageObject } from './PageObjects';
import { useTileMenu } from './TileMenu';
import { Num, tooSmall, type TemplateProps } from './templates/parts';
import './phonePages.css';

type PhonePageProps = Omit<TemplateProps, 'onJumpSection'>;

const storyCount = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'story' : 'stories'}`;

interface StoryProps {
  slot: Slot;
  card: StoryCard;
  read: boolean;
  onOpen(storyId: string): void;
}

/** The article every story on the phone shares. `before` and `after` are its picture, above or beside the text. */
function Story({ slot, card, read, onOpen, before, after }: StoryProps & { before?: ReactNode; after?: ReactNode }) {
  const tile = useTileMenu(card, onOpen);
  return (
    <article className="ed-ps" data-slot data-story-id={card.id} data-n={slot.n} data-role={slot.role} data-read={read ? 'true' : undefined} {...tile.handlers}>
      {before}
      <div className="ed-ps-text">
        <button type="button" className="ed-hl" data-size={slot.fit.titlePx} onClick={() => onOpen(card.id)}>
          {card.title}
        </button>
        <span className="ed-ps-meta">
          {listMeta(card).line}
          {read ? ' · Read' : ''}
        </span>
      </div>
      {after}
      {slot.n !== undefined && <Num n={slot.n} />}
      {tile.menu}
    </article>
  );
}

/** The lead under its picture; a story without a usable photo shows its topic's clay object in the same place. */
function Lead({ height, width, ...story }: StoryProps & { height: number; width: number }) {
  const { card } = story;
  const [broken, setBroken] = useState(false);
  const { object, pending } = usePageObject(card.id);
  const photo = card.picture && !broken ? card.picture : null;
  return (
    <Story
      {...story}
      before={
        height > 0 ? (
          <div className="ed-ps-pic" style={{ height }}>
            {photo ? (
              <img
                className="ed-pic"
                src={photo}
                alt=""
                decoding="async"
                draggable={false}
                onError={() => setBroken(true)}
                onLoad={(e) => {
                  if (tooSmall(e.currentTarget.naturalWidth, width)) setBroken(true);
                }}
              />
            ) : (
              <StoryArt story={storyOfCard(card)} object={object} pending={pending} />
            )}
          </div>
        ) : null
      }
    />
  );
}

function Row(story: StoryProps) {
  const [broken, setBroken] = useState(false);
  const { picture } = story.card;
  // The front page's headlines go without a picture: the lead has the page's one.
  const thumb = story.slot.role === 'item' && picture && !broken ? <img className="ed-ps-thumb" src={picture} alt="" decoding="async" draggable={false} onError={() => setBroken(true)} /> : null;
  return <Story {...story} after={thumb} />;
}

/** The line under the date: what is in the edition, or the button that brings another one. */
function CoverLine({ stories, minutes }: { stories: number; minutes: number }) {
  const issue = useEditionStore((s) => s.issue);
  const due = useEditionStore((s) => s.dueWhileShown);
  const bindNow = useEditionStore((s) => s.bindNow);
  const backToToday = useEditionStore((s) => s.backToToday);
  if (issue !== null) {
    return (
      <p className="ed-ph-sub">
        Past edition ·{' '}
        <button type="button" data-testid="edition-back-today" onClick={() => void backToToday()}>
          Back to today
        </button>
      </p>
    );
  }
  if (due) {
    return (
      <p className="ed-ph-sub">
        A new edition is ready ·{' '}
        <button type="button" data-testid="edition-pill" data-kind="due" onClick={() => void bindNow()}>
          Open it
        </button>
      </p>
    );
  }
  return (
    <p className="ed-ph-sub">
      {storyCount(stories)}
      {minutes > 0 ? `, about ${minutesText(minutes)}` : ''}
    </p>
  );
}

const sum = (cards: readonly StoryCard[]) => cards.reduce((n, c) => n + c.minutes, 0);

export function PhonePage({ page, cards, grid, sections, readIds, onOpen }: PhonePageProps) {
  const date = useEditionStore((s) => s.binding?.date);
  const placed = page.slots.flatMap((slot) => {
    const card = slot.storyId !== null ? cards[slot.storyId] : undefined;
    return card ? [{ slot, card, read: readIds.has(card.id), onOpen }] : [];
  });

  if (page.kind === 'cover') {
    const [lead, ...rest] = placed;
    const all = Object.values(cards);
    return (
      <>
        <header className="ed-ph">
          <h2>{date ? dateLabel(date) : 'Front page'}</h2>
          <CoverLine stories={all.length} minutes={sum(all)} />
        </header>
        {lead && <Lead {...lead} width={grid.width} height={pictureHeight(grid, lead.card, rest.map((r) => r.card))} />}
        {rest.map((r) => (
          <Row key={r.card.id} {...r} />
        ))}
      </>
    );
  }

  const section = sections.find((s) => s.id === page.sectionId);
  const minutes = Math.round(section?.minutes ?? 0);
  return (
    <>
      <header className="ed-ph">
        <h2>{section?.title ?? ''}</h2>
        <p className="ed-ph-sub">
          {[storyCount(section?.count ?? placed.length), ...(minutes > 0 ? [minutesText(minutes)] : []), ...(page.sectionPage > 1 ? ['continued'] : [])].join(', ')}
        </p>
      </header>
      {placed.map((r) => (
        <Row key={r.card.id} {...r} />
      ))}
    </>
  );
}
