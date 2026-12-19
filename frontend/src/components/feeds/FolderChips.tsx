/**
 * @file FolderChips.tsx
 * @description Folders as hue chips: a 12px swatch in the folder's hue and its name, one pressed, with a dashed "+ New folder" that turns into a small field.
 * Used by: SubscribeDialog, FeedPanel, FeedsView (Move to folder).
 */
import { useRef, useState } from 'react';
import { hueVar } from '@frameer/lib/hues';
import { useFolderHue } from '@/stores/hues';
import type { Category } from '@/types/api';
import './feeds.css';

/** The folder's hue as a swatch: fill with a stroke ring, following the theme. */
export function FolderSwatch({ id }: { id: string }) {
  const hue = useFolderHue(id);
  return <i aria-hidden="true" style={{ background: hueVar(hue, 'fill'), boxShadow: `inset 0 0 0 1.5px ${hueVar(hue, 'stroke')}` }} />;
}

function FolderChip({ category, pressed, small, onPick }: { category: Category; pressed: boolean; small?: boolean; onPick: () => void }) {
  return (
    <button type="button" className={`lh-hchip${small ? ' sm' : ''}`} aria-pressed={pressed} onClick={onPick}>
      <FolderSwatch id={category.id} />
      {category.title}
    </button>
  );
}

interface FolderChipsProps {
  categories: Category[];
  value: string | null;
  onChange: (categoryId: string | null) => void;
  /** Creates a folder; when given, the dashed "+ New folder" chip shows. Resolves with the new folder. */
  onCreate?: (title: string) => Promise<Category>;
  /** When there is no folder yet, show this name as the pressed default that will be created on first use (e.g. "Feeds"). */
  defaultNew?: string;
  small?: boolean;
  ariaLabel?: string;
}

export function FolderChips({ categories, value, onChange, onCreate, defaultNew, small, ariaLabel = 'Folder' }: FolderChipsProps) {
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const folders = categories;

  const create = async () => {
    const next = title.trim();
    if (!onCreate || busy.current) return;
    if (!next) {
      setCreating(false);
      return;
    }
    busy.current = true;
    try {
      const category = await onCreate(next);
      onChange(category.id);
      setCreating(false);
      setTitle('');
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the folder');
    } finally {
      busy.current = false;
    }
  };

  return (
    <>
      <div className="lh-chips" role="group" aria-label={ariaLabel}>
        {folders.length === 0 && defaultNew ? (
          <button type="button" className={`lh-hchip${small ? ' sm' : ''}`} aria-pressed={value === null} onClick={() => onChange(null)}>
            {defaultNew}
          </button>
        ) : null}
        {folders.map((category) => (
          <FolderChip key={category.id} category={category} pressed={category.id === value} small={small} onPick={() => onChange(category.id)} />
        ))}
        {onCreate && !creating ? (
          <button type="button" className={`lh-hchip dashed${small ? ' sm' : ''}`} onClick={() => setCreating(true)}>
            + New folder
          </button>
        ) : null}
        {onCreate && creating ? (
          <input
            autoFocus
            className="lh-hchip-input"
            aria-label="New folder name"
            placeholder="Folder name"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => void create()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void create();
              } else if (event.key === 'Escape') {
                event.stopPropagation();
                setTitle('');
                setCreating(false);
              }
            }}
          />
        ) : null}
      </div>
      {error ? <p className="lh-sub-err" role="alert">{error}</p> : null}
    </>
  );
}
