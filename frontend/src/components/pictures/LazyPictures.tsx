/**
 * @file LazyPictures.tsx
 * @description The clay pictures for features to place: each is a sized box (Frameer's PictureBox) that loads its canvas (and Frameer's clay kit) as one lazy chunk and shows nothing until then, so the entry chunk holds none of the drawing code. The box is decoration, hidden from assistive technology; what a picture shows is said in text beside it. Grows with each place that gets a picture.
 *
 * Used by: components/ui/EmptyState, components/ui/StoryArt, components/edition (the Quote page's book, the binding bundle, What's new's parcel, the end page's coast and week stacks), components/books (the reading desk, the highlight jar, Lights out), components/listen (the radio desk), components/watch (the cinema, the end card's set), components/reader (the handoff toast).
 */
import { PictureBox, lazyPicture } from '@frameer/clay/PictureBox';
import type { HueName } from '@frameer/lib/hues';
import type { EmptyObject } from '@/lib/pictures/emptyScenes';
import type { StoryObject, StoryRef } from '@/lib/pictures/topics';
import type { BundleKind } from './scenes/bundle';
import type { EditionKind } from '@/lib/edition/types';
import type { HeldBoat } from '@/lib/pictures/coastBoats';
import type { DayStack } from '@/lib/pictures/weekStacks';
import type { BookDeskModel } from '@/lib/pictures/bookDesk';
import type { RadioDeskModel } from '@/lib/pictures/radioDesk';
import type { CinemaModel } from '@/lib/pictures/cinema';
import type { PigeonholeModel } from '@/lib/pictures/pigeonholes';

const load = () => import('./Pictures');
const Empty = lazyPicture(load, 'EmptyCanvas');

/** An empty state's clay object, filling its slot. `wake` replays its idle movement. */
export function EmptyPicture({ scene, wake }: { scene: EmptyObject; wake?: number }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Empty scene={scene} wake={wake} />
    </PictureBox>
  );
}


const Story = lazyPicture(load, 'StoryCanvas');

/** A story's clay object on its feed's hue, filling its box (it carries its own background, so e-ink and dark need nothing more). */
export function StoryPicture(props: { story: StoryRef; hue: HueName; object?: StoryObject; focus?: number; sink?: number }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Story {...props} />
    </PictureBox>
  );
}

const Book = lazyPicture(load, 'BookCanvas');

/** The open book beside the Quote page's highlight, with the line in the highlight's colour. */
export function BookPicture({ hue }: { hue: HueName }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Book hue={hue} />
    </PictureBox>
  );
}

const Bundle = lazyPicture(load, 'BundleCanvas');

/** The bundle that forms while Today binds. */
export function BundlePicture({ kind }: { kind: BundleKind }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Bundle kind={kind} />
    </PictureBox>
  );
}

const Parcel = lazyPicture(load, 'ParcelCanvas');

/** The parcel on What's new's pill. */
export function ParcelPicture() {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Parcel />
    </PictureBox>
  );
}

const Coast = lazyPicture(load, 'CoastCanvas');

/** The end page's coast, filling its box: the lamp follows the pointer, clouds drift, a gull crosses, held stories wait as boats. */
export function CoastPicture({ kind, held }: { kind: EditionKind | undefined; held: readonly HeldBoat[] }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Coast kind={kind} held={held} />
    </PictureBox>
  );
}

const Week = lazyPicture(load, 'WeekCanvas');

/** The reading week as seven stacks of paper, filling its box. */
export function WeekPicture({ days }: { days: readonly DayStack[] }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Week days={days} />
    </PictureBox>
  );
}

const Desk = lazyPicture(load, 'BookDeskCanvas');

/** The reading desk, filling its box. A press on the open book calls `onRead`; the real Continue button sits beside it. */
export function BookDeskPicture(props: { model: BookDeskModel; fetching: boolean; onRead: () => void }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Desk {...props} />
    </PictureBox>
  );
}

const Jar = lazyPicture(load, 'JarCanvas');

/** The highlight jar, filling its box: one slip for each highlight (a hue each). */
export function JarPicture({ slips }: { slips: readonly HueName[] }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Jar slips={slips} />
    </PictureBox>
  );
}

const LightsOutScene = lazyPicture(load, 'LightsOutCanvas');

/** The Lights out vignette, filling its box; `closedAt` puts the lamp out. */
export function LightsOutPicture({ closedAt }: { closedAt: number | null }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <LightsOutScene closedAt={closedAt} />
    </PictureBox>
  );
}

const Handoff = lazyPicture(load, 'HandoffCanvas');

/** A book crossing from a phone to an e-reader, once; sized by its box (56 by 40 in the toast). */
export function HandoffPicture() {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Handoff />
    </PictureBox>
  );
}

const Radio = lazyPicture(load, 'RadioDeskCanvas');

/** The radio desk, filling its box. A press on the radio calls onPress; the real play button sits beside it. */
export function RadioDeskPicture(props: { model: RadioDeskModel; onPress: () => void }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Radio {...props} />
    </PictureBox>
  );
}

const Cinema = lazyPicture(load, 'CinemaCanvas');

/** The little cinema, filling its box. A press on the screen calls onPress; the real play button sits beside it. */
export function CinemaPicture(props: { model: CinemaModel; onPress: () => void }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Cinema {...props} />
    </PictureBox>
  );
}

const EndSet = lazyPicture(load, 'EndSetCanvas');

/** The set at the end of a video, filling its box (put it inside a `dark` element: the end card is a black screen). */
export function EndSetPicture({ next }: { next: boolean }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <EndSet next={next} />
    </PictureBox>
  );
}

const Pigeonholes = lazyPicture(load, 'PigeonholeCanvas');

/** The pigeonholes of Manage feeds, filling its box. Decoration only: the legend beside it says the same in words. */
export function PigeonholePicture({ model }: { model: PigeonholeModel }) {
  return (
    <PictureBox as="span" className="block h-full w-full">
      <Pigeonholes model={model} />
    </PictureBox>
  );
}
