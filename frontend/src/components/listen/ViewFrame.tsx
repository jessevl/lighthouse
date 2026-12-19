/**
 * @file ViewFrame.tsx
 * @description The frame every Listen view shares, built like the Feeds list. Desktop: the view's own bar (StageBar) at the top, a body that scrolls under it with the content in a centred column (920 px, as the wide Feeds list), and the foot line pinned to the bottom of the stage. Phone: no bar of its own; the view names itself in PhoneShell's header (usePhoneHeader: the large title "Listen", or the page's name with a back button, its count as the subtitle, the + as a header tool), the segmented row sits at the top of the content, the bar's tools follow it, and there is no foot line (the capsule and tabs sit there).
 * `ListenFrame` is what ListenView hands every view: the + (onAdd), the segmented row when the view is a tab, and the phone's back (to Shows) for the pages reached from there.
 * Used by: UpNext, NewView, Downloaded, History, ShowPage, ManageShows, ListenView (Shows on the phone).
 */
/* eslint-disable react-refresh/only-export-components -- the frame's context is exported with the component that provides it */
import { createContext, useContext, type ReactNode } from 'react';
import { StageBar } from '@/components/shell/StageBar';
import { FootLine } from '@/components/ui/FootLine';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { usePhoneHeader } from '@/components/shell/mobile/usePhoneHeader';
import { LineIcon, type LineName } from '@/icons/LineIcon';

export interface ListenFrameValue {
  /** Opens Add on its Paste a link tab: the + in the phone header. */
  onAdd?: () => void;
  /** The phone's segmented row, when this view is one of its tabs. */
  segments?: ReactNode;
  /** The phone's way back (to Shows), for the pages reached from there. */
  back?: () => void;
}

export const ListenFrame = createContext<ListenFrameValue>({});

interface ViewFrameProps {
  icon: LineName;
  title: string;
  meta?: ReactNode;
  /** Phone: the header's count line when it should say something else (Up next names what is on air). */
  phoneMeta?: string;
  actions?: ReactNode;
  onBack?: () => void;
  footLeft?: ReactNode;
  footMiddle?: ReactNode;
  footRight?: ReactNode;
  children: ReactNode;
  testId: string;
  /** Keys the body handles (New): the body takes focus so J and K work at once. */
  bodyProps?: React.ComponentProps<'div'>;
  /** Phone: the page draws its own heading (a show's page), so the header keeps only its compact title. */
  compact?: boolean;
}

export function ViewFrame({ icon, title, meta, actions, onBack, footLeft, footMiddle, footRight, children, testId, bodyProps, compact, phoneMeta }: ViewFrameProps) {
  const phone = usePhoneShell();
  const frame = useContext(ListenFrame);
  const back = phone ? (frame.back ?? onBack) : onBack;

  usePhoneHeader(
    {
      title: back ? title : 'Listen',
      subtitle: phoneMeta ?? (typeof meta === 'string' ? meta : undefined),
      onBack: back,
      backLabel: 'Back',
      compact,
      actions: frame.onAdd ? (
        <button type="button" className="fr-pb" onClick={frame.onAdd} aria-label="Add a show" title="Add a show" data-testid="listen-add">
          <LineIcon name="plus" size={19} inherit />
        </button>
      ) : undefined,
    },
    phone,
  );

  if (phone) {
    return (
      <>
        {back ? null : frame.segments}
        {actions ? (
          <div className="lh-lv-phonetools" data-testid={`${testId}-bar`}>
            {actions}
          </div>
        ) : null}
        <div className="lh-lv-body" data-testid={testId} {...bodyProps}>
          {children}
        </div>
      </>
    );
  }

  return (
    <>
      <StageBar data-testid={`${testId}-bar`} icon={<LineIcon name={icon} size={20} />} title={title} meta={meta} actions={actions} onBack={back} />
      <div className="lh-lv-scroll" data-testid={testId} {...bodyProps}>
        <div className="lh-lv-col">{children}</div>
      </div>
      {footLeft || footMiddle || footRight ? <FootLine className="lh-lv-foot" left={footLeft} middle={footMiddle} right={footRight} data-testid={`${testId}-foot`} /> : null}
    </>
  );
}
