/**
 * Shared Reader Components & Hooks
 *
 * Provides a consistent reading experience across the article and EPUB readers:
 * - Gesture handling (swipe, pinch-zoom, trackpad scroll)
 * - Page transition animations
 * - Keyboard navigation
 * - Navigation buttons
 * - Controls that hide themselves
 */

export { useReaderGestures } from './useReaderGestures';

export { useReaderAnimation } from './useReaderAnimation';

export { useReaderKeyboard } from './useReaderKeyboard';

export { useAutoHideControls } from './useAutoHideControls';

export { ReaderNavButtons } from './ReaderNavButtons';
export { SyncPositionToast } from './SyncPositionToast';
