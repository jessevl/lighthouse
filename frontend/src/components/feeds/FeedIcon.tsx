/**
 * FeedIcon Component
 * Displays a feed's favicon, falling back to a default RSS icon
 * Fetches feed icons from the server and caches them locally, by icon id when the
 * feed has one (so a feed whose icon changed, or a new feed that got an old feed's
 * id, never shows the previous picture), else by feed id. A cached icon shows at once and is
 * checked against the server once per session (the cache lives per origin, not per
 * server database), so a wrong one corrects itself.
 */
/* eslint-disable react-refresh/only-export-components -- the icon exports its cache helper beside the component; hot reload falls back to a full reload */

import { useState, useEffect, memo } from 'react';
import { LineIcon } from '@/icons/LineIcon';
import { api } from '@/api/client';
import { cn } from '@/lib/utils';
import { KEYS } from '@/lib/storage-keys';

interface FeedIconProps {
  feedId: string;
  iconId?: string;
  size?: number;
  className?: string;
}

// Persistent cache using localStorage with in-memory fallback
const CACHE_KEY = KEYS.iconCache;
// 2: keyed by icon id. Version 1 was keyed by feed id only and could show another feed's icon.
const CACHE_VERSION = 2;

interface IconCache {
  version: number;
  icons: Record<string, string>; // cache key -> dataUrl
  failed: string[]; // cache keys that failed
}

// Load cache from localStorage
function loadCache(): IconCache {
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed.version === CACHE_VERSION) {
        return parsed;
      }
    }
  } catch {
    // Ignore parse errors
  }
  return { version: CACHE_VERSION, icons: {}, failed: [] };
}

// In-memory cache (loaded from localStorage)
const iconCache = loadCache();
const pendingRequests = new Map<string, Promise<string | null>>();
/** Keys checked against the server this session. */
const checked = new Set<string>();

// Save cache to localStorage (debounced)
let saveTimeout: ReturnType<typeof setTimeout> | null = null;
function saveCache() {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(iconCache));
    } catch {
      // Storage full or unavailable
    }
  }, 1000);
}

/** The icon itself when the server says which one (feeds that share an icon share the entry; a changed icon is a new key), else the feed. */
export function iconCacheKey(feedId: string, iconId?: string): string {
  return iconId ? `icon:${iconId}` : `feed:${feedId}`;
}

/**
 * Convert icon data from server API to a data URL
 */
function toDataUrl(data: string, mimeType: string): string {
  if (data.startsWith('data:')) return data;
  if (data.includes(';base64,')) return `data:${data}`;
  return `data:${mimeType};base64,${data}`;
}

// Fetch icon with deduplication
async function fetchIconForFeed(feedId: string, iconId?: string): Promise<string | null> {
  const key = iconCacheKey(feedId, iconId);
  const pending = pendingRequests.get(key);
  if (pending) return pending;

  checked.add(key);
  const fetchPromise = (async () => {
    try {
      // By iconId when known, else by feedId
      let icon = null as Awaited<ReturnType<typeof api.getIcon>> | null;
      if (iconId) {
        try {
          icon = await api.getIcon(iconId);
        } catch {
          // Fall through to feedId approach
        }
      }
      if (!icon?.data) icon = await api.getFeedIcon(feedId);
      if (icon?.data && icon?.mime_type) {
        const url = toDataUrl(icon.data, icon.mime_type);
        if (iconCache.icons[key] !== url) {
          iconCache.icons[key] = url;
          saveCache();
        }
        return url;
      }
    } catch {
      // Failed to fetch
    }

    // Mark as failed (a check that fails, offline say, keeps the icon we have)
    if (!iconCache.icons[key] && !iconCache.failed.includes(key)) {
      iconCache.failed.push(key);
      saveCache();
    }
    return null;
  })();

  pendingRequests.set(key, fetchPromise);
  const result = await fetchPromise;
  pendingRequests.delete(key);
  return result;
}

export const FeedIcon = memo(function FeedIcon({ feedId, iconId, size = 16, className }: FeedIconProps) {
  // A feed that gains an icon gets a new key, so an earlier failure (keyed by the feed) does not stick.
  const key = iconCacheKey(feedId, iconId);
  const cachedUrl = iconCache.icons[key];
  const isFailed = iconCache.failed.includes(key);

  const [iconUrl, setIconUrl] = useState<string | null>(cachedUrl || null);
  const [error, setError] = useState(isFailed);

  useEffect(() => {
    // Already have URL: show it, and check it once this session
    if (cachedUrl) {
      setIconUrl(cachedUrl);
      setError(false);
      if (checked.has(key)) return;
      let stale = false;
      void fetchIconForFeed(feedId, iconId).then((url) => {
        if (!stale && url && url !== cachedUrl) setIconUrl(url);
      });
      return () => { stale = true; };
    }
    if (isFailed) {
      setIconUrl(null);
      setError(true);
      return;
    }

    let cancelled = false;
    setIconUrl(null);
    setError(false);

    fetchIconForFeed(feedId, iconId).then(url => {
      if (cancelled) return;
      if (url) {
        setIconUrl(url);
      } else {
        setError(true);
      }
    });

    return () => { cancelled = true; };
  }, [feedId, iconId, key, cachedUrl, isFailed]);

  // Show fallback icon
  if (error || !iconUrl) {
    return (
      <div 
        className={cn(
          'flex items-center justify-center flex-shrink-0 bg-[var(--color-surface-tertiary)]',
          className
        )}
        style={className?.includes('w-full') || className?.includes('h-full') ? undefined : { width: size, height: size }}
      >
        <LineIcon name="feeds" inherit 
          size={Math.max(size * 0.5, 12)} 
          className="text-[var(--color-text-tertiary)]" 
        />
      </div>
    );
  }

  return (
    <img
      src={iconUrl}
      alt=""
      decoding="async"
      className={cn('flex-shrink-0 object-cover', className)}
      style={className?.includes('w-full') || className?.includes('h-full') ? undefined : { width: size, height: size }}
      onError={() => {
        if (!iconCache.failed.includes(key)) {
          iconCache.failed.push(key);
          saveCache();
        }
        setError(true);
      }}
    />
  );
});
