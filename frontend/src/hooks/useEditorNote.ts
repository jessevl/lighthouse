/**
 * @file useEditorNote.ts
 * @description The cover's editor's note as the edition bound it, when the person sees Today's AI text; else null (the
 * cover is as it always was).
 * Used by: components/edition/templates/Cover, ContentsSheet.
 */
import type { EditionAiLine } from '@/lib/edition/types';
import { useAiShow } from '@/stores/ai';
import { useEditionStore } from '@/stores/edition';

/** The note when there is one to show, else null. */
export function useEditorNote(): { lines: EditionAiLine[]; model: string } | null {
  const show = useAiShow('today');
  const ai = useEditionStore((s) => s.binding?.ai);
  if (!show || !ai || ai.note.length === 0) return null;
  return { lines: ai.note, model: ai.model };
}
