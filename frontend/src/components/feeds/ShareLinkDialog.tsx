/**
 * @file ShareLinkDialog.tsx
 * @description What happens to a link shared to Lighthouse (the PWA share target): it is offered as Read later first, and as Follow second (Add opens with the address looked up). A phone shows it as a bottom sheet through the Modal.
 * Used by: ShellModals (state in stores/sharedLink).
 */
import { Modal } from '@frameer/components';
import { LineIcon } from '@/icons/LineIcon';
import { hostOf, saveLinkForLater } from '@/lib/save-link';
import { useSharedLinkStore } from '@/stores/sharedLink';
import './mute.css';

export function ShareLinkDialog({ onFollow }: { onFollow: (url: string) => void }) {
  const url = useSharedLinkStore((s) => s.url);
  const close = () => useSharedLinkStore.getState().close();
  return (
    <Modal isOpen={url !== null} onClose={close} title="Shared link" size="sm">
      <div className="mute-form" data-testid="share-link-dialog">
        <p className="mute-note" style={{ overflowWrap: 'anywhere' }}>{url ? hostOf(url) : ''}</p>
        <button
          type="button"
          autoFocus
          className="share-choice primary"
          onClick={() => {
            if (url) void saveLinkForLater(url);
            close();
          }}
        >
          <LineIcon name="readlater" size={18} inherit />
          <span>Save to Read later</span>
        </button>
        <button
          type="button"
          className="share-choice"
          onClick={() => {
            if (url) onFollow(url);
            close();
          }}
        >
          <LineIcon name="follow" size={18} inherit />
          <span>Follow it as a feed</span>
        </button>
      </div>
    </Modal>
  );
}
