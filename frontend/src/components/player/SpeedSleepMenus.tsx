/**
 * @file SpeedSleepMenus.tsx
 * @description What the speed and sleep pills open. Speed: the presets 0.8 to 3×, a fine stepper (0.05), "for this show" or "for everything" (an episode only), and the two sound options (trim silence, voice boost). Sleep: 5, 10, 15, 30, 45 or 60 minutes, end of chapter, end of episode, off. One tap on a preset or a sleep choice applies it and closes the menu; the stepper stays open.
 * Used by: parts (RatePill, SleepPill).
 */
import { useId, useState } from 'react';
import { Switch } from '@/components/settings/ui';
import { LineIcon } from '@/icons/LineIcon';
import { setRate, setSleep, usePlayerChapters, usePlayerRules, usePlayerState } from '@/lib/player/api';
import { setShowSound } from '@/lib/player/sound';
import { activeSleepChoice, SLEEP_MINUTES, type SleepChoice } from '@/lib/player/sleep';
import { savedText } from '@/lib/player/silence';
import { useSoundStore } from '@/lib/player/soundStore';
import { presetOf, rateText, SPEED_MAX, SPEED_MIN, SPEED_PRESETS, stepSpeed } from '@/lib/player/speed';
import { useSettingsStore } from '@/stores/settings';

/** A sound option as a row with a switch: the state reads at a glance (track and knob), by Tab and Space, and the whole row is the target for a tap. */
function SoundSwitch({ label, hint, on, testId, onChange }: { label: string; hint: string; on: boolean; testId: string; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div
      className="lh-pmenu-row lh-pmenu-switchrow"
      data-testid={`${testId}-row`}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('button')) onChange(!on);
      }}
    >
      <span className="lh-pmenu-switchtext">
        <span id={id}>{label}</span>
        <span className="lh-pmenu-note">{hint}</span>
      </span>
      <Switch checked={on} onChange={onChange} labelledBy={id} testId={testId} />
    </div>
  );
}

export function SpeedPanel({ close }: { close: () => void }) {
  const player = usePlayerState();
  const rules = usePlayerRules();
  const defaultTrim = useSettingsStore((s) => s.trimSilence);
  const defaultBoost = useSettingsStore((s) => s.voiceBoost);
  const sound = useSoundStore();
  const [scope, setScope] = useState<'show' | 'all'>('show');
  const episode = player.kind === 'episode';
  const picked = presetOf(player.rate);
  const trim = (rules?.trim_silence ?? '') === '' ? defaultTrim : rules?.trim_silence === 'on';
  const boost = (rules?.voice_boost ?? '') === '' ? defaultBoost : rules?.voice_boost === 'on';
  return (
    <div className="lh-pmenu-body">
      <div className="lh-pmenu-head">
        <span className="lh-pmenu-title">Speed</span>
        <span className="lh-pmenu-value" data-testid="speed-value">{rateText(player.rate)}</span>
      </div>
      <div className="lh-pmenu-grid" role="group" aria-label="Speed presets">
        {SPEED_PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            className="lh-pchip"
            aria-pressed={picked === p}
            data-testid={`speed-${p}`}
            onClick={() => {
              setRate(p, scope);
              close();
            }}
          >
            {rateText(p)}
          </button>
        ))}
      </div>
      <div className="lh-pmenu-step">
        <button type="button" className="lh-pchip lh-pchip-icon" aria-label="Slower by 0.05" disabled={player.rate <= SPEED_MIN} onClick={() => setRate(stepSpeed(player.rate, -1), scope)}>
          <LineIcon name="minus" size={16} inherit />
        </button>
        <span className="lh-pmenu-note">Fine steps of 0.05×</span>
        <button type="button" className="lh-pchip lh-pchip-icon" aria-label="Faster by 0.05" disabled={player.rate >= SPEED_MAX} onClick={() => setRate(stepSpeed(player.rate, 1), scope)} data-testid="speed-faster">
          <LineIcon name="plus" size={16} inherit />
        </button>
      </div>
      {episode ? (
        <>
          <div className="lh-pmenu-seg" role="group" aria-label="Keep this speed">
            <button type="button" className="lh-pchip" aria-pressed={scope === 'show'} onClick={() => setScope('show')}>For this show</button>
            <button type="button" className="lh-pchip" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>For everything</button>
          </div>
          <div className="lh-pmenu-sep" />
          <SoundSwitch label="Trim silence" hint="Shortens the pauses" on={trim} testId="trim-silence" onChange={(on) => setShowSound('trim_silence', on)} />
          <SoundSwitch label="Voice boost" hint="Makes quiet voices clearer" on={boost} testId="voice-boost" onChange={(on) => setShowSound('voice_boost', on)} />
          {sound.status === 'unavailable' ? <div className="lh-pmenu-note lh-pmenu-foot" data-testid="sound-unavailable">This episode plays plainly: its host does not allow the effects. Download it and they work.</div> : null}
          {trim && sound.total >= 1 ? <div className="lh-pmenu-note lh-pmenu-foot" data-testid="saved">{sound.episode >= 1 ? `Saved ${savedText(sound.episode)} on this episode · ` : ''}{savedText(sound.total)} in all</div> : null}
          <div className="lh-pmenu-note lh-pmenu-foot">Kept for this show. Settings, Listen and Watch sets them for every show.</div>
        </>
      ) : null}
    </div>
  );
}

export function SleepPanel({ close }: { close: () => void }) {
  const player = usePlayerState();
  const chapters = usePlayerChapters();
  const active = activeSleepChoice(player.sleep);
  const choose = (choice: SleepChoice | null) => {
    setSleep(choice);
    close();
  };
  const chapterOk = chapters.length > 0 && (player.kind === 'episode' || player.kind === 'video');
  const end = player.kind === 'video' ? 'End of video' : player.kind === 'story' ? 'End of story' : 'End of episode';
  return (
    <div className="lh-pmenu-body" role="menu" aria-label="Sleep timer">
      {SLEEP_MINUTES.map((m) => (
        <button key={m} type="button" role="menuitemradio" aria-checked={false} className="lh-pmenu-row" data-testid={`sleep-${m}`} onClick={() => choose(m)}>
          <span>{m} minutes</span>
        </button>
      ))}
      {chapterOk ? (
        <button type="button" role="menuitemradio" aria-checked={active === 'chapter'} className="lh-pmenu-row" data-testid="sleep-chapter" onClick={() => choose('chapter')}>
          <span>End of chapter</span>
          {active === 'chapter' ? <LineIcon name="check" size={16} inherit /> : null}
        </button>
      ) : null}
      <button type="button" role="menuitemradio" aria-checked={active === 'end'} className="lh-pmenu-row" data-testid="sleep-end" onClick={() => choose('end')}>
        <span>{end}</span>
        {active === 'end' ? <LineIcon name="check" size={16} inherit /> : null}
      </button>
      {player.sleep !== null ? (
        <button type="button" role="menuitemradio" aria-checked={false} className="lh-pmenu-row lh-pmenu-off" data-testid="sleep-off" onClick={() => choose(null)}>
          <span>Turn off</span>
        </button>
      ) : null}
    </div>
  );
}
