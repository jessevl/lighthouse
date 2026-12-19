/**
 * @file mute-rules.ts
 * @description Mute rules on the client: the pure helpers (words a title offers for a rule, a rule's plain-language line, the regex check) and the one action that saves a rule and offers Undo ("Hid 14 stories"). The server does the matching (backend/internal/feeds/mutes.go); the client only lists, saves and deletes.
 * Used by: MuteRuleDialog, the Settings Filters rows, EntryContextMenu.
 */
import { api } from '@/api/client';
import { useEntriesStore } from '@/stores/entries';
import { useFeedsStore } from '@/stores/feeds';
import { toastUndo } from '@/stores/toasts';
import type { MuteRule, MuteRuleDraft } from '@/types/api';

const SKIP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'will', 'has', 'have', 'not', 'but', 'you', 'your', 'how', 'why', 'what', 'who', 'its', 'into', 'about', 'more', 'than', 'can', 'new']);

/** The words of a title worth muting: at least three letters, no filler, no repeats, at most `max`, in title order. */
export function suggestWords(title: string, max = 6): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of title.split(/[^\p{L}\p{N}'’-]+/u)) {
    const word = raw.replace(/^['’-]+|['’-]+$/g, '');
    const key = word.toLowerCase();
    if (word.length < 3 || SKIP.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(word);
    if (out.length >= max) break;
  }
  return out;
}

/** True when `pattern` is a /regex/ that does not compile (the server uses RE2; this catches the plain typos). */
export function isBrokenRegex(pattern: string): boolean {
  const p = pattern.trim();
  if (p.length < 3 || !p.startsWith('/') || !p.endsWith('/')) return false;
  try {
    new RegExp(p.slice(1, -1));
    return false;
  } catch {
    return true;
  }
}

/** "Hide · title · all feeds" style line for a saved rule; `scopeName` is the folder or feed title. */
export function ruleSummary(rule: MuteRule, scopeName?: string): string {
  if (rule.scope === 'channels') return 'Leaves out videos on title · All channels';
  const where = rule.scope === 'all' ? 'All feeds' : scopeName ?? (rule.scope === 'folder' ? 'A folder' : 'A feed');
  return `${rule.action === 'hide' ? 'Hides' : 'Marks read'} on ${rule.match === 'text' ? 'title and text' : 'title'} · ${where}`;
}

/** "Hid 14 stories" / "Marked 3 stories read" / "Muted 'ai'" when nothing was unread. */
export function muteMessage(rule: Pick<MuteRule, 'pattern' | 'action'>, count: number): string {
  if (count === 0) return `Saved the filter ${rule.pattern}. Nothing unread matched`;
  const noun = count === 1 ? 'story' : 'stories';
  return rule.action === 'hide' ? `Hid ${count} ${noun}` : `Marked ${count} ${noun} read`;
}

/** Saves a rule, refreshes the list and counts, and offers Undo (delete the rule, put the stories back). */
export async function saveMuteRule(draft: MuteRuleDraft): Promise<MuteRule> {
  const res = await api.createMuteRule(draft);
  const refresh = () => {
    void useEntriesStore.getState().fetchEntries(true);
    void useFeedsStore.getState().fetchCounters();
  };
  refresh();
  toastUndo(muteMessage(res.rule, res.count), () => {
    void (async () => {
      await api.deleteMuteRule(res.rule.id).catch(() => undefined);
      if (res.entry_ids.length > 0) await api.updateEntries({ entry_ids: res.entry_ids, status: 'unread' }).catch(() => undefined);
      refresh();
      window.dispatchEvent(new CustomEvent(MUTE_RULES_CHANGED));
    })();
  });
  window.dispatchEvent(new CustomEvent(MUTE_RULES_CHANGED));
  return res.rule;
}

/** "Left out 3 videos" / "Saved the filter x. No video in New matched". */
export function videoMuteMessage(pattern: string, count: number): string {
  if (count === 0) return `Fewer videos like "${pattern}". None in New matched`;
  return `Left out ${count} ${count === 1 ? 'video' : 'videos'} with "${pattern}"`;
}

/** Saves a title rule for one channel or all channels. Matching videos in New are left out (Skip); Undo deletes the rule and puts them back. */
export async function saveVideoMute(pattern: string, channelId: string | null, onChanged: () => void): Promise<MuteRule> {
  const res = await api.createMuteRule({ pattern, scope: channelId ? 'feed' : 'channels', scope_id: channelId ?? '', match: 'title', action: 'hide' });
  onChanged();
  toastUndo(videoMuteMessage(pattern, res.count), () => {
    void (async () => {
      await api.deleteMuteRule(res.rule.id).catch(() => undefined);
      if (res.entry_ids.length > 0) await api.setMediaStateBulk(res.entry_ids, 'new').catch(() => undefined);
      onChanged();
      window.dispatchEvent(new CustomEvent(MUTE_RULES_CHANGED));
    })();
  });
  window.dispatchEvent(new CustomEvent(MUTE_RULES_CHANGED));
  return res.rule;
}

/** Fired after a rule is saved or undone, so an open Filters list reloads. */
export const MUTE_RULES_CHANGED = 'lh:mute-rules-changed';
