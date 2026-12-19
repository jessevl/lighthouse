/**
 * @file CompassSection.tsx
 * @description Settings › Compass, on Frameer's settings kit. For admins: one card with Compass's state (Connected, Not answering, Not set up; its text model and where it runs as the line) and Test, and the address and token (a row that opens in place, with Test and Save; filled and locked when the server's environment sets them, as under Yard), the answer of a test under it; the features, a switch for each the server offers (Today's editor's note only while it does); and AI use, what Lighthouse asked of Compass (CompassUsage). For everyone: the kinds of AI text they see, whether stories told by several sources fold into one row (this device), and the languages they read (a story in another language offers a translation into the first). Without Compass Lighthouse works the same, except that nothing reads stories aloud.
 * Used by: SettingsPage (Compass).
 */
import { useEffect, useId, useState, type FormEvent } from 'react';
import { StatusWord } from '@frameer/components/ui/StatusWord';
import { FIELD, Group, Note, ROW_BUTTON, Row, SAVE_BUTTON, SelectRow, SwitchRow } from '@frameer/settings';
import type { LineName } from '@frameer/icons/LineIcon';
import { api } from '@/api/client';
// Lighthouse's own line drawings, which the kit's rows draw by name.
import '@/icons/lighthouseLine';
import { useIsAdmin } from '@/stores/auth';
import { useAiStore } from '@/stores/ai';
import { everySourceShown, showEverySource, ALSO_FOLD_CHANGED } from '@/lib/also-fold';
import { LANGUAGE_NAMES } from '@/lib/story-lang';
import type { AiFeature, AiStatus, AiTestResult } from '@/types/api';
import { useServerSettings } from '../useServerSettings';
import { useUnsavedText } from '../unsavedText';
import { CompassUsage } from './CompassUsage';

const FEATURES: { id: AiFeature; label: string; hint: string; line: LineName }[] = [
  { id: 'summary', label: 'Summaries of long reads', hint: 'Three points at the top of the story', line: 'longread' },
  { id: 'today', label: "Today's editor's note", hint: 'A short note on the cover about what matters today', line: 'edition' },
  { id: 'digest', label: 'While you were away', hint: 'A digest after three days or more', line: 'briefing' },
  { id: 'translate', label: 'Translate', hint: 'Stories in a language you do not read', line: 'globe' },
  { id: 'voice', label: 'Computer voice', hint: 'Listen to English stories', line: 'speech' },
  { id: 'related', label: 'One story, every source', hint: 'Fold the same news from several feeds', line: 'lead' },
];

/** A feature the server offers: Today's editor's note shows only when the server lists it in `show`. */
const offered = (show: Record<string, boolean> | undefined) => (f: { id: string }) => f.id !== 'today' || (show !== undefined && 'today' in show);

const HIDEABLE: { id: 'summary' | 'today' | 'digest'; label: string; line: LineName }[] = [
  { id: 'summary', label: 'AI summaries', line: 'longread' },
  { id: 'today', label: "Today's editor's note", line: 'edition' },
  { id: 'digest', label: 'While you were away', line: 'briefing' },
];

function useFoldShown(): [boolean, (v: boolean) => void] {
  const [shown, setShown] = useState(everySourceShown);
  useEffect(() => {
    const sync = () => setShown(everySourceShown());
    window.addEventListener(ALSO_FOLD_CHANGED, sync);
    return () => window.removeEventListener(ALSO_FOLD_CHANGED, sync);
  }, []);
  return [shown, showEverySource];
}

function Field({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[12.5px] font-medium text-[var(--ink-2)]">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

function StateWord({ status }: { status: AiStatus | null }) {
  if (!status?.configured) return <StatusWord tone="quiet">Not set up</StatusWord>;
  return status.models.text ? <StatusWord tone="ok">Connected</StatusWord> : <StatusWord tone="bad">Not answering</StatusWord>;
}

const where = (device: string | undefined) => (device === 'cuda' ? 'a graphics card' : 'the processor');

/** The address and token: a row that opens in place to the two fields, Test and Save (or, locked by the environment, a row that says so). */
function Address({ status, onTest, testing }: { status: AiStatus | null; onTest: (typed?: { url: string; token: string }) => void; testing: boolean }) {
  const admin = status?.admin;
  const [open, setOpen] = useState(!status?.configured && admin?.managed !== true);
  const [url, setUrl] = useState(admin?.url ?? '');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = admin?.url ? admin.url.replace(/^https?:\/\//, '') : 'Not set';
  useUnsavedText('compass-address', open && (url.trim() !== (admin?.url ?? '') || token !== ''));
  if (admin?.managed) return <Row line="server" label="Address" hint="Set by the server, with its token" value={shown} testId="compass-url-locked" />;
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const patch: Record<string, unknown> = { 'compass.url': url.trim() };
      if (token.trim()) patch['compass.token'] = token.trim();
      await api.updateSettings(patch);
      setToken('');
      setOpen(false);
      onTest();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row line="server" label="Address" hint={admin?.token_set ? 'Token saved' : 'And its token'} value={shown} open={open} onOpenChange={setOpen} testId="compass-address">
      <form className="space-y-2.5" aria-label="Compass address" onSubmit={(e) => void save(e)}>
        <Field label="Address">{(id) => <input id={id} type="url" className={FIELD} placeholder="http://compass:8040" value={url} onChange={(e) => setUrl(e.target.value)} data-testid="compass-url" />}</Field>
        <Field label="Token">{(id) => <input id={id} type="password" autoComplete="off" className={FIELD} placeholder={admin?.token_set ? 'Kept' : 'From compass token add lighthouse'} value={token} onChange={(e) => setToken(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2">
          <button type="button" className={ROW_BUTTON} disabled={busy || testing || url.trim() === ''} onClick={() => onTest({ url: url.trim(), token })}>
            Test
          </button>
          <button type="submit" className={SAVE_BUTTON} disabled={busy || url.trim() === '' || (url.trim() === (admin?.url ?? '') && token === '')}>
            Save
          </button>
        </div>
      </form>
    </Row>
  );
}

function AdminPart() {
  const status = useAiStore((s) => s.status);
  const server = useServerSettings(() => void useAiStore.getState().load(true));
  const [tested, setTested] = useState<AiTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const admin = status?.admin;

  const test = async (typed?: { url: string; token: string }) => {
    setTesting(true);
    try {
      setTested(await api.testAi(admin?.managed ? {} : (typed ?? {})));
      void useAiStore.getState().load(true);
    } catch {
      setTested({ ok: false, message: 'No answer from the server' });
    } finally {
      setTesting(false);
    }
  };
  const testWords = tested
    ? tested.ok
      ? `Answers · Compass ${tested.version ?? ''} on ${where(tested.device)}${tested.models?.text ? ` · ${tested.models.text}` : ''}${tested.loading ? ' · still loading models' : ''}`
      : (tested.message ?? 'Does not answer')
    : null;

  return (
    <>
      <Group label="Compass" foot={testWords ? <Note role={tested?.ok ? 'status' : 'alert'} testId="compass-test-result">{testWords}</Note> : undefined}>
        <Row
          line="sparkle"
          label="Compass"
          hint={status?.models.text ? `${status.models.text} on ${where(status.device)}` : 'The AI on your server; nothing leaves it'}
          control={
            <span className="flex flex-none items-center gap-3">
              <span className="text-[13px] text-[var(--ink-2)]" data-testid="compass-state">
                <StateWord status={status} />
              </span>
              {status?.configured ? (
                <button type="button" className={ROW_BUTTON} disabled={testing} onClick={() => void test()} data-testid="compass-test">
                  {testing ? 'Testing…' : 'Test'}
                </button>
              ) : null}
            </span>
          }
          testId="compass-status"
        />
        {status ? <Address key={`${admin?.url ?? ''}:${admin?.managed ?? false}`} status={status} onTest={(typed) => void test(typed)} testing={testing} /> : null}
      </Group>
      {status?.configured ? (
        <Group title="Features" foot="Switched off here, a feature is off for everyone.">
          {FEATURES.filter(offered(status.show)).map((f) => (
            <SwitchRow
              key={f.id}
              line={f.line}
              label={f.label}
              hint={f.hint}
              on={server.get<boolean>(`compass.${f.id}`, admin?.switches[f.id] ?? true) !== false}
              onChange={(v) => server.set(`compass.${f.id}`, v, true)}
              testId={`compass-feature-${f.id}`}
            />
          ))}
        </Group>
      ) : null}
      {status?.configured ? <CompassUsage /> : null}
    </>
  );
}

export default function CompassSection() {
  const isAdmin = useIsAdmin();
  const status = useAiStore((s) => s.status);
  const [foldShown, setFoldShown] = useFoldShown();
  useEffect(() => {
    void useAiStore.getState().load(true);
  }, []);
  const hidden = status?.hidden ?? [];
  const langs = status?.languages ?? ['en'];
  const toggleLang = (code: string, on: boolean) => {
    const next = on ? [...langs, code] : langs.filter((l) => l !== code);
    if (next.length > 0) void useAiStore.getState().setLanguages(next);
  };
  const makeFirst = (code: string) => void useAiStore.getState().setLanguages([code, ...langs.filter((l) => l !== code)]);

  return (
    <>
      {isAdmin ? <AdminPart /> : null}
      <Group title="What you see" foot="Your choice, on all your devices; one row per story is this device’s.">
        {HIDEABLE.filter(offered(status?.show)).map((h) => (
          <SwitchRow key={h.id} line={h.line} label={h.label} on={!hidden.includes(h.id)} onChange={(v) => void useAiStore.getState().setHidden(h.id, !v)} />
        ))}
        <SwitchRow line="lead" label="One row per story" hint="Also in NOS, BBC" on={!foldShown} onChange={(v) => setFoldShown(!v)} />
      </Group>
      <Group title="Languages you read" foot="A story in another language offers a translation into the first.">
        {Object.entries(LANGUAGE_NAMES).map(([code, name]) => (
          <SwitchRow key={code} line="globe" label={name} hint={langs[0] === code ? 'Translations go here' : undefined} on={langs.includes(code)} disabled={langs.length === 1 && langs.includes(code)} onChange={(on) => toggleLang(code, on)} testId={`lang-${code}`} />
        ))}
        {langs.length > 1 ? (
          <SelectRow line="globe" label="Translate into" options={langs.map((code) => ({ value: code, label: LANGUAGE_NAMES[code] ?? code }))} value={langs[0]} onChange={makeFirst} />
        ) : null}
      </Group>
    </>
  );
}
