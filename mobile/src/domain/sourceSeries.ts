import { parseComicIdentity } from './grouping';
import type {
  ComicDetails,
  ComicSummary,
  SourceSeriesCandidate,
  SourceSeriesIssue,
} from './models';

const SOURCE_PREFIX = 'readcomicsonline:';

export function sourceSeriesKeyFromUrl(url?: string) {
  if (!url) return undefined;
  try {
    const match = new URL(url).pathname.match(/\/comic\/([^/?#]+)(?:\/|$)/i);
    return match?.[1]
      ? `${SOURCE_PREFIX}${decodeURIComponent(match[1]).toLowerCase()}`
      : undefined;
  } catch {
    return undefined;
  }
}

export function sourceSeriesSlug(sourceKey: string) {
  return sourceKey.startsWith(SOURCE_PREFIX)
    ? sourceKey.slice(SOURCE_PREFIX.length)
    : sourceKey;
}

export function sourceSeriesStartYear(sourceKey: string) {
  const match = sourceSeriesSlug(sourceKey).match(/(?:^|-)((?:19|20)\d{2})$/);
  return match ? Number(match[1]) : undefined;
}

type SourceIdentifiedComic = ComicSummary & { readOnlineUrl?: string };

export function sourceSeriesCandidateFromSummary(
  details: SourceIdentifiedComic,
): SourceSeriesCandidate | null {
  const sourceKey =
    details.sourceSeriesKey ?? sourceSeriesKeyFromUrl(details.readOnlineUrl);
  if (!sourceKey) return null;
  const identity = parseComicIdentity(details.title);
  const discoveredAt = new Date().toISOString();
  const issue: SourceSeriesIssue = {
    id: details.id,
    sourceUrl: details.sourceUrl,
    title: details.title,
    coverUrl: details.coverUrl,
    excerpt: details.excerpt,
    year: details.year,
    publisher: details.publisher,
    postedAt: details.postedAt,
    issueLabel: identity.issueLabel,
    issueNumber: identity.issueNumber,
    editionType: identity.editionType,
    discoveredAt,
  };
  return {
    source: 'getcomics',
    sourceKey,
    name: identity.seriesName,
    publisher: details.publisher,
    startYear: sourceSeriesStartYear(sourceKey),
    coverUrl: details.coverUrl,
    issues: [issue],
  };
}

export function sourceSeriesCandidateFromDetails(details: ComicDetails) {
  return sourceSeriesCandidateFromSummary(details);
}

export function groupSourceSeries(details: SourceIdentifiedComic[]) {
  const groups = new Map<string, SourceSeriesCandidate>();
  const ungrouped: SourceIdentifiedComic[] = [];
  for (const detail of details) {
    const candidate = sourceSeriesCandidateFromSummary(detail);
    if (!candidate) {
      ungrouped.push(detail);
      continue;
    }
    const existing = groups.get(candidate.sourceKey);
    if (!existing) {
      groups.set(candidate.sourceKey, candidate);
      continue;
    }
    if (!existing.issues.some((issue) => issue.id === candidate.issues[0].id))
      existing.issues.push(candidate.issues[0]);
    existing.coverUrl ??= candidate.coverUrl;
  }
  return { groups: [...groups.values()], ungrouped };
}
