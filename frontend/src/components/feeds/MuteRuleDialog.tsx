/**
 * @file MuteRuleDialog.tsx
 * @description The Mute dialog: a word, phrase or /regex/; where it applies (every article feed, a folder or one feed); what it reads (title, or title and text); and what it does (Hide or Mark read). Opened from a story's menu with a word from the title (or the selected text) filled in, and from Settings, Filters with an empty field. Saving applies the rule to unread stories at once and offers Undo (lib/mute-rules). On a phone the Modal is a bottom sheet.
 * Used by: MenusHost (state in stores/menus: muteDraft).
 */
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { Modal, ModalFooter } from '@frameer/components';
import { isBrokenRegex, saveMuteRule, saveVideoMute, suggestWords } from '@/lib/mute-rules';
import { useWatchNew } from '@/components/watch/watch-new';
import { useMediaStore } from '@/stores/media';
import { useFeedsStore } from '@/stores/feeds';
import { MenuSelect } from '@/components/ui/MenuSelect';
import { useMenusStore, type MuteDraft } from '@/stores/menus';
import type { MuteRule } from '@/types/api';
import './mute.css';

function MuteForm({ draft, onClose }: { draft: MuteDraft; onClose: () => void }) {
  const feeds = useFeedsStore((s) => s.feeds);
  const categories = useFeedsStore((s) => s.categories);
  const articleFeeds = feeds.filter((f) => (f.kind ?? 'articles') === 'articles');
  const feed = articleFeeds.find((f) => f.id === draft.feedId);
  const [pattern, setPattern] = useState(draft.pattern ?? '');
  const [scope, setScope] = useState<MuteRule['scope']>(draft.scope === 'feed' && feed ? 'feed' : 'all');
  const [scopeId, setScopeId] = useState(feed?.id ?? '');
  const [match, setMatch] = useState<MuteRule['match']>('title');
  const [action, setAction] = useState<MuteRule['action']>('hide');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const words = suggestWords(draft.title ?? '');
  const target = scope === 'all' ? '' : scope === 'feed' ? scopeId || articleFeeds[0]?.id || '' : scopeId || categories[0]?.id || '';
  const broken = isBrokenRegex(pattern);
  const ready = pattern.trim() !== '' && !broken && (scope === 'all' || target !== '');

  const submit = async () => {
    if (!ready) return;
    // The pending state is committed before the request and the store update start: the button answers at once.
    flushSync(() => {
      setBusy(true);
      setError('');
    });
    try {
      await saveMuteRule({ pattern: pattern.trim(), scope, scope_id: target, match, action });
      onClose();
    } catch {
      setError('Could not save the filter. Check the pattern and try again');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Mute"
      size="sm"
      footer={<ModalFooter onCancel={onClose} isSubmitting={busy} submitLabel={action === 'hide' ? 'Hide stories' : 'Mark them read'} submitDisabled={!ready} onSubmit={() => void submit()} />}
    >
      <div className="mute-form" data-testid="mute-dialog">
        <label className="mute-field">
          <span>Word, phrase or /regex/</span>
          <input
            autoFocus
            type="text"
            value={pattern}
            aria-invalid={broken}
            onChange={(e) => setPattern(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
          />
        </label>
        {broken ? <p className="mute-note mute-note-error" role="alert">That regular expression is not valid.</p> : null}
        {words.length > 0 ? (
          <div className="mute-words" role="group" aria-label="Words from the title">
            {words.map((w) => (
              <button key={w} type="button" className="mute-chip" aria-pressed={pattern === w} onClick={() => setPattern(w)}>{w}</button>
            ))}
          </div>
        ) : null}
        <label className="mute-field">
          <span>Where</span>
          <MenuSelect label="Where" value={scope} onChange={(v) => { setScope(v); setScopeId(''); }} options={[{ value: 'all', label: 'All article feeds' }, { value: 'folder', label: 'One folder' }, { value: 'feed', label: 'One feed' }]} />
        </label>
        {scope === 'folder' ? (
          <MenuSelect label="Folder" value={target} onChange={setScopeId} options={categories.map((c) => ({ value: String(c.id), label: c.title }))} />
        ) : null}
        {scope === 'feed' ? (
          <MenuSelect label="Feed" value={target} onChange={setScopeId} options={articleFeeds.map((f) => ({ value: String(f.id), label: f.title }))} />
        ) : null}
        <label className="mute-field">
          <span>Looks at</span>
          <MenuSelect label="Looks at" value={match} onChange={setMatch} options={[{ value: 'title', label: 'Title' }, { value: 'text', label: 'Title and text' }]} />
        </label>
        <label className="mute-field">
          <span>Then</span>
          <MenuSelect label="Then" value={action} onChange={setAction} options={[{ value: 'hide', label: 'Hide the story' }, { value: 'read', label: 'Mark it read' }]} />
        </label>
        <p className="mute-note">Applies to new stories and to what is unread now. Read later stays untouched. You can undo it right after.</p>
        {error ? <p className="mute-note mute-note-error" role="alert">{error}</p> : null}
      </div>
    </Modal>
  );
}

/** Fewer like this, from a video tile: a word or phrase of the title, for this channel or for all channels. */
function VideoMuteForm({ draft, onClose }: { draft: MuteDraft; onClose: () => void }) {
  const channel = useFeedsStore((s) => s.feeds.find((f) => f.id === draft.feedId));
  const [pattern, setPattern] = useState(draft.pattern ?? '');
  const [here, setHere] = useState(!!channel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const words = suggestWords(draft.title ?? '', 8);
  const broken = isBrokenRegex(pattern);
  const ready = pattern.trim() !== '' && !broken;
  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      await saveVideoMute(pattern.trim(), here && channel ? channel.id : null, () => {
        void useWatchNew.getState().load();
        void useMediaStore.getState().refreshSummary();
      });
      onClose();
    } catch {
      setError('Could not save that. Check the word and try again');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Fewer videos like this"
      size="sm"
      footer={<ModalFooter onCancel={onClose} isSubmitting={busy} submitLabel="Leave them out" submitDisabled={!ready} onSubmit={() => void submit()} />}
    >
      <div className="mute-form" data-testid="video-mute-dialog">
        <label className="mute-field">
          <span>Word or phrase in the title</span>
          <input autoFocus type="text" value={pattern} aria-invalid={broken} onChange={(e) => setPattern(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
        </label>
        {words.length > 0 ? (
          <div className="mute-words" role="group" aria-label="Words from the title">
            {words.map((w) => (
              <button key={w} type="button" className="mute-chip" aria-pressed={pattern === w} onClick={() => setPattern(w)}>{w}</button>
            ))}
          </div>
        ) : null}
        <div className="mute-words" role="group" aria-label="Where">
          {channel ? (
            <button type="button" className="mute-chip" aria-pressed={here} onClick={() => setHere(true)}>{channel.title}</button>
          ) : null}
          <button type="button" className="mute-chip" aria-pressed={!here || !channel} onClick={() => setHere(false)}>All channels</button>
        </div>
        <p className="mute-note">New videos with it are left out, and so are the ones in New now. Undo is offered right after; the rule is listed in Settings, Filters.</p>
        {error ? <p className="mute-note mute-note-error" role="alert">{error}</p> : null}
      </div>
    </Modal>
  );
}

export function MuteRuleDialog() {
  const draft = useMenusStore((s) => s.muteDraft);
  if (!draft) return null;
  if (draft.videos) return <VideoMuteForm draft={draft} onClose={() => useMenusStore.getState().requestMute(null)} />;
  return <MuteForm draft={draft} onClose={() => useMenusStore.getState().requestMute(null)} />;
}
