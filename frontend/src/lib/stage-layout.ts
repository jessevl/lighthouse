/**
 * @file stage-layout.ts
 * @description The three stage layouts of the desktop shell, chosen by the stage's own width (not the window, not the device): Wide docks the side panel, Medium floats it over the story, Narrow also puts the story over the list.
 * Used by: useStageLayout, DesktopShell, SidePanel.
 */
export type StageLayout = 'wide' | 'medium' | 'narrow';

export const STAGE_WIDE_MIN = 1280;
export const STAGE_MEDIUM_MIN = 1024;

export function stageLayoutFor(width: number): StageLayout {
  if (width >= STAGE_WIDE_MIN) return 'wide';
  if (width >= STAGE_MEDIUM_MIN) return 'medium';
  return 'narrow';
}

/** Only a wide stage has room to dock the side panel beside the story. */
export function sidePanelDocks(layout: StageLayout): boolean {
  return layout === 'wide';
}
