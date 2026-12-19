/**
 * @file StatusLine.tsx
 * @description The line under the wide list, Frameer's StageStatus: "43 unread in 12 feeds" on the left, the key hints on the right in the app font (not mono). The whole line is hidden under 900 px.
 * Used by: DesktopShell.
 */
import { StageStatus } from '@frameer/shell';
import { useFeedsStore } from '@/stores/feeds';
import { totalUnread } from './paneModel';
import { isArticleFeed } from '@/lib/feed-kind';

export function StatusLine() {
  const counters = useFeedsStore((s) => s.counters);
  const allFeeds = useFeedsStore((s) => s.feeds);
  const feedCount = allFeeds.filter(isArticleFeed).length;
  const unread = totalUnread(counters, allFeeds);
  return (
    <StageStatus
      testId="status-line"
      className="max-[899px]:hidden"
      parts={[`${unread.toLocaleString('en-GB')} unread in ${feedCount} ${feedCount === 1 ? 'feed' : 'feeds'}`]}
      trailing="J K to move · M read · S read later"
      trailingClassName="max-[900px]:hidden"
    />
  );
}
