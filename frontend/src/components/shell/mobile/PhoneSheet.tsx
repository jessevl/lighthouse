/**
 * @file PhoneSheet.tsx
 * @description The phone bottom sheet: frameer's MobileSheet drawn with Lighthouse's geometry (inset 8px, radius 36, a 40x5 handle; phone.css overrides the panel), plus the back stack, so the Android back gesture closes the sheet before the reader under it. Also the list row the sheets share.
 * Used by: ViewSheet, StoryActionsSheet.
 */
import type { ReactNode } from 'react';
import MobileSheet from '@frameer/components/ui/MobileSheet';
import { useBackGestureClose } from '@/hooks/useBackGestureClose';

interface PhoneSheetProps {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  /** Nearly the full height (a story's discussion). */
  tall?: boolean;
}

export function PhoneSheet({ open, onClose, label, children, tall = false }: PhoneSheetProps) {
  useBackGestureClose(open, onClose);
  if (!open) return null;
  return (
    <MobileSheet isOpen onClose={onClose} showCloseButton={false} className="lh-sheet" maxHeight={tall ? '94vh' : 'min(86vh, 760px)'}>
      <div className="lh-sheet-body" role="dialog" aria-label={label}>
        {children}
      </div>
    </MobileSheet>
  );
}

/** A row of the sheet's list: icon, label and an optional quiet value on the right. */
export function SheetRow({ icon, label, value, onClick, on }: { icon: ReactNode; label: string; value?: ReactNode; onClick: () => void; on?: boolean }) {
  return (
    <button type="button" className="lh-li" data-on={on ? 'true' : undefined} onClick={onClick}>
      {icon}
      <span className="lb">{label}</span>
      {value !== undefined ? <span className="vl">{value}</span> : null}
    </button>
  );
}
