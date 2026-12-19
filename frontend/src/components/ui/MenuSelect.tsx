/**
 * @file MenuSelect.tsx
 * @description A choice of one among a few, drawn as the app's own control: a button with the current label and a chevron that opens the app's Menu with the options ticked (never a native select, whose list the app cannot style, notably in e-ink). Keyboard and focus follow Menu.
 * Used by: MuteRuleDialog.
 */
import { useRef, useState } from 'react';
import { Menu, type MenuNode } from './Menu';

export interface MenuSelectOption<T extends string> {
  value: T;
  label: string;
}

interface MenuSelectProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<MenuSelectOption<T>>;
  onChange: (value: T) => void;
  className?: string;
}

export function MenuSelect<T extends string>({ label, value, options, onChange, className }: MenuSelectProps<T>) {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number; opener: HTMLButtonElement | null } | null>(null);
  const current = options.find((o) => o.value === value);
  const nodes: MenuNode[] = options.map((o) => ({ type: 'item', id: `opt-${o.value}`, label: o.label, checked: o.value === value, onSelect: () => onChange(o.value) }));
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`lh-menuselect${className ? ` ${className}` : ''}`}
        aria-label={`${label}: ${current?.label ?? ''}`}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={() => {
          if (at) return setAt(null);
          const rect = button.current?.getBoundingClientRect();
          if (rect) setAt({ x: rect.left, y: rect.bottom + 4, opener: button.current });
        }}
      >
        <span>{current?.label ?? ''}</span>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {at ? <Menu nodes={nodes} ariaLabel={label} x={at.x} y={at.y} restoreFocus={at.opener} toggleAnchor={at.opener} onClose={() => setAt(null)} /> : null}
    </>
  );
}
