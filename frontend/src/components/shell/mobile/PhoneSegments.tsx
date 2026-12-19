/**
 * @file PhoneSegments.tsx
 * @description The segmented row that stands in for the pane on a phone: Up next · New · Shows in Listen, New · Later · Channels in Watch. A track in paper-3 with the chosen segment lifted in paper. Tabs pattern: one tab stop, ← and → move and choose. E-ink: an outline, the chosen segment in ink (phone-chrome.css .lh-psegs).
 * Used by: components/listen/ViewFrame (and Watch, to mirror).
 */
import { useRef, type KeyboardEvent } from 'react';

export interface PhoneSegment<T extends string> {
  value: T;
  label: string;
}

interface PhoneSegmentsProps<T extends string> {
  value: T;
  segments: ReadonlyArray<PhoneSegment<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
}

export function PhoneSegments<T extends string>({ value, segments, onChange, ariaLabel }: PhoneSegmentsProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + segments.length) % segments.length;
    onChange(segments[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div className="lh-psegs" role="tablist" aria-label={ariaLabel} data-testid="phone-segments">
      {segments.map((segment, index) => {
        const on = segment.value === value;
        return (
          <button
            key={segment.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            data-on={on ? 'true' : undefined}
            onClick={() => onChange(segment.value)}
            onKeyDown={(e) => onKeyDown(e, index)}
          >
            {segment.label}
          </button>
        );
      })}
    </div>
  );
}
