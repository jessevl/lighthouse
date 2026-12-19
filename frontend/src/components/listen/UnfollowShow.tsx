/**
 * @file UnfollowShow.tsx
 * @description The confirm for leaving a show: one dialog for the show page's ⋯ menu and for Manage shows. History and quotes stay.
 * Used by: ShowPage, ManageShows.
 */
import { useState } from 'react';
import { Modal, ModalFooter } from '@frameer/components';
import { useFeedsStore } from '@/stores/feeds';
import type { Feed } from '@/types/api';

interface UnfollowShowProps {
  feed: Feed | null;
  onClose: () => void;
  /** After the show is gone. */
  onDone?: (feed: Feed) => void;
}

export function UnfollowShow({ feed, onClose, onDone }: UnfollowShowProps) {
  const deleteFeed = useFeedsStore((s) => s.deleteFeed);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      isOpen={feed !== null}
      onClose={onClose}
      title={feed ? `Unfollow ${feed.title}?` : 'Unfollow'}
      size="sm"
      footer={
        <ModalFooter
          onCancel={onClose}
          isSubmitting={busy}
          submitLabel="Unfollow"
          submitVariant="danger"
          onSubmit={async () => {
            if (!feed) return;
            setBusy(true);
            try {
              await deleteFeed(feed.id);
              onClose();
              onDone?.(feed);
            } catch {
              // the store keeps the error; the dialog stays so it can be tried again
            } finally {
              setBusy(false);
            }
          }}
        />
      }
    >
      <p data-testid="unfollow-show-dialog" className="text-sm text-[var(--color-text-secondary)]">
        New episodes stop arriving. Episodes in Up next from this show leave it. Your history and quotes stay.
      </p>
    </Modal>
  );
}
