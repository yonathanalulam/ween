import type { EditionType, LibraryItem, Series } from './models';

const EDITION_MARKERS =
  /\b(?:annual|special|one[- ]shot|omnibus|compendium|collection|tpb|hardcover|hc)\b/i;
const COLLECTION_MARKERS =
  /\b(?:omnibus|compendium|collection|tpb|hardcover|hc|vol(?:ume)?\.?\s*\d+)\b/i;

export type ParsedComicIdentity = {
  seriesName: string;
  issueLabel?: string;
  issueNumber?: number;
  publishedYear?: number;
  editionType: EditionType;
};

export function parseComicIdentity(title: string): ParsedComicIdentity {
  const normalized = title.replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
  const yearMatch = normalized.match(/\((19|20)\d{2}\)(?!.*\((19|20)\d{2}\))/);
  const publishedYear = yearMatch
    ? Number(yearMatch[0].slice(1, 5))
    : undefined;
  const withoutYear = normalized
    .replace(/\s*\((?:19|20)\d{2}\)\s*$/, '')
    .trim();
  const issueMatch = withoutYear.match(/\s+#([\d.]+(?:[A-Za-z])?)\s*$/);
  const rawIssue = issueMatch?.[1];
  const editionType: EditionType = COLLECTION_MARKERS.test(withoutYear)
    ? 'collection'
    : /\bannual\b/i.test(withoutYear)
      ? 'annual'
      : EDITION_MARKERS.test(withoutYear)
        ? 'special'
        : 'issue';

  let seriesName = issueMatch
    ? withoutYear.slice(0, issueMatch.index).trim()
    : withoutYear;
  seriesName = seriesName
    .replace(/\s*[-:]?\s*annual(?:\s+#?\d+)?\s*$/i, '')
    .replace(/\s*[-:]?\s*(?:special|one[- ]shot)(?:\s+#?\d+)?\s*$/i, '')
    .trim();

  return {
    seriesName,
    issueLabel: rawIssue
      ? `#${rawIssue}`
      : editionType !== 'issue'
        ? withoutYear.slice(seriesName.length).trim()
        : undefined,
    issueNumber: rawIssue ? Number.parseFloat(rawIssue) : undefined,
    publishedYear,
    editionType,
  };
}

export function normalizeSeriesName(name: string) {
  return name
    .toLocaleLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function suggestSeries(identity: ParsedComicIdentity, series: Series[]) {
  const needle = normalizeSeriesName(identity.seriesName);
  const matches = series.filter(
    (candidate) => normalizeSeriesName(candidate.name) === needle,
  );
  if (matches.length === 1) {
    return {
      series: matches[0],
      confidence: 0.86,
      reason: 'The normalized series title matches.',
    };
  }
  if (matches.length > 1 && identity.publishedYear) {
    const yearMatch = matches.find(
      (candidate) => candidate.startYear === identity.publishedYear,
    );
    if (yearMatch)
      return {
        series: yearMatch,
        confidence: 0.94,
        reason: 'The title and series start year match.',
      };
  }
  return {
    series: undefined,
    confidence: 0.62,
    reason: 'No confirmed series has this title yet.',
  };
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function compareLibraryItems(a: LibraryItem, b: LibraryItem) {
  const rank: Record<EditionType, number> = {
    issue: 0,
    annual: 1,
    special: 2,
    collection: 3,
  };
  const editionDelta = rank[a.editionType] - rank[b.editionType];
  if (editionDelta) return editionDelta;
  if (a.seriesPosition !== undefined || b.seriesPosition !== undefined) {
    const positionDelta =
      (a.seriesPosition ?? Number.MAX_SAFE_INTEGER) -
      (b.seriesPosition ?? Number.MAX_SAFE_INTEGER);
    if (positionDelta) return positionDelta;
  }
  if (a.issueNumber !== undefined && b.issueNumber !== undefined)
    return a.issueNumber - b.issueNumber;
  return collator.compare(
    a.issueLabel ?? a.displayTitle,
    b.issueLabel ?? b.displayTitle,
  );
}
