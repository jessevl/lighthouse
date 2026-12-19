/**
 * @file colours.ts
 * @description The few material tints the clay scenes draw with that the clay palette does not hold: lamp light, glass glare and the beam. Everything else comes from the palette (`--clay-*`, `--coral`) and the hues. Each tint says why it is here; none is a theme colour.
 *
 * Used by: scenes/*, draw.ts.
 */

/** The pale top of a lit lamp or flame: warm white, lighter than any clay grey. */
export const LAMP_TOP = '#FFE2C8';
/** White for the lens highlight of a lit lamp. */
export const LAMP_EDGE = '#FFFFFF';
/** Glare on a screen's glass: a faint white that lets the dark glass show through. */
export const GLARE = 'rgba(255,255,255,.12)';
/** The lighthouse beam: coral-tinted light on a light page, warm light added to a dark one. */
export const beamLight = (strength: number) => `rgba(232,112,95,${0.14 * strength})`;
export const beamDark = (strength: number) => `rgba(255,200,170,${0.2 * strength})`;

/** Lamplight in the keeper's door at night. */
export const DOOR_LIGHT = '#FFD9A8';

/** White for a cloud's lit side and for falling snow: lighter than any clay grey. */
export const CLOUD_WHITE = '#FFFFFF';
/** The coast's lamp beam as r,g,b: pale peach light at dusk and in the dark... */
export const COAST_BEAM_RGB = '255,214,180';
/** ...and a deeper peach by day, so it still shows on a light page. */
export const COAST_BEAM_DAY_RGB = '232,150,110';
/** The tint over the coast at night and at dusk (drawn only over what is already drawn): blue-grey dark, warm-grey dusk. */
export const nightTint = (dark: boolean) => `rgba(30,36,60,${dark ? 0.25 : 0.32})`;
export const duskTint = (dark: boolean) => `rgba(70,50,60,${dark ? 0.12 : 0.16})`;

/** The harbour seen through the desk window: the hour's sky (top, bottom) and sea. Material tints of a painted view, not theme colours. */
export const WINDOW_SKY = {
  morning: ['#F4D6C2', '#E6EDF2'],
  day: ['#CFE0F0', '#EEF3F6'],
  evening: ['#E9A88C', '#C7B3C6'],
  night: ['#1A2238', '#2E3A58'],
} as const;
export const WINDOW_SEA = { morning: '#B9C9D6', day: '#A9C2D8', evening: '#A99BAF', night: '#26324D' } as const;
/** The sun's disc in the window by day and at the horizon, a star at night, a cloud by day and at dusk, a glint on the water. */
export const WINDOW_SUN = { day: '#FFF6E6', low: '#FBD9BD' } as const;
export const WINDOW_STAR = '#E9E4DA';
export const WINDOW_CLOUD = { evening: 'rgba(255,228,214,.75)', other: 'rgba(255,255,255,.85)' } as const;
export const WINDOW_GLINT = 'rgba(255,255,255,.35)';
/** The far lighthouse and boat in the window: its stones, its stripes (red and white by day, dimmer at night), the sail and hull. */
export const WINDOW_TOWER = { stone: '#8C857D', stoneDark: '#4A4642', red: '#C24F3B', redNight: '#6A625E', white: '#F7F5F2', whiteNight: '#8C857D', hull: '#77716A', gull: '#6F6A64' } as const;
/** The far lamp's glow as r,g,b. */
export const WINDOW_LAMP_RGB = '255,214,170';
/** Paper of an open book: the page white pulled toward cream, and a page caught in the turn. */
export const PAGE_CREAM = '#E9DFD2';
export const PAGE_LIGHT = '#FFFFFF';
/** The radio's glow as r,g,b: the warm orange of a valve and a lit dial. */
export const RADIO_GLOW_RGB = '255,190,120';
/** Coffee in the cup: brown pulled toward the greys where it is drawn. */
export const COFFEE = '#8B5E3C';
/** The projector's light on the screen: a warm white, drawn as a wedge from the lens (r,g,b), and the motes in it. */
export const CINEMA_BEAM_RGB = '255,244,228';
export const CINEMA_MOTE = '#FFF4E4';
/** The end card's set glows with this cool light (r,g,b) while a next video waits. */
export const SET_GLOW_RGB = '150,170,210';
/** The lit end-card set's screen: a cool blue sliding to a warm sand, as a still from a film. */
export const SET_SCREEN = ['#7E8FA8', '#C9A27E'] as const;
/** The set's picture when it is off: a faint reflection (rgba). */
export const SET_REFLECTION = 'rgba(255,255,255,.06)';
/** The play mark on the set's lit screen (rgba). */
export const SET_PLAY = 'rgba(255,255,255,.85)';
/** Leaves of the end card's plant: the greys pulled toward this green. */
export const LEAF = '#6E8F68';
