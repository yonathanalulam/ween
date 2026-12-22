import { describe, expect, it } from 'vitest';
import {
  compareLibraryItems,
  parseComicIdentity,
  suggestSeries,
} from '../src/domain/grouping';
import type { LibraryItem, Series } from '../src/domain/models';

describe('comic identity parsing', () => {
  it('separates a regular issue from its publication year', () => {
    expect(parseComicIdentity('The Amazing Spider-Man #31 (2026)')).toEqual({
      seriesName: 'The Amazing Spider-Man',
      issueLabel: '#31',
      issueNumber: 31,
      publishedYear: 2026,
      editionType: 'issue',
    });
  });

  it('keeps annuals in the base series while labeling the edition', () => {
    expect(parseComicIdentity('Batman Annual #1 (2024)')).toEqual({
      seriesName: 'Batman',
      issueLabel: '#1',
      issueNumber: 1,
      publishedYear: 2024,
      editionType: 'annual',
    });
  });

  it('does not confuse collected volume numbers with issue numbers', () => {
    const result = parseComicIdentity(
      'Amazing Spider-Man Modern Era Epic Collection Vol. 15 – Spider-Island (2026)',
    );
    expect(result.editionType).toBe('collection');
    expect(result.issueNumber).toBeUndefined();
  });
});

describe('group suggestions', () => {
  const now = new Date().toISOString();
  const series: Series[] = [
    {
      id: 'old',
      name: 'The Amazing Spider-Man',
      startYear: 2022,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'new',
      name: 'Amazing Spider-Man',
      startYear: 2025,
      createdAt: now,
      updatedAt: now,
    },
  ];

  it('uses a matching start year only to suggest among same-title relaunches', () => {
    const result = suggestSeries(
      parseComicIdentity('The Amazing Spider-Man #1 (2025)'),
      series,
    );
    expect(result.series?.id).toBe('new');
  });

  it('never creates a confirmed assignment itself', () => {
    const result = suggestSeries(
      parseComicIdentity('Uncanny X-Men #4 (2026)'),
      series,
    );
    expect(result.series).toBeUndefined();
    expect(result.confidence).toBeLessThan(0.7);
  });
});

describe('series ordering', () => {
  const base: LibraryItem = {
    id: 'x',
    originalTitle: 'x',
    displayTitle: 'x',
    archiveUri: 'file://x.cbz',
    editionType: 'issue',
    pageCount: 1,
    currentPage: 0,
    status: 'unread',
    addedAt: new Date().toISOString(),
  };

  it('orders numbered issues naturally, then annuals, specials, and collections', () => {
    const items: LibraryItem[] = [
      { ...base, id: 'annual', editionType: 'annual', issueNumber: 1 },
      { ...base, id: 'ten', issueNumber: 10 },
      { ...base, id: 'two', issueNumber: 2 },
      { ...base, id: 'collection', editionType: 'collection' },
      { ...base, id: 'special', editionType: 'special' },
    ];
    expect(items.sort(compareLibraryItems).map((item) => item.id)).toEqual([
      'two',
      'ten',
      'annual',
      'special',
      'collection',
    ]);
  });

  it('honors confirmed manual positions inside an edition section', () => {
    const items: LibraryItem[] = [
      { ...base, id: 'one', issueNumber: 1, seriesPosition: 1 },
      { ...base, id: 'two', issueNumber: 2, seriesPosition: 0 },
      {
        ...base,
        id: 'annual',
        editionType: 'annual',
        issueNumber: 1,
        seriesPosition: 0,
      },
    ];
    expect(items.sort(compareLibraryItems).map((item) => item.id)).toEqual([
      'two',
      'one',
      'annual',
    ]);
  });
});
