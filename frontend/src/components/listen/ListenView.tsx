/**
 * @file ListenView.tsx
 * @description The Listen stage: Up next, New, Downloaded, History, a show's page, Manage shows, and Now playing. On the desktop each view draws its own bar (StageBar) and foot line, and no DockedBar or StatusLine (ViewFrame). On the phone the view is the one scroller under PhoneShell's header (usePhoneHeader's contract): the large title "Listen" with the + beside Search, then a segmented row (Up next · New · N · Shows) in place of the pane, with the pane's rows and shows under Shows. Pages reached from Shows (a show, Downloaded, History, Manage shows) put a back button in the header instead of the row.
 * The root's class is `lh-lv` (not `lh-listen`: that is the story's Listen button, whose `all: unset` once flattened this view).
 * Used by: routes/_app.
 */
import { useEffect, useMemo } from 'react';
import { NowPlaying } from '@/components/player/NowPlaying';
import { usePhoneShell } from '@/components/shell/usePhoneShell';
import { PhoneSegments } from '@/components/shell/mobile/PhoneSegments';
import { LineIcon } from '@/icons/LineIcon';
import { useShows } from '@/stores/feeds';
import { useMediaStore } from '@/stores/media';
import { Downloaded } from './Downloaded';
import { History } from './History';
import { ListenPaneBody } from './ListenPane';
import { ManageShows } from './ManageShows';
import { NewView } from './NewView';
import { ShowPage } from './ShowPage';
import { UpNext } from './UpNext';
import { ListenFrame, ViewFrame, type ListenFrameValue } from './ViewFrame';
import { useListenUi } from './listenUi';
import '@/components/shell/media-views.css';
import './listen.css';

type PhoneTab = 'upnext' | 'new' | 'shows';

/** The phone's Shows tab: the pane's rows and shows, and Manage shows. */
function PhoneShows() {
  const shows = useShows();
  return (
    <ViewFrame icon="podcast" title="Shows" testId="listen-shows" meta={shows.length ? `${shows.length.toLocaleString('en-GB')} ${shows.length === 1 ? 'show' : 'shows'}` : undefined}>
      <div className="lh-lv-phoneshows">
        <ListenPaneBody onPick={() => useListenUi.getState().setShows(false)} />
        <button
          type="button"
          className="lh-listen-managebtn"
          onClick={() => {
            useListenUi.getState().setShows(false);
            useListenUi.getState().setManage(true);
          }}
        >
          <LineIcon name="managefeeds" size={18} />
          Manage shows
        </button>
      </div>
    </ViewFrame>
  );
}

export function ListenView({ onAdd }: { onAdd?: () => void }) {
  const view = useMediaStore((s) => s.listenView);
  const setView = useMediaStore((s) => s.setListenView);
  const newCount = useMediaStore((s) => s.summary?.listen.new ?? 0);
  const manage = useListenUi((s) => s.manage);
  const shows = useListenUi((s) => s.shows);
  const phone = usePhoneShell();

  // Choosing any other view closes Manage shows and the phone's Shows list.
  useEffect(() => {
    useListenUi.getState().setManage(false);
    useListenUi.getState().setShows(false);
  }, [view]);

  const phoneTab: PhoneTab | null = shows ? 'shows' : manage ? null : view.name === 'upnext' || view.name === 'new' ? view.name : null;

  const frame = useMemo((): ListenFrameValue => {
    if (!phone) return {};
    const choose = (tab: PhoneTab) => {
      useListenUi.getState().setManage(false);
      if (tab === 'shows') {
        useListenUi.getState().setShows(true);
        return;
      }
      useListenUi.getState().setShows(false);
      setView({ name: tab });
    };
    const segments = phoneTab ? (
      <div className="lh-media-segs">
        <PhoneSegments
          value={phoneTab}
          onChange={choose}
          ariaLabel="Listen"
          segments={[
            { value: 'upnext', label: 'Up next' },
            { value: 'new', label: newCount ? `New · ${newCount.toLocaleString('en-GB')}` : 'New' },
            { value: 'shows', label: 'Shows' },
          ]}
        />
      </div>
    ) : undefined;
    return {
      onAdd,
      segments,
      // The pages reached from Shows go back to it.
      back: phoneTab ? undefined : () => {
        useListenUi.getState().setManage(false);
        useListenUi.getState().setShows(true);
      },
    };
  }, [phone, phoneTab, newCount, onAdd, setView]);

  if (view.name === 'now') return <NowPlaying />;

  const back = () => {
    useListenUi.getState().setManage(false);
    setView({ name: 'upnext' });
  };

  let body;
  if (phone && shows) body = <PhoneShows />;
  else if (manage) body = <ManageShows onBack={back} />;
  else if (view.name === 'new') body = <NewView />;
  else if (view.name === 'downloaded') body = <Downloaded />;
  else if (view.name === 'history') body = <History />;
  else if (view.name === 'show' && view.feedId != null) body = <ShowPage feedId={view.feedId} onBack={back} />;
  else body = <UpNext />;

  const page = manage ? 'manage' : phone && shows ? 'shows' : view.name;
  return (
    <ListenFrame.Provider value={frame}>
      <div
        className={phone ? 'lh-media-view lh-lv lh-media-phone' : 'lh-media-view lh-lv'}
        data-testid="listen-view"
        data-view={page}
        data-phone={phone}
        data-phone-scroll={phone ? '' : undefined}
        data-compact={phone && page === 'show' ? 'true' : undefined}
      >
        {body}
      </div>
    </ListenFrame.Provider>
  );
}
