/**
 * @file ReadingCard.tsx
 * @description The one Reading settings card, controlled and presentational: Theme, Columns (pages only), Typeface, Page colour, Size and Line height, and the rest under More options. Articles, books and the phone sheet all draw it; a binding (ReadingPanel for articles) supplies the values.
 * Used by: ReadingPanel, EPUBReader.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { EPUB_READER_THEMES, type EpubReaderTheme } from '@/lib/epub-reader-themes';
import { getEpubFontStack } from '@/lib/epub-fonts';
import {
  LINE_HEIGHT,
  SIZE_PX,
  WIDTH,
  percentToPx,
  pxToPercent,
  snapLineHeight,
  snapSizePx,
  snapWidth,
} from '@/lib/reader-panel';
import type { ThemeChoice } from '@/lib/theme';
import type { TypographySettings } from '@/lib/typography';
import './reading-panel.css';

interface Face {
  value: string;
  label: string;
}

/** The faces up front. Literata is the default stack: Bookerly when it is installed, else Literata. */
const FRONT_FACES: Face[] = [
  { value: 'bookerly', label: 'Literata' },
  { value: 'eb-garamond', label: 'Garamond' },
  { value: 'geist', label: 'Geist' },
  { value: 'original', label: 'Original' },
];
const MORE_FACES: Face[] = [
  { value: 'georgia', label: 'Georgia' },
  { value: 'roboto', label: 'Roboto' },
  { value: 'open-sans', label: 'Open Sans' },
  { value: 'verdana', label: 'Verdana' },
];

/** The e-ink pages are a white and a black one; their long names do not fit a swatch. */
const PAGE_LABEL: Partial<Record<EpubReaderTheme, string>> = { eink: 'White', 'eink-dark': 'Black' };

const THEME_OPTIONS: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'eink', label: 'E-ink' },
];

export interface ReadingCardProps {
  variant: 'article' | 'book';
  flow: 'scroll' | 'pages';
  typography: TypographySettings;
  onChange: (patch: Partial<TypographySettings>) => void;
  page: { value: EpubReaderTheme; choices: EpubReaderTheme[]; /** Why not every page is offered. */ note?: string; onChange: (theme: EpubReaderTheme) => void };
  /** Shown only when the flow is pages. `allowAuto` is false for books (One and Two only). */
  columns?: { resolved: 1 | 2; allowAuto: boolean; maxAvailable: 1 | 2; hint?: string };
  theme: { choice: ThemeChoice; onChoose: (choice: ThemeChoice) => void };
  onReset: () => void;
  onClose: () => void;
  footer?: ReactNode;
}

function Slider({ label, value, min, max, step, display, onChange, testId }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
  testId: string;
}) {
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  return (
    <label className="lh-sl">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        data-testid={testId}
        style={{ '--pct': `${pct}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="lh-val">{display}</span>
    </label>
  );
}

function Segment({ label, columns, children, testId }: { label: string; columns: number; children: ReactNode; testId?: string }) {
  return (
    <div className="lh-seg2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} role="group" aria-label={label} data-testid={testId}>
      {children}
    </div>
  );
}

export function ReadingCard({ variant, flow, typography, onChange, page, columns, theme, onReset, onClose, footer }: ReadingCardProps) {
  // The stored face 'literata' is the same tile as the default stack.
  const face = typography.fontFamily === 'literata' ? 'bookerly' : typography.fontFamily;
  const [showMoreFaces, setShowMoreFaces] = useState(MORE_FACES.some((f) => f.value === face));
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  const renderFace = (f: Face) => (
    <button
      key={f.value}
      type="button"
      className="lh-fo"
      aria-pressed={face === f.value}
      data-testid={`face-${f.value}`}
      onClick={() => onChange({ fontFamily: f.value })}
    >
      <b style={f.value === 'original' ? undefined : { fontFamily: getEpubFontStack(f.value) }}>Ag</b>
      {f.label}
    </button>
  );

  const px = percentToPx(typography.fontSize);
  const showColumns = flow === 'pages' && columns;
  // A book offers Two only where the spread fits; an article keeps the tile, disabled, with its hint.
  const showTwo = !!columns && !(variant === 'book' && columns.maxAvailable < 2);
  const columnChoice = columns && !columns.allowAuto && typography.columnCount === 'auto' ? 1 : typography.columnCount;

  return (
    <div className="lh-reading" data-testid="reading-panel">
      <div className="lh-side-head">
        <h2 className="lh-panel-title">Reading settings</h2>
        <button type="button" className="lh-reset" onClick={onReset} data-testid="panel-reset">Reset</button>
        <button type="button" className="lh-tb" aria-label="Close panel" title="Close panel" onClick={onClose} data-testid="panel-close">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      <div className="lh-panel-body">
        <section aria-label="Theme" className="lh-ps">
          <div className="lh-rk">Theme</div>
          <Segment label="Theme" columns={3} testId="theme-segment">
            {THEME_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className="lh-sb2"
                aria-pressed={theme.choice === option.value}
                data-testid={`theme-${option.value}`}
                onClick={() => theme.onChoose(option.value)}
              >
                {option.label}
              </button>
            ))}
          </Segment>
        </section>

        {showColumns ? (
          <section aria-label="Columns" className="lh-ps">
            <div className="lh-rk">Columns</div>
            <Segment label="Columns" columns={(columns.allowAuto ? 1 : 0) + 1 + (showTwo ? 1 : 0)} testId="columns-segment">
              {columns.allowAuto ? (
                <button type="button" className="lh-sb2" aria-pressed={columnChoice === 'auto'} data-testid="columns-auto" onClick={() => onChange({ columnCount: 'auto' })}>
                  Auto · {columns.resolved} here
                </button>
              ) : null}
              <button type="button" className="lh-sb2" aria-pressed={columnChoice === 1} data-testid="columns-1" onClick={() => onChange({ columnCount: 1 })}>One</button>
              {showTwo ? (
                <button
                  type="button"
                  className="lh-sb2"
                  aria-pressed={columnChoice === 2}
                  disabled={columns.maxAvailable < 2}
                  data-testid="columns-2"
                  onClick={() => onChange({ columnCount: 2 })}
                >
                  Two
                </button>
              ) : null}
            </Segment>
            {columns.hint ? <p className="lh-quiet">{columns.hint}</p> : null}
          </section>
        ) : null}

        <section aria-label="Typeface" className="lh-ps">
          <div className="lh-rk">Typeface</div>
          <div className="lh-fonts">{FRONT_FACES.map(renderFace)}</div>
          {showMoreFaces ? <div className="lh-fonts">{MORE_FACES.map(renderFace)}</div> : null}
          <button type="button" className="lh-more" aria-expanded={showMoreFaces} onClick={() => setShowMoreFaces((v) => !v)}>
            {showMoreFaces ? 'Fewer typefaces' : 'More typefaces'}
          </button>
        </section>

        <section aria-label="Page" className="lh-ps">
          <div className="lh-rk">Page colour</div>
          <div className="lh-sw" role="group" aria-label="Page colour">
            {page.choices.map((choice) => {
              const colors = EPUB_READER_THEMES[choice];
              return (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={page.value === choice}
                  data-testid={`page-${choice}`}
                  style={{ background: colors.bg, color: colors.fg, '--hair': `color-mix(in srgb, ${colors.fg} 14%, transparent)` } as CSSProperties}
                  onClick={() => page.onChange(choice)}
                >
                  {PAGE_LABEL[choice] ?? colors.label}
                </button>
              );
            })}
          </div>
          {page.note ? <p className="lh-pnote">{page.note}</p> : null}
        </section>

        <section aria-label="Size" className="lh-ps">
          <Slider
            label="Size"
            value={px}
            min={SIZE_PX.min}
            max={SIZE_PX.max}
            step={SIZE_PX.step}
            display={`${px} px`}
            testId="slider-size"
            onChange={(v) => onChange({ fontSize: pxToPercent(snapSizePx(v)) })}
          />
          <Slider
            label="Line height"
            value={snapLineHeight(typography.lineHeight)}
            min={LINE_HEIGHT.min}
            max={LINE_HEIGHT.max}
            step={LINE_HEIGHT.step}
            display={String(snapLineHeight(typography.lineHeight))}
            testId="slider-line-height"
            onChange={(v) => onChange({ lineHeight: snapLineHeight(v) })}
          />
          <button type="button" className="lh-more" aria-expanded={showMoreOptions} onClick={() => setShowMoreOptions((v) => !v)} data-testid="panel-more">
            {showMoreOptions ? 'Fewer options' : 'More options'}
          </button>
          {showMoreOptions ? (
            <>
              <Slider
                label="Width"
                value={snapWidth(typography.maxWidth)}
                min={WIDTH.min}
                max={WIDTH.max}
                step={WIDTH.step}
                display={String(snapWidth(typography.maxWidth))}
                testId="slider-width"
                onChange={(v) => onChange({ maxWidth: snapWidth(v) })}
              />
              <Segment label="Alignment" columns={3}>
                <button type="button" className="lh-sb2" aria-pressed={typography.textAlign !== 'justify'} onClick={() => onChange({ textAlign: 'left' })}>Left</button>
                <button type="button" className="lh-sb2" aria-pressed={typography.textAlign === 'justify'} onClick={() => onChange({ textAlign: 'justify' })}>Justify</button>
                <button type="button" className="lh-sb2" aria-pressed={typography.hyphenation} onClick={() => onChange({ hyphenation: !typography.hyphenation })}>Hyphens</button>
              </Segment>
              <Slider
                label="Paragraphs"
                value={typography.paragraphSpacing}
                min={0}
                max={3}
                step={0.25}
                display={`${typography.paragraphSpacing} em`}
                testId="slider-paragraph"
                onChange={(v) => onChange({ paragraphSpacing: v })}
              />
              {variant === 'book' ? (
                <>
                  <Slider
                    label="Margins"
                    value={typography.margin}
                    min={0}
                    max={120}
                    step={10}
                    display={`${typography.margin} px`}
                    testId="slider-margin"
                    onChange={(v) => onChange({ margin: v })}
                  />
                  <Slider
                    label="Top and bottom"
                    value={typography.verticalMargin}
                    min={0}
                    max={80}
                    step={10}
                    display={`${typography.verticalMargin} px`}
                    testId="slider-vertical-margin"
                    onChange={(v) => onChange({ verticalMargin: v })}
                  />
                </>
              ) : null}
            </>
          ) : null}
        </section>
        {footer}
      </div>
    </div>
  );
}
