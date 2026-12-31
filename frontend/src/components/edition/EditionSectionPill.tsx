/**
 * @file EditionSectionPill.tsx
 * @description The section pill ("● Tech news 2/3 ▾") wired to the edition: where the reader is, the menu's open state (`useEditionMenuStore`) and the jump. The phone has Contents instead (ContentsSheet).
 * Used by: EditionBar.
 */
import { useEditionStore } from '@/stores/edition';
import { useEditionMenuStore } from '@/stores/editionMenu';
import { SectionMenu, useEditionWhere } from './SectionMenu';

export function EditionSectionPill() {
  const where = useEditionWhere();
  const open = useEditionMenuStore((s) => s.open);
  const setOpen = useEditionMenuStore((s) => s.setOpen);
  const pick = (id: string) => {
    const edition = useEditionStore.getState();
    if (id === 'cover') edition.home();
    else if (id === 'end') edition.end();
    else edition.jumpSection(id);
  };
  return (
    <SectionMenu
      places={where.places}
      current={where.currentId}
      label={where.label}
      progress={where.progress}
      tone={where.tone}
      open={open}
      onOpenChange={setOpen}
      onPick={pick}
    />
  );
}
