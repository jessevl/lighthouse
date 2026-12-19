/**
 * @file AddPreview.tsx
 * @description The pieces of the Add dialog's preview: the candidate card (artwork, kind chip, description, facts, the Apple note), the media options (where new items go, the two start choices for shows) and one checklist row for a site with several feeds.
 * Used by: SubscribeDialog.
 */
import { useId, useState } from 'react';
import { hueVar } from '@frameer/lib/hues';
import { hueAt } from '@frameer/lib/hues';
import type { ResolveCandidate } from '@/types/api';
import { isPlaylist } from '@/lib/youtube/playlist';
import { KIND_LABEL, arrivalOptions, destinationText, factsLine, toggleStart, type AddForm } from './addModel';

function Artwork({ c, index = 0, size }: { c: ResolveCandidate; index?: number; size: 'lg' | 'sm' }) {
  const hue = hueAt(index + 4);
  // A picture that does not load falls back to the letter tile instead of a broken-image mark.
  const [failedUrl, setFailedUrl] = useState('');
  // A channel's picture is its round avatar, as everywhere else; a playlist's is a video frame and a show's a square cover, which keep rounded corners.
  const shape = c.kind === 'channel' && !isPlaylist({ feed_url: c.feed_url }) ? ' round' : '';
  return c.artwork_url && c.artwork_url !== failedUrl ? (
    <img className={`lh-ad-art ${size}${shape}`} src={c.artwork_url} alt="" decoding="async" onError={() => setFailedUrl(c.artwork_url)} />
  ) : (
    <span className={`lh-ad-art ${size}${shape}`} aria-hidden="true" style={{ background: hueVar(hue, 'stroke') }}>
      {c.title.trim().charAt(0) || '?'}
    </span>
  );
}

export function KindChip({ kind, feedUrl }: { kind: ResolveCandidate['kind']; feedUrl?: string }) {
  // A followed playlist is a channel-kind feed whose address names a playlist: say so.
  const label = kind === 'channel' && feedUrl && isPlaylist({ feed_url: feedUrl }) ? 'Playlist' : KIND_LABEL[kind];
  return <span className={`lh-ad-kind${kind === 'articles' ? ' a' : ''}`}>{label}</span>;
}

/** The preview's place while the address is looked up: the card's height is reserved so the form below does not jump. */
export function PreviewSkeleton() {
  return (
    <div className="lh-ad-card lh-ad-card-skel" aria-hidden="true" data-testid="add-preview-skeleton">
      <span className="lh-ad-art lg" />
      <div className="lh-ad-card-text">
        <i style={{ width: '55%' }} />
        <i />
        <i style={{ width: '80%' }} />
      </div>
    </div>
  );
}

export function FollowingChip() {
  return <span className="lh-ad-following">Following</span>;
}

export function CandidateCard({ c, apple }: { c: ResolveCandidate; apple: boolean }) {
  const facts = factsLine(c);
  return (
    <div className="lh-ad-card" data-testid="add-preview">
      <Artwork c={c} size="lg" />
      <div className="lh-ad-card-text">
        <div className="lh-ad-card-head">
          <b className="lh-ad-title">{c.title}</b>
          <KindChip kind={c.kind} feedUrl={c.feed_url} />
          {c.subscribed_feed_id != null ? <FollowingChip /> : null}
        </div>
        {c.description ? <p className="lh-ad-desc">{c.description}</p> : null}
        {facts ? <p className="lh-ad-facts">{facts}</p> : null}
        {apple && c.kind === 'show' ? (
          <p className="lh-ad-note">Found its RSS feed through Apple Podcasts. Lighthouse follows the feed, not Apple.</p>
        ) : null}
      </div>
    </div>
  );
}

function Check({ checked, onChange, title, hint }: { checked: boolean; onChange: () => void; title: string; hint: string }) {
  const id = useId();
  return (
    <label className="lh-ad-check" htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} onChange={onChange} />
      <span>
        <b>{title}</b>
        <small>{hint}</small>
      </span>
    </label>
  );
}

interface MediaOptionsProps {
  kind: 'show' | 'channel';
  form: AddForm;
  onChange: (form: AddForm) => void;
  /** The start choices belong to a single show; a checklist leaves them out. */
  withStart: boolean;
}

export function MediaOptions({ kind, form, onChange, withStart }: MediaOptionsProps) {
  const label = kind === 'channel' ? 'New videos go to' : 'New episodes go to';
  return (
    <div className="lh-sub-group" data-testid={`add-options-${kind}`}>
      <div className="lh-sub-row">
        <span className="lh-kick">{label}</span>
        <div className="lh-seg" role="group" aria-label={label}>
          {arrivalOptions(kind).map((o) => (
            <button key={o.value} type="button" className="lh-sb" aria-pressed={form.arrival === o.value} onClick={() => onChange({ ...form, arrival: o.value })}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      {kind === 'show' && withStart ? (
        <div className="lh-ad-checks">
          <span className="lh-kick">To start</span>
          <Check
            checked={form.latest}
            onChange={() => onChange(toggleStart(form, 'latest'))}
            title="Put the latest episode in Up next"
            hint="Only the newest one, so you can begin now."
          />
          <Check
            checked={form.serial}
            onChange={() => onChange(toggleStart(form, 'serial'))}
            title="It's a serial"
            hint="Start from episode 1 and play oldest first."
          />
        </div>
      ) : null}
    </div>
  );
}

interface CandidateRowProps {
  c: ResolveCandidate;
  index: number;
  checked: boolean;
  form: AddForm;
  folderTitle: string;
  onToggle: () => void;
}

/** One feed of a site with several: a checkbox, its kind and where it will go. */
export function CandidateRow({ c, index, checked, form, folderTitle, onToggle }: CandidateRowProps) {
  const following = c.subscribed_feed_id != null;
  return (
    <label className="lh-ad-row" data-checked={checked && !following}>
      <input type="checkbox" checked={checked && !following} disabled={following} onChange={onToggle} aria-label={c.title} />
      <Artwork c={c} index={index} size="sm" />
      <span className="lh-ad-row-text">
        <b className="lh-ad-title">{c.title}</b>
        <small>{following ? 'Already followed' : `${KIND_LABEL[c.kind]} → ${destinationText(c, form, folderTitle)}`}</small>
      </span>
      <KindChip kind={c.kind} feedUrl={c.feed_url} />
      {following ? <FollowingChip /> : null}
    </label>
  );
}
