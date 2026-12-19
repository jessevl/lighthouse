import { describe, expect, it } from 'vitest';
import { isArticleList, markReadScope } from './mark-view-read';

const view = (mediaType: string, feedId: string | null = null, categoryId: string | null = null) => ({ mediaType, feedId, categoryId });

describe('⇧A, mark this view read', () => {
  it('marks the feed, else the folder, else the loaded stories of an article list', () => {
    expect(markReadScope(view('all', '7', '3'))).toEqual({ kind: 'feed', feedId: '7' });
    expect(markReadScope(view('all', null, '3'))).toEqual({ kind: 'folder', categoryId: '3' });
    expect(markReadScope(view('all'))).toEqual({ kind: 'loaded' });
  });

  it('does nothing on Today, Listen, Watch, Books, Manage feeds and Read later', () => {
    for (const mediaType of ['today', 'listen', 'watch', 'books', 'feeds', 'readlater']) {
      expect(markReadScope(view(mediaType))).toBeNull();
      // A feed or folder left over from the last article view does not count either.
      expect(markReadScope(view(mediaType, '7', '3'))).toBeNull();
      expect(isArticleList(view(mediaType))).toBe(false);
    }
    expect(isArticleList(view('all'))).toBe(true);
  });
});
