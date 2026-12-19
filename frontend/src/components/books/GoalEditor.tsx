/**
 * @file GoalEditor.tsx
 * @description The yearly goal's editor: a small popover under the goal pill (paper card, the float shadow, Save and Cancel pills). Pressing Enter saves, Escape or a press outside cancels.
 * Used by: ReadingPills.
 */
import { useEffect, useRef, useState } from 'react';
import './books.css';

interface GoalEditorProps {
  goal: number;
  onSetGoal: (n: number) => void;
  onClose: () => void;
}

export function GoalEditor({ goal, onSetGoal, onClose }: GoalEditorProps) {
  const [draft, setDraft] = useState(String(goal || 12));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.select(), 50);
    return () => clearTimeout(t);
  }, []);

  const commit = () => {
    const n = Number.parseInt(draft, 10);
    if (Number.isFinite(n) && n > 0) onSetGoal(n);
    onClose();
  };

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div role="dialog" aria-label="Yearly goal" className="bk-goalpop lh-fade-in">
        <label className="bk-kick" htmlFor="bk-goal-input">
          Books per year
        </label>
        <input
          id="bk-goal-input"
          ref={inputRef}
          type="number"
          min={1}
          max={999}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
        />
        <div className="row">
          <button type="button" className="bk-cta sm" onClick={commit}>
            Save
          </button>
          <button type="button" className="lh-tool sm" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </>
  );
}
