import { describe, expect, it } from 'vitest';
import {
  libraryCoverUri,
  nextInReadingOrder,
  recentlyReadUnfinished,
} from '../src/domain/libraryView';
import type { LibraryItem } from '../src/domain/models';

const base: LibraryItem = {
  id: 'base',
  originalTitle: 'Issue',
  displayTitle: 'Issue',
  archiveUri: 'file:///issue.cbz',
  editionType: 'issue',
  pageCount: 24,
  currentPage: 0,
  status: 'unread',
  addedAt: '2026-01-01T00:00:00.000Z',
};

describe('library reading shortcuts', () => {
  it('resumes the most recently read unfinished issue within a group', () => {
    const items: LibraryItem[] = [
      { ...base, id: 'unread' },
      {
        ...base,
        id: 'older',
        status: 'reading',
        currentPage: 5,
        lastReadAt: '2026-01-02T00:00:00.000Z',
      },
      {
        ...base,
        id: 'newer',
        status: 'reading',
        currentPage: 8,
        lastReadAt: '2026-01-04T00:00:00.000Z',
      },
    ];
    expect(nextInReadingOrder(items)?.id).toBe('newer');
  });

  it('starts the first unread issue in the supplied series or list order', () => {
    const items: LibraryItem[] = [
      { ...base, id: 'finished', status: 'completed', currentPage: 23 },
      { ...base, id: 'next' },
      { ...base, id: 'later' },
    ];
    expect(nextInReadingOrder(items)?.id).toBe('next');
  });

  it('keeps completed books out of the Continue reading shelf', () => {
    const items: LibraryItem[] = [
      {
        ...base,
        id: 'older',
        status: 'reading',
        lastReadAt: '2026-01-01T00:00:00.000Z',
      },
      {
        ...base,
        id: 'finished',
        status: 'completed',
        lastReadAt: '2026-01-03T00:00:00.000Z',
      },
      {
        ...base,
        id: 'newer',
        status: 'reading',
        lastReadAt: '2026-01-02T00:00:00.000Z',
      },
    ];
    expect(recentlyReadUnfinished(items).map((item) => item.id)).toEqual([
      'newer',
      'older',
    ]);
  });

  it('uses the saved local cover before the source image', () => {
    expect(
      libraryCoverUri({
        localCoverUri: 'file:///cover.jpg',
        coverUrl: 'https://example.com/cover.jpg',
      }),
    ).toBe('file:///cover.jpg');
  });
});
