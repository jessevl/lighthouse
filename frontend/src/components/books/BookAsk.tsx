/**
 * @file BookAsk.tsx
 * @description <BookAskHost /> (mounted once by BooksView) draws the question askName() / askConfirm() (bookAsk.ts) put: a popover at the pointer on desktop, a bottom sheet on the phone.
 * Enter saves, Esc or a click outside cancels (the promise resolves to null / false), focus returns to where it was.
 * Used by: BooksView.
 */
import { useEffect, useRef, useState } from 'react';
import { useIsMobile } from '@frameer/shell/useShellMode';
import { PhoneSheet } from '@/components/shell/mobile/PhoneSheet';
import { lastPointer, registerAskHost, type Ask } from './bookAsk';
import './books.css';

function ChoiceBody({ ask, done }: { ask: Extract<Ask, { kind: 'choice' }>; done: (value: string | null) => void }) {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { firstRef.current?.focus(); }, []);
  return (
    <div className="bk-ask" onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); done(null); } }}>
      <p className="bk-ask-title">{ask.title}</p>
      <div className="bk-ask-row">
        <button ref={firstRef} type="button" className="lh-tool sm bk-ask-go" onClick={() => done('first')}>{ask.first}</button>
        <button type="button" className="lh-tool sm" onClick={() => done('second')}>{ask.second}</button>
      </div>
    </div>
  );
}

function FormBody({ ask, done }: { ask: Exclude<Ask, { kind: 'choice' }>; done: (value: string | boolean | null) => void }) {
  const [value, setValue] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { (ask.kind === 'name' ? ref.current : confirmRef.current)?.focus(); }, [ask.kind]);
  const submit = () => {
    if (ask.kind === 'confirm') return done(true);
    const name = value.trim();
    done(name || null);
  };
  return (
    <form
      className="bk-ask"
      onSubmit={(event) => { event.preventDefault(); submit(); }}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); done(ask.kind === 'name' ? null : false); } }}
    >
      <p className="bk-ask-title">{ask.title}</p>
      {ask.kind === 'name' ? (
        <input
          ref={ref}
          type="text"
          value={value}
          maxLength={80}
          aria-label={ask.label}
          placeholder="Collection name"
          autoComplete="off"
          onChange={(event) => setValue(event.target.value)}
        />
      ) : null}
      <div className="bk-ask-row">
        <button type="button" className="lh-tool sm" onClick={() => done(ask.kind === 'name' ? null : false)}>Cancel</button>
        <button
          ref={confirmRef}
          type="submit"
          className="lh-tool sm bk-ask-go"
          data-danger={ask.kind === 'confirm' ? 'true' : undefined}
          disabled={ask.kind === 'name' && !value.trim()}
        >
          {ask.save}
        </button>
      </div>
    </form>
  );
}

function AskBody({ ask, done }: { ask: Ask; done: (value: string | boolean | null) => void }) {
  return ask.kind === 'choice' ? <ChoiceBody ask={ask} done={done} /> : <FormBody ask={ask} done={done} />;
}

export function BookAskHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [at, setAt] = useState(lastPointer());
  const isMobile = useIsMobile();
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    registerAskHost((next) => {
      if (next) { setAt(lastPointer()); returnTo.current = document.activeElement as HTMLElement | null; }
      setAsk(next);
    });
    return () => registerAskHost(null);
  }, []);
  const close = (value: string | boolean | null) => {
    const current = ask;
    setAsk(null);
    if (current?.kind === 'name') current.resolve(value as string | null);
    else if (current?.kind === 'choice') current.resolve(value === 'first' || value === 'second' ? value : null);
    else if (current) current.resolve(value === true);
    window.setTimeout(() => returnTo.current?.isConnected && returnTo.current.focus(), 0);
  };
  if (!ask) return null;
  if (isMobile) {
    return (
      <PhoneSheet open onClose={() => close(ask.kind === 'confirm' ? false : null)} label={ask.label}>
        <div className="bk-ask-sheet" data-testid="book-ask"><AskBody ask={ask} done={close} /></div>
      </PhoneSheet>
    );
  }
  const width = 280;
  // A drop has no menu item to sit beside: the card goes to the middle of the stage, never over the pane.
  const wantsStage = ask.kind === 'choice' && ask.stage;
  const stage = wantsStage ? (document.querySelector('.bk-scroll')?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight)) : undefined;
  const left = stage ? Math.round(stage.left + (stage.width - width) / 2) : Math.max(8, Math.min(at.x - 24, window.innerWidth - width - 8));
  const top = stage ? Math.round(stage.top + Math.min(stage.height / 3, 240)) : Math.max(8, Math.min(at.y + 8, window.innerHeight - 160));
  return (
    <>
      <div className="bk-ask-scrim" onPointerDown={() => close(ask.kind === 'confirm' ? false : null)} />
      <div className="bk-ask-pop" role="dialog" aria-label={ask.label} data-testid="book-ask" style={{ left, top, width }}>
        <AskBody ask={ask} done={close} />
      </div>
    </>
  );
}
