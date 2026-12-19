/**
 * ArticleContent Component
 * Shared article content rendering used by both ArticleReader and ArticleModal
 * Handles reader media, article metadata, and prose content
 */

import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, startTransition } from 'react';
import { cn, formatRelativeTime, formatReadingTime, sanitizeArticleHtml, stripYouTubeEmbeds, removeFirstImageFromContent } from '@/lib/utils';
import { LineIcon } from '@/icons/LineIcon';
import { listenMinutes } from '@/lib/listen-time';
import { percentToPx } from '@/lib/reader-panel';
import './article-story.css';
import { createPortal } from 'react-dom';
import { FeedIcon } from '@/components/feeds/FeedIcon';
import { api } from '@/api/client';
import { StorySummary, StoryTranslation, TranslateChip } from './StoryAi';
import { useStoryTranslation } from '@/hooks/useStoryTranslation';
import { useAiCan, useAiStore } from '@/stores/ai';
import { storyLang, wantsTranslation } from '@/lib/story-lang';
import { useTTSStore } from '@/stores/tts';
import type { Entry } from '@/types/api';
import { useSettingsStore } from '@/stores/settings';
import { ImageGallery } from '@/components/reader/ImageGallery';
import { ArticleCover } from './ArticleCover';
import { useBackGestureClose } from '@/hooks/useBackGestureClose';
import { EPUB_FONT_FACE_CSS, getEpubFontStack } from '@/lib/epub-fonts';
import { getTypographyFontFamily, isOriginalTypography } from '@/lib/typography';
import type { CSSProperties } from 'react';
import { cleanArticle } from '@/lib/sanitize-html';
import { typesetArticle } from '@/lib/article-typesetting';
import { useArticleHighlights } from './useArticleHighlights';

const ARTICLE_FONT_STYLE_ID = 'lighthouse-article-font-faces';
// The phone sets --reader-top-clear (under its capsule) and --reader-bottom-clear (its foot line is in flow, so the page only needs a breath) on the reader surface.
const PAGINATED_HEADER_OFFSET = 'var(--reader-top-clear, calc(3.5rem + env(safe-area-inset-top, 0px)))';
const PAGINATED_BOTTOM_MARGIN = 'var(--reader-bottom-clear, calc(2.5rem + env(safe-area-inset-bottom, 0px)))';
// Slack subtracted from the ideal two-column width so two columns fit robustly despite
// sub-pixel rounding between the measured page width and the rendered flow width. Large
// enough to clear rounding, far too small to ever admit a third column. See articleFlowStyle.
const TWO_COLUMN_FIT_EPSILON_PX = 8;

interface ArticleContentProps {
  entry: Entry;
  effectiveColumnCount?: 1 | 2;
  /** The reading flow is pages (decided by the layout, see lib/reader-mode); otherwise the story scrolls. */
  paginated?: boolean;
  paginatedTrailingBlankColumns?: number;
  // Controlled reader view props - when provided, ArticleContent won't manage its own state
  isReaderViewControlled?: boolean;
  isLoadingReaderControlled?: boolean;
  readerContentControlled?: string | null;
  onToggleReaderViewControlled?: () => void;
  fetchError?: string | null;
  onRetryFetch?: () => void;
  /** Starts (or pauses) reading the story aloud: shows the Listen pill in the header. Without it the older TTS button shows. */
  onListen?: () => void;
  isListening?: boolean;
  /** Listen was pressed and nothing plays yet: the chip says so and its sound bars move. */
  isPreparingListen?: boolean;
  /** A quiet chip beside Listen ("212 comments on Hacker News") that opens the discussion. */
  discussionChip?: { label: string; onOpen: () => void };
  // Deprecated - kept for backward compatibility
  showReaderViewToggle?: boolean;
  onReaderViewToggle?: (isReaderView: boolean) => void;
  className?: string;
}

/** The ratio of each cover once it has loaded, so a story opened again reserves its exact height. */
const coverRatios = new Map<string, number>();

/**
 * The story's cover picture. Its box holds a 16:9 (or the remembered) shape until the picture has loaded, so the text below does not jump
 * down when the picture arrives; the picture still shows whole at its own shape afterwards.
 */
function StoryCover({ url, title, style, onSettled }: { url: string; title: string; style?: CSSProperties; onSettled: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  // A picture already in the browser's cache is complete before the first paint: its own shape is used at once.
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth) {
      coverRatios.set(url, img.naturalWidth / img.naturalHeight);
      setLoaded(true);
      onSettled();
    }
  }, [url, onSettled]);
  return (
    <div className="mb-8 -mx-2 sm:mx-0 overflow-hidden rounded-xl" style={{ ...style, aspectRatio: loaded ? undefined : (coverRatios.get(url) ?? 16 / 9) }}>
      <img
        ref={imgRef}
        src={url}
        alt={title}
        loading="eager"
        className="w-full object-cover max-h-[55vh]"
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          if (w && h) coverRatios.set(url, w / h);
          setLoaded(true);
          onSettled();
        }}
        onError={(e) => { e.currentTarget.style.display = 'none'; setLoaded(true); onSettled(); }}
      />
    </div>
  );
}

export function ArticleContent({
  entry,
  effectiveColumnCount,
  paginated = false,
  paginatedTrailingBlankColumns = 0,
  // Controlled reader view props
  isReaderViewControlled,
  isLoadingReaderControlled,
  readerContentControlled,
  onToggleReaderViewControlled,
  fetchError,
  onRetryFetch,
  onListen,
  isListening = false,
  isPreparingListen = false,
  discussionChip,
  // Deprecated props
  showReaderViewToggle = false,
  onReaderViewToggle,
  className,
}: ArticleContentProps) {
  const articleTypography = useSettingsStore((s) => s.articleTypography);
  const resolvedColumnCount = effectiveColumnCount ?? 1;
  
  // Per-feed content fetch policy
  const feedPolicy = entry.feed?.content_fetch_policy || 'rss_only';
  
  // Internal reader view state (used when not controlled externally)
  const [isReaderViewInternal, setIsReaderViewInternal] = useState(false);
  const [readerContentInternal, setReaderContentInternal] = useState<string | null>(null);
  const [isLoadingReaderInternal, setIsLoadingReaderInternal] = useState(false);
  const [fetchErrorInternal, setFetchErrorInternal] = useState<string | null>(null);
  
  // Use controlled values if provided, otherwise use internal state
  const isControlled = isReaderViewControlled !== undefined;
  const isReaderView = isControlled ? isReaderViewControlled : isReaderViewInternal;
  const isLoadingReader = isControlled ? (isLoadingReaderControlled ?? false) : isLoadingReaderInternal;
  const readerContent = isControlled ? readerContentControlled : readerContentInternal;
  const effectiveFetchError = isControlled ? fetchError : fetchErrorInternal;
  
  // Use entry.content directly
  const originalContent = entry.content;
  
  // Toggle reader view - fetch full content from original source
  // Only used in uncontrolled mode
  const handleToggleReaderView = useCallback(async () => {
    // If controlled externally, delegate to parent
    if (isControlled && onToggleReaderViewControlled) {
      onToggleReaderViewControlled();
      return;
    }
    
    if (isLoadingReaderInternal) return;
    
    if (isReaderViewInternal) {
      setIsReaderViewInternal(false);
      onReaderViewToggle?.(false);
      return;
    }
    
    if (readerContentInternal) {
      setIsReaderViewInternal(true);
      onReaderViewToggle?.(true);
      return;
    }
    
    setIsLoadingReaderInternal(true);
    setFetchErrorInternal(null);
    try {
      const fullEntry = await api.fetchOriginalContent(entry.id);
      setReaderContentInternal(fullEntry.content);
      setIsReaderViewInternal(true);
      onReaderViewToggle?.(true);
    } catch (error) {
      console.error('Failed to fetch reader view content:', error);
      setFetchErrorInternal('Could not load full article content');
    } finally {
      setIsLoadingReaderInternal(false);
    }
  }, [isControlled, onToggleReaderViewControlled, isLoadingReaderInternal, isReaderViewInternal, readerContentInternal, entry.id, onReaderViewToggle]);
  
  // Auto-fetch reader view based on per-feed policy (only in uncontrolled mode)
  // 'on_demand' → auto-fetch when opened; 'always' → already full; 'rss_only' → skip
  useEffect(() => {
    if (!isControlled && feedPolicy === 'on_demand' && showReaderViewToggle && !readerContentInternal) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- starts a fetch; the loading flag it sets is the fetch's own state
      handleToggleReaderView();
    }
    // Keyed on the entry and policy only: the handler changes with the loading state, and a failed fetch must not retry in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id, feedPolicy, showReaderViewToggle, isControlled]);
  
  // Reset reader view when entry changes (only in uncontrolled mode)
  // (adjusted during render, so the auto-fetch effect above sees the cleared content for the new entry)
  const [seenEntryId, setSeenEntryId] = useState(entry.id);
  const [seenControlled, setSeenControlled] = useState(isControlled);
  if (seenEntryId !== entry.id || seenControlled !== isControlled) {
    setSeenEntryId(entry.id);
    setSeenControlled(isControlled);
    if (!isControlled) {
      setIsReaderViewInternal(false);
      setReaderContentInternal(null);
    }
  }
  
  // Use reader content if active, otherwise original
  const displayContent = isReaderView && readerContent ? readerContent : originalContent;
  
  // Cover image: when displayed, strip any duplicate first image from the content so we don't
  // show the same photo twice (common for Hackaday WordPress articles etc.).
  const coverImageUrl = entry.image_url ? entry.image_url : null;
  // The text waits (invisibly, at most 200 ms) for the cover to have its real shape, so it never jumps down when the picture arrives.
  const [settledCover, setSettledCover] = useState<string | null>(null);
  const coverSettled = !coverImageUrl || settledCover === coverImageUrl;
  useEffect(() => {
    if (!coverImageUrl) return;
    const timer = window.setTimeout(() => setSettledCover(coverImageUrl), 200);
    return () => window.clearTimeout(timer);
  }, [coverImageUrl]);
  
  // Strip social-share widgets and icon blocks, the cover's duplicate and YouTube embeds (videos play in Watch, an
  // article does not). Parsing HTML is the costly part of opening a story, so it is done once per text, not per render.
  // The text is drawn one frame after the header and the bar, so opening a story answers at once: parsing and typesetting
  // a long article is most of the cost of the press, and the shell is already on screen while it runs.
  const [bodyFor, setBodyFor] = useState<string | null>(null);
  const bodyReady = bodyFor === entry.id;
  useEffect(() => {
    if (bodyFor === entry.id) return;
    const frame = requestAnimationFrame(() => startTransition(() => setBodyFor(entry.id)));
    return () => cancelAnimationFrame(frame);
  }, [bodyFor, entry.id]);
  const articleContent = useMemo(() => {
    if (!bodyReady) return '';
    let html = sanitizeArticleHtml(cleanArticle(displayContent), entry.title);
    if (coverImageUrl) html = removeFirstImageFromContent(html, coverImageUrl);
    return stripYouTubeEmbeds(html).html;
  }, [bodyReady, displayContent, entry.title, coverImageUrl]);

  // ─── Typesetting (language, drop cap, pull quote, footnotes) ───
  const [roomForMarginNotes, setRoomForMarginNotes] = useState(false);
  const typeset = useMemo(
    () => typesetArticle(articleContent, { paged: paginated, columns: resolvedColumnCount, marginNotes: !paginated && roomForMarginNotes }),
    [articleContent, paginated, resolvedColumnCount, roomForMarginNotes],
  );
  const [openNote, setOpenNote] = useState<{ text: string; x: number; y: number } | null>(null);

  // ─── Image gallery mode ──────────────────────────────────────
  const contentRef = useRef<HTMLDivElement>(null);
  // Highlights and notes: drawn on the text, the menu on a selection or a tap on one.
  const highlightMenu = useArticleHighlights(entry, contentRef, typeset.html);
  const [galleryImages, setGalleryImages] = useState<string[] | null>(null);
  const [galleryIndex, setGalleryIndex] = useState(0);

  // The lightbox covers the article, so Back should dismiss it before the
  // article underneath it.
  useBackGestureClose(galleryImages !== null, () => setGalleryImages(null));

  const handleContentClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const ref = target.closest?.('a.lh-fnref') as HTMLElement | null;
    if (ref) {
      // A note opens where it is read; the page does not jump to the list.
      e.preventDefault();
      if (typeset.html.includes('lh-mnote')) return;
      const note = typeset.footnotes.find((n) => n.id === ref.getAttribute('data-fn'));
      if (!note) return;
      const rect = ref.getBoundingClientRect();
      setOpenNote({ text: note.text, x: rect.left + rect.width / 2, y: rect.bottom });
      return;
    }
    if (target.tagName !== 'IMG') return;
    const img = target as HTMLImageElement;
    if (!img.src) return;
    
    // Collect all images in the article content
    const container = contentRef.current;
    if (!container) return;
    const allImgs = Array.from(container.querySelectorAll('img'))
      .map(el => el.src)
      .filter(Boolean);
    if (allImgs.length === 0) return;
    
    const idx = allImgs.indexOf(img.src);
    setGalleryImages(allImgs);
    setGalleryIndex(idx >= 0 ? idx : 0);
  }, [typeset]);

  // Margin notes need the column to have room beside it: the window is at least the measure plus 220 px wide.
  const hasNotes = typeset.footnotes.length > 0;
  const measure = articleTypography.maxWidth;
  useEffect(() => {
    // A stale `true` is harmless while paginated or without notes: both uses of it check those first.
    if (paginated || !hasNotes) return;
    const check = () => setRoomForMarginNotes(window.innerWidth >= measure + 220 + 80);
    const first = window.setTimeout(check, 0);
    window.addEventListener('resize', check);
    return () => {
      window.clearTimeout(first);
      window.removeEventListener('resize', check);
    };
  }, [paginated, hasNotes, measure]);

  // A note popover closes with Esc, a click outside, or when the page turns.
  useEffect(() => {
    if (!openNote) return;
    const close = () => setOpenNote(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.lh-fn-pop, .lh-fnref')) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('scroll', close, true);
    };
  }, [openNote]);
  const noteKey = `${entry.id}|${paginated}|${resolvedColumnCount}`;
  const [seenNoteKey, setSeenNoteKey] = useState(noteKey);
  if (seenNoteKey !== noteKey) {
    setSeenNoteKey(noteKey);
    setOpenNote(null);
  }

  // Large landscape pictures take the whole column in two-column pages instead of a 40 % float.
  useEffect(() => {
    const container = contentRef.current;
    if (!container || !paginated || resolvedColumnCount !== 2) return;
    const mark = (img: HTMLImageElement) => {
      const wide = img.naturalWidth >= 600 && img.naturalWidth > img.naturalHeight;
      img.closest('figure')?.classList.toggle('figure-wide', wide);
    };
    const onLoad = (e: Event) => { if (e.target instanceof HTMLImageElement) mark(e.target); };
    container.addEventListener('load', onLoad, true);
    container.querySelectorAll('img').forEach((img) => { if (img.complete && img.naturalWidth) mark(img); });
    return () => container.removeEventListener('load', onLoad, true);
  }, [paginated, resolvedColumnCount, typeset.html]);

  useEffect(() => {
    let style = document.getElementById(ARTICLE_FONT_STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = ARTICLE_FONT_STYLE_ID;
      document.head.appendChild(style);
    }
    style.textContent = EPUB_FONT_FACE_CSS;
  }, []);

  const originalTypography = isOriginalTypography(articleTypography);
  const contentFontFamily = getTypographyFontFamily(articleTypography.fontFamily);
  const isPaginated = paginated;
  const columnGapPx = 40;
  // Story titles are set in the reading face (Literata, or Bookerly when installed),
  // even when the body keeps the feed's own fonts.
  const articleTitleStyle: CSSProperties = {
    fontFamily: contentFontFamily ?? getEpubFontStack('bookerly'),
  };
  const articleLayoutStyle: CSSProperties = isPaginated
    ? {
        maxWidth: 'none',
        width: '100%',
        flex: 1,
        minHeight: 0,
      }
    : {
        maxWidth: `${articleTypography.maxWidth}px`,
      };
  const articleBodyStyle: CSSProperties | undefined = originalTypography
    ? undefined
    : {
        fontFamily: contentFontFamily,
        fontSize: `${percentToPx(articleTypography.fontSize)}px`,
        lineHeight: articleTypography.lineHeight,
        textAlign: articleTypography.textAlign === 'original'
          ? undefined
          : articleTypography.textAlign as CSSProperties['textAlign'],
        hyphens: articleTypography.hyphenation ? 'auto' : 'manual',
      };
  const articleFlowStyle: CSSProperties | undefined = isPaginated
    ? {
        // `column-width` is a *minimum* target: the browser fits as many columns of at
        // least this width as it can, then stretches them to fill. Setting it to exactly
        // half the page (`(W - gap) / 2`) makes two columns fit only when the rendered
        // flow width is >= the measured page width to the sub-pixel — a knife-edge that
        // collapses to a single full-width column whenever rounding leaves the flow a hair
        // narrower (and flips back to two as the viewport resizes). Subtracting a small
        // epsilon leaves slack so two columns fit robustly at every width. Columns still
        // render full-width (the browser stretches to fill), and the epsilon is far too
        // small to ever admit a third column, so this only stabilises the count.
        columnWidth: resolvedColumnCount === 2
          ? `calc((var(--article-page-width, 100vw) - ${columnGapPx}px) / 2 - ${TWO_COLUMN_FIT_EPSILON_PX}px)`
          : `var(--article-page-width, 100vw)`,
        columnGap: `${columnGapPx}px`,
        columnFill: 'auto',
        height: '100%',
        maxWidth: 'none',
        width: '100%',
        boxSizing: 'content-box',
        paddingTop: PAGINATED_HEADER_OFFSET,
        paddingBottom: PAGINATED_BOTTOM_MARGIN,
      }
    : undefined;
  const articleTypographyCss = originalTypography
    ? ''
    : `
      .lighthouse-article-typography {
        column-gap: ${columnGapPx}px;
      }

      .lighthouse-article-typography p {
        margin-top: 0;
        margin-bottom: ${articleTypography.paragraphSpacing}em;
        line-height: ${articleTypography.lineHeight} !important;
      }

      .lighthouse-article-typography h1,
      .lighthouse-article-typography h2,
      .lighthouse-article-typography h3,
      .lighthouse-article-typography h4,
      .lighthouse-article-typography h5,
      .lighthouse-article-typography h6,
      .lighthouse-article-typography blockquote,
      .lighthouse-article-typography ul,
      .lighthouse-article-typography ol {
        break-inside: avoid;
      }

      /* Headings clear floats — natural section boundary so images don't
         bleed into unrelated sections */
      .lighthouse-article-typography h2,
      .lighthouse-article-typography h3,
      .lighthouse-article-typography h4 {
        clear: both;
      }

      .lighthouse-article-typography table {
        display: block;
        max-width: 100%;
        overflow-x: auto;
      }

      .lighthouse-article-typography tr {
        break-inside: avoid;
      }

      .lighthouse-article-typography pre {
        overflow-x: auto;
        max-width: 100%;
      }

      /* ── Figure / image layout ──────────────────────────────────────────
         Default: full column width, stacked. This is correct for photo
         essays (NatGeo, etc.) and any article where images outnumber prose.

         Floating is opt-in: the sanitizer adds figure-float-left or
         figure-float-right only when a figure is directly adjacent to dense
         prose. Publisher alignment classes act only as direction hints, not
         as unconditional float instructions.
      ──────────────────────────────────────────────────────────────────── */

      .lighthouse-article-typography figure {
        break-inside: avoid;
        clear: both;
        max-width: 100%;
        margin-top: 0.5em;
        margin-bottom: 1.2em;
        margin-left: 0;
        margin-right: 0;
      }

      /* Inline float — adjacent to substantial paragraph text */
      .lighthouse-article-typography figure.figure-float-left {
        float: left;
        clear: none;
        max-width: 46%;
        shape-outside: margin-box;
        margin-right: 1.4em;
        margin-left: 0;
        margin-top: 0.25em;
        margin-bottom: 1em;
      }

      .lighthouse-article-typography figure.figure-float-right {
        float: right;
        clear: none;
        max-width: 46%;
        shape-outside: margin-box;
        margin-left: 1.4em;
        margin-right: 0;
        margin-top: 0.25em;
        margin-bottom: 1em;
      }

      .lighthouse-article-typography figure.aligncenter {
        float: none;
        clear: both;
        max-width: 100%;
        margin-left: auto;
        margin-right: auto;
      }

      .lighthouse-article-typography figure img {
        width: 100%;
        max-width: 100%;
        height: auto;
        display: block;
        border-radius: 4px;
        background: var(--color-surface-secondary);
      }

      .lighthouse-article-typography figure > a,
      .lighthouse-article-typography figure > picture {
        display: block;
      }

      .lighthouse-article-typography figure.figure-float-left img,
      .lighthouse-article-typography figure.figure-float-right img {
        max-height: min(22rem, 52vh);
      }

      .lighthouse-article-typography figcaption {
        font-size: 0.78em;
        line-height: 1.4;
        color: var(--color-text-tertiary);
        margin-top: 0.4em;
        font-style: italic;
        text-align: left;
      }

      /* Photo caption promoted from an imageless figure (e.g. NYT JS-lazy) */
      .lighthouse-article-typography .article-photo-caption {
        font-size: 0.82em;
        font-style: italic;
        color: var(--color-text-tertiary);
        padding-left: 0.75em;
        border-left: 2px solid var(--color-border-subtle);
        margin-top: 0.25em;
        margin-bottom: 1em;
        clear: both;
      }

      /* Article standfirst / dek */
      .lighthouse-article-typography .article-standfirst {
        font-size: 1.15em;
        font-weight: 500;
        line-height: 1.5;
        color: var(--color-text-primary);
        margin-bottom: 1.5em;
        border-left: 3px solid var(--color-accent-fg);
        padding-left: 0.85em;
        clear: both;
      }

      ${resolvedColumnCount === 2 && isPaginated ? `
      /* In 2-column paginated mode shrink floats so they fit within a column */
      .lighthouse-article-typography figure.figure-float-left,
      .lighthouse-article-typography figure.figure-float-right {
        max-width: 40%;
        margin-left: 1em;
        margin-right: 1em;
      }
      /* A large landscape picture takes the whole column (it cannot span both: column-span breaks the page flow) */
      .lighthouse-article-typography figure.figure-wide.figure-float-left,
      .lighthouse-article-typography figure.figure-wide.figure-float-right {
        float: none;
        max-width: 100%;
        margin-left: 0;
        margin-right: 0;
      }
      ` : ''}

      .lighthouse-article-typography ul,
      .lighthouse-article-typography ol,
      .lighthouse-article-typography blockquote,
      .lighthouse-article-typography pre {
        margin-top: ${Math.max(articleTypography.paragraphSpacing * 0.85, 0.75)}em;
        margin-bottom: ${Math.max(articleTypography.paragraphSpacing * 0.85, 0.75)}em;
        line-height: ${articleTypography.lineHeight} !important;
      }

      .lighthouse-article-typography li + li {
        margin-top: ${Math.max(articleTypography.paragraphSpacing * 0.35, 0.3)}em;
      }

      .lighthouse-article-typography li,
      .lighthouse-article-typography figcaption,
      .lighthouse-article-typography td,
      .lighthouse-article-typography th,
      .lighthouse-article-typography dd,
      .lighthouse-article-typography dt,
      .lighthouse-article-typography blockquote p {
        line-height: ${articleTypography.lineHeight} !important;
      }
    `;
  const avoidColumnBreakStyle: CSSProperties | undefined = isPaginated
    ? { breakInside: 'avoid-column' }
    : undefined;
  const ttsSpeed = useTTSStore((s) => s.speed);
  const listenMins = entry.reading_time > 0 ? listenMinutes(entry.reading_time, ttsSpeed) : null;
  const fullArticleLoaded = isReaderView && !!readerContent && !isLoadingReader;
  // Translate: on demand, for a story in a language the person does not read (Compass, streamed).
  const canTranslate = useAiCan('translate');
  const readLangs = useAiStore((s) => s.status?.languages);
  const lang = typeset.lang ?? storyLang(entry);
  const offerTranslation = canTranslate && !!readLangs && wantsTranslation(lang, readLangs);
  const translation = useStoryTranslation(entry.id);
  const translating = translation.state.phase !== 'off';
  const articleHeader = (
    <header className="lh-story-head" style={avoidColumnBreakStyle}>
      <div className="lh-story-meta">
        <FeedIcon
          feedId={entry.feed_id}
          iconId={entry.feed?.icon?.icon_id}
          size={20}
        />
        <b title={entry.feed?.title}>{entry.feed?.title}</b>
        {entry.author?.trim() && (
          <>
            <span aria-hidden="true" className="lh-story-by">·</span>
            <span className="lh-story-author lh-story-by" title={entry.author.trim()}>{entry.author.trim()}</span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <time dateTime={entry.published_at}>
          {formatRelativeTime(entry.published_at)}
        </time>
        {entry.reading_time > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span>{formatReadingTime(entry.reading_time)}</span>
          </>
        )}
      </div>
      {/* A narrow stage keeps the feed's name and the age whole on the line above and sets the author on a line of its own. */}
      {entry.author?.trim() && <div className="lh-story-byline" data-testid="story-byline">{entry.author.trim()}</div>}

      <h1 className="lh-story-title" style={articleTitleStyle}>
        {entry.title}
      </h1>

      <div className="lh-story-chips">
          {onListen && (
            <button type="button" className="lh-listen" aria-pressed={isListening || isPreparingListen} aria-busy={isPreparingListen || undefined} onClick={onListen} data-testid="story-listen">
              <LineIcon name="listen" size={18} inherit />
              {isPreparingListen ? 'Your server is voicing it…' : listenMins ? `Listen · ${listenMins} min` : 'Listen'}
            </button>
          )}
          {offerTranslation && lang && (
            <TranslateChip lang={lang} active={translating} onToggle={translating ? translation.stop : translation.start} />
          )}
          {fullArticleLoaded && (
            <span className="lh-chip" data-testid="chip-full-article">
              <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="var(--color-success-fg)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Full article loaded
            </span>
          )}
          {discussionChip && (
            <button type="button" className="lh-chip lh-chip-btn" onClick={discussionChip.onOpen} data-testid="chip-discussion">
              {discussionChip.label}
            </button>
          )}
        </div>
      <StorySummary entry={entry} />
    </header>
  );
  const primaryMedia = coverImageUrl
        ? <StoryCover url={coverImageUrl} title={entry.title} style={avoidColumnBreakStyle} onSettled={() => setSettledCover(coverImageUrl)} />
        : isPaginated
          ? null
          : <ArticleCover entry={entry} />;
  const statusBadges = (
    <>
      {isLoadingReader && (
        <div className="mb-4 lh-late" style={avoidColumnBreakStyle}>
        <div className="space-y-4 animate-pulse">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--color-surface-secondary)] text-sm text-[var(--color-text-tertiary)]">
            <LineIcon name="spinner" size={14} className="animate-spin" />
            Loading full article content...
          </div>
          {!typeset.html && (
          <div className="space-y-3">
            <div className="h-3 bg-[var(--color-surface-secondary)] rounded w-full" />
            <div className="h-3 bg-[var(--color-surface-secondary)] rounded w-[95%]" />
            <div className="h-3 bg-[var(--color-surface-secondary)] rounded w-[88%]" />
            <div className="h-3 bg-[var(--color-surface-secondary)] rounded w-[92%]" />
            <div className="h-3 bg-[var(--color-surface-secondary)] rounded w-[40%]" />
            <div className="h-6" />
            <div className="h-3 bg-[var(--color-surface-secondary)] rounded w-full" />
            <div className="h-3 bg-[var(--color-surface-secondary)] rounded w-[90%]" />
            <div className="h-3 bg-[var(--color-surface-secondary)] rounded w-[96%]" />
            <div className="h-3 bg-[var(--color-surface-secondary)] rounded w-[60%]" />
          </div>
          )}
        </div>
        </div>
      )}
      {effectiveFetchError && !isLoadingReader && (
        <div
          className="flex items-center gap-2 mb-4 px-3 py-2 rounded-lg bg-red-500/10 text-sm text-red-500"
          style={avoidColumnBreakStyle}
        >
          <LineIcon name="warning" size={14} className="shrink-0" />
          <span className="flex-1">{effectiveFetchError}</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-red-500/15 hover:bg-red-500/25 transition-colors"
            onClick={onRetryFetch ?? handleToggleReaderView}
          >
            <LineIcon name="refresh" size={12} />
            Retry
          </button>
        </div>
      )}
    </>
  );
  const articleHtml = (
    <div
      ref={contentRef}
      onClick={handleContentClick}
      className={cn(
        'prose prose-stone dark:prose-invert max-w-none',
        !originalTypography && 'lighthouse-article-typography',
        'lh-article-body',
        'prose-headings:font-semibold prose-headings:text-[var(--color-text-primary)]',
        'prose-p:text-[var(--color-text-primary)] prose-p:leading-relaxed',
        'prose-a:text-[var(--color-accent-fg)] prose-a:no-underline hover:prose-a:underline',
        'prose-img:rounded-lg prose-img:shadow-md prose-img:cursor-zoom-in',
        'prose-blockquote:border-l-[var(--color-accent-fg)] prose-blockquote:text-[var(--color-text-secondary)]',
        'prose-code:bg-[var(--color-surface-inset)] prose-code:px-1.5 prose-code:py-0.5 prose-code:rounded prose-code:text-[0.875em]',
        'prose-pre:bg-[var(--color-surface-secondary)] prose-pre:border prose-pre:border-[var(--color-border-subtle)]',
      )}
      style={coverSettled ? articleBodyStyle : { ...articleBodyStyle, visibility: 'hidden' }}
      lang={typeset.lang ?? undefined}
      dangerouslySetInnerHTML={{ __html: typeset.html }}
    />
  );

  return (
    <>
      {articleTypographyCss && <style>{articleTypographyCss}</style>}
      {highlightMenu}
      <div role="main" aria-label="Article content" className={cn(isPaginated && 'flex h-full min-h-0 flex-col')}>
        {!isPaginated && (
          <div style={{ height: PAGINATED_HEADER_OFFSET }} />
        )}

        <div className={cn(
          "mx-auto px-[var(--reader-gutter)]",
          !isPaginated ? "pt-[34px] pb-16" : undefined,
          isPaginated && 'flex min-h-0 flex-1 flex-col',
          className
        )}
          data-article-layout
          data-columns={resolvedColumnCount}
          data-margin-notes={!isPaginated && roomForMarginNotes && hasNotes ? '' : undefined}
          style={articleLayoutStyle}
        >
        {!isPaginated && articleHeader}
        {!isPaginated && primaryMedia}
        {!isPaginated && statusBadges}

        {/* Article HTML Content */}
        <div className={cn(isPaginated && 'flex min-h-0 flex-1 flex-col')} style={!isPaginated && !coverSettled ? { visibility: 'hidden' } : undefined}>
          <div 
            data-article-flow
            className={cn(
              isPaginated && 'min-h-0 flex-1 pb-8',
            )}
            style={articleFlowStyle}
          >
            {isPaginated && (
              <>
                {articleHeader}
                {primaryMedia}
                {statusBadges}
              </>
            )}
            {translating ? <StoryTranslation state={translation.state} onOriginal={translation.stop} /> : articleHtml}
            {isPaginated && (
              <div aria-hidden="true" style={{ display: 'block', width: '100%', height: '1px', clear: 'both', visibility: 'hidden', fontSize: '1px', lineHeight: '1px' }}>&nbsp;</div>
            )}
            {isPaginated && paginatedTrailingBlankColumns > 0 && Array.from({ length: paginatedTrailingBlankColumns }).map((_, index) => (
              <div
                key={`article-trailing-column-${index}`}
                aria-hidden="true"
                data-article-trailing-spacer
                style={{ breakBefore: 'column', display: 'block', width: '100%', height: '1px', visibility: 'hidden', fontSize: '1px', lineHeight: '1px' }}
              >
                &nbsp;
              </div>
            ))}
          </div>
        </div>
      </div>
      </div>
      
      {openNote && createPortal(
        <div
          className="lh-fn-pop"
          role="note"
          style={{ left: Math.min(Math.max(openNote.x, 160), window.innerWidth - 160), top: openNote.y + 8 }}
        >
          {openNote.text}
        </div>,
        document.body
      )}

      {/* Image Gallery Overlay */}
      {galleryImages && createPortal(
        <ImageGallery
          images={galleryImages}
          initialIndex={galleryIndex}
          onClose={() => setGalleryImages(null)}
        />,
        document.body
      )}
    </>
  );
}
