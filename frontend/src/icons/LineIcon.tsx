/**
 * @file LineIcon.tsx
 * @description Frameer's LineIcon with Lighthouse's drawings registered and the motion and hue stylesheets loaded: importing this file loads lighthouseLine.ts, so the rail, panes, bars and menus can draw Feeds, Listen, Watch and the rest by name.
 * Why: the drawings are Lighthouse's and the component is shared; one import path keeps a screen from rendering before they are registered.
 * Used by: every component that draws an icon.
 */
import './icons.css';
import './hues.css';
import './lighthouseLine';

export { LineIcon, type LineName } from '@frameer/icons/LineIcon';
