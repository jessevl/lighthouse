/**
 * @file DownloadButton.tsx
 * @description Download by hand, on an episode's row: one icon button that saves the episode on this device (Download) or takes it off again (Remove download), the same pair of icons as a book's Keep offline. A download asked for here stays until the episode is played, whatever Up next and the show's rule say; one removed here is not fetched again while the episode waits in Up next (lib/player/downloads). While it saves, the button is disabled and says so.
 * Used by: UpNext (row actions), ShowPage (episode rows).
 */
import { LineIcon } from '@/icons/LineIcon';
import { download, removeDownload, useDownloadState } from '@/lib/player/downloads';
import type { Entry } from '@/types/api';

export function DownloadButton({ entry, className = '' }: { entry: Entry; className?: string }) {
  const state = useDownloadState(entry);
  const saved = state === 'saved';
  const saving = state === 'saving';
  const label = saving ? `Downloading ${entry.title}` : saved ? `Remove the download of ${entry.title}` : `Download ${entry.title}`;
  return (
    <button
      type="button"
      className={`lh-listen-ico lh-dl${className ? ` ${className}` : ''}`}
      data-saved={saved || undefined}
      data-testid="episode-download"
      aria-label={label}
      title={saving ? 'Downloading' : saved ? 'Remove download' : 'Download'}
      disabled={saving}
      onClick={() => void (saved ? removeDownload(entry) : download(entry))}
    >
      <LineIcon name={saved ? 'offlineoff' : 'download'} size={16} inherit />
    </button>
  );
}
