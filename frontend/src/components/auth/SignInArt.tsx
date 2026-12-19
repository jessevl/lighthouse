/**
 * @file SignInArt.tsx
 * @description The right half of the sign-in screen, on Frameer's AuthArt: the coral field with the Lighthouse mark in a coral square (AuthMarkTile, its light sweeping on its own), three outline tiles in the suite's hues, and four cards floating with things waiting for you (a story, new counts, the player, a book), each a tile of its own so they keep to the art's edges. Decorative, so AuthArt hides it from assistive tech and below 1024 px. Motion stops under reduced motion and e-ink.
 * Used by: AuthShell.
 */
import { AuthArt, AuthMarkTile, type AuthTile } from '@frameer/shell';
import '@frameer/styles/signin.css';
import { LineIcon } from '@/icons';
import { hueVar, type HueName } from '@frameer/lib/hues';
import './signin.css';

interface Card {
  hue: HueName;
  badge: string | 'listen';
  title: string;
  sub: string;
}

function CardTile({ card }: { card: Card }) {
  return (
    <div className="signin-card">
      <span className="signin-badge" style={{ background: hueVar(card.hue, 'stroke') }}>
        {card.badge === 'listen' ? <LineIcon name="listen" size={16} inherit /> : card.badge}
      </span>
      <div>
        {card.title}
        <small>{card.sub}</small>
      </div>
    </div>
  );
}

// The cards are 184 px wide tiles; the right-hand ones are placed from the right edge so they never run off a 1024 px screen.
const RIGHT = 'calc(100% - 208px)';
const PLACED_CARDS: readonly (Card & Pick<AuthTile, 'x' | 'y' | 'rotate' | 'delay'>)[] = [
  { hue: 'green', badge: 'Q', title: 'The mathematician who counts knots', sub: 'Quanta · 11 min', x: '24px', y: '8%', rotate: -2, delay: 0 },
  { hue: 'orange', badge: 'ars', title: '12 new in Technology', sub: 'Ars Technica', x: RIGHT, y: '21%', rotate: 2, delay: 1.2 },
  { hue: 'purple', badge: 'listen', title: 'Listening · 1:12 left', sub: 'Read aloud', x: '36px', y: '66%', rotate: 2, delay: 2.1 },
  { hue: 'blue', badge: 'B', title: 'The Quiet Engine · 41%', sub: 'Chapter 9', x: RIGHT, y: '77%', rotate: -2, delay: 3 },
];

const TILES: readonly AuthTile[] = [
  { hue: 'teal', x: '62%', y: '3%', size: 54, rotate: 8, delay: 0.6 },
  { hue: 'red', x: '4%', y: '47%', size: 50, rotate: -10, delay: 1.8 },
  { hue: 'gray', x: '84%', y: '46%', size: 44, rotate: 6, delay: 2.6 },
  ...PLACED_CARDS.map((card) => ({ node: <CardTile card={card} />, x: card.x, y: card.y, size: 184, rotate: card.rotate, delay: card.delay })),
];

export function SignInArt() {
  return (
    <AuthArt tiles={TILES} caption="One calm place for it all.">
      <AuthMarkTile app="lighthouse" />
    </AuthArt>
  );
}
