import type {
  ComicDetails,
  ComicSummary,
  DownloadOption,
  PageResult,
  SourceSeriesCandidate,
} from '@/domain/models';
import type { ComicSource } from '@/services/contracts';
import { normalizeSeriesName, parseComicIdentity } from '../../domain/grouping';
import {
  groupSourceSeries,
  sourceSeriesSlug,
  sourceSeriesStartYear,
} from '../../domain/sourceSeries';
import {
  hasNextPage,
  parseDetails,
  parseListing,
  parsePostIndex,
} from './parser';

const BASE_URL = 'https://getcomics.org';
const CACHE_TTL = 5 * 60 * 1000;

type CacheValue<T> = { value: T; expiresAt: number };
type PostIndexPage = { items: ComicSummary[]; totalPages: number };

export class SourceUnavailableError extends Error {}

export class GetComicsSource implements ComicSource {
  private cache = new Map<string, CacheValue<unknown>>();

  private async fetchWithRetry(url: string, accept: string) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await fetch(url, {
          headers: {
            Accept: accept,
            'User-Agent': 'Yomu/0.1 (personal comic reader)',
          },
        });
        if (!response.ok)
          throw new SourceUnavailableError(
            `GetComics returned ${response.status}.`,
          );
        return response;
      } catch (error) {
        lastError = error;
      }
    }
    if (lastError instanceof SourceUnavailableError) throw lastError;
    throw new SourceUnavailableError(
      lastError instanceof Error
        ? lastError.message
        : 'Could not reach GetComics.',
    );
  }

  private async request(url: string) {
    const cached = this.cache.get(url) as CacheValue<string> | undefined;
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    const response = await this.fetchWithRetry(
      url,
      'text/html,application/xhtml+xml',
    );
    const html = await response.text();
    this.cache.set(url, { value: html, expiresAt: Date.now() + CACHE_TTL });
    return html;
  }

  private async requestPostIndex(url: string): Promise<PostIndexPage> {
    const key = `post-index:${url}`;
    const cached = this.cache.get(key) as CacheValue<PostIndexPage> | undefined;
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    const response = await this.fetchWithRetry(url, 'application/json');
    const value = {
      items: parsePostIndex(await response.json()),
      totalPages: Math.max(
        1,
        Number(response.headers.get('x-wp-totalpages')) || 1,
      ),
    };
    this.cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL });
    return value;
  }

  private async indexedSeriesCandidates(name: string, startYear?: number) {
    const pageUrl = (page: number) => {
      const params = new URLSearchParams({
        search: name,
        orderby: 'date',
        order: 'desc',
        per_page: '100',
        page: String(page),
        _fields: 'link,title,date,content',
      });
      params.append('search_columns[]', 'post_title');
      if (startYear) params.set('after', `${startYear}-01-01T00:00:00Z`);
      return `${BASE_URL}/wp-json/wp/v2/posts?${params.toString()}`;
    };

    const first = await this.requestPostIndex(pageUrl(1));
    const pageCount = Math.min(first.totalPages, 50);
    const pages: PostIndexPage[] = [first];
    const concurrency = 4;
    for (let page = 2; page <= pageCount; page += concurrency) {
      const numbers = Array.from(
        { length: Math.min(concurrency, pageCount - page + 1) },
        (_, offset) => page + offset,
      );
      pages.push(
        ...(await Promise.all(
          numbers.map((number) => this.requestPostIndex(pageUrl(number))),
        )),
      );
    }

    const normalizedName = normalizeSeriesName(name);
    const seen = new Set<string>();
    return pages
      .flatMap((entry) => entry.items)
      .filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        const identity = parseComicIdentity(item.title);
        return (
          normalizeSeriesName(identity.seriesName) === normalizedName &&
          identity.editionType !== 'collection'
        );
      });
  }

  private async numberedBackfill(
    items: ComicSummary[],
    name: string,
    sourceKey: string,
    startYear?: number,
  ) {
    const regular = items
      .map((item) => ({ item, identity: parseComicIdentity(item.title) }))
      .filter(
        ({ item, identity }) =>
          item.sourceSeriesKey === sourceKey &&
          identity.editionType === 'issue' &&
          Number.isInteger(identity.issueNumber) &&
          (identity.issueNumber ?? 0) > 0,
      );
    const numbers = [
      ...new Set(regular.map(({ identity }) => identity.issueNumber!)),
    ].sort((a, b) => a - b);
    if (!numbers.length) return { items, ceiling: undefined };

    let ceiling = numbers[0];
    for (const number of numbers.slice(1)) {
      if (number - ceiling > 25) break;
      ceiling = number;
    }
    if (ceiling > 250) return { items, ceiling };

    const template =
      regular.find(({ identity }) => identity.issueNumber === ceiling) ??
      regular[0];
    const templateYear = template.identity.publishedYear;
    if (!templateYear) return { items, ceiling };
    const templateUrl = new URL(template.item.sourceUrl);
    const segment =
      templateUrl.pathname.split('/').filter(Boolean).at(-1) ?? '';
    const suffix = `-${template.identity.issueNumber}-${templateYear}`;
    if (!segment.endsWith(suffix)) return { items, ceiling };
    const slug = segment.slice(0, -suffix.length);
    const directory = templateUrl.pathname.slice(
      0,
      templateUrl.pathname.lastIndexOf(segment),
    );
    const years = [
      ...new Set([
        ...regular
          .map(({ identity }) => identity.publishedYear)
          .filter((year): year is number => Boolean(year)),
        ...(startYear ? [startYear] : []),
      ]),
    ].sort((a, b) => b - a);
    const knownNumbers = new Set(numbers.filter((number) => number <= ceiling));
    const missing = Array.from(
      { length: ceiling },
      (_, index) => index + 1,
    ).filter((issue) => !knownNumbers.has(issue));
    const found: ComicSummary[] = [];
    const concurrency = 3;
    for (let index = 0; index < missing.length; index += concurrency) {
      const batch = missing.slice(index, index + concurrency);
      const results = await Promise.all(
        batch.map(async (issue) => {
          for (const year of years) {
            const postSlug = `${slug}-${issue}-${year}`;
            const params = new URLSearchParams({
              slug: postSlug,
              _fields: 'link,title,date,content',
            });
            let page: PostIndexPage;
            try {
              page = await this.requestPostIndex(
                `${BASE_URL}/wp-json/wp/v2/posts?${params.toString()}`,
              );
            } catch {
              continue;
            }
            const match = page.items.find(
              (item) =>
                item.sourceSeriesKey === sourceKey &&
                normalizeSeriesName(
                  parseComicIdentity(item.title).seriesName,
                ) === normalizeSeriesName(name),
            );
            if (match) return match;
          }
          return undefined;
        }),
      );
      found.push(
        ...results.filter((item): item is ComicSummary => Boolean(item)),
      );
    }
    return { items: [...items, ...found], ceiling };
  }

  async browse(
    page = 1,
    publisher?: string,
  ): Promise<PageResult<ComicSummary>> {
    const path =
      publisher === 'Marvel'
        ? '/cat/marvel/'
        : publisher === 'DC'
          ? '/cat/dc/'
          : publisher === 'Image'
            ? '/tag/image-comics/'
            : '/';
    const url = `${BASE_URL}${path}${page > 1 ? `page/${page}/` : ''}`;
    const html = await this.request(url);
    return { items: parseListing(html), page, hasNextPage: hasNextPage(html) };
  }

  async search(query: string, page = 1): Promise<PageResult<ComicSummary>> {
    const url = `${BASE_URL}${page > 1 ? `/page/${page}/` : '/'}?s=${encodeURIComponent(query.trim())}`;
    const html = await this.request(url);
    return { items: parseListing(html), page, hasNextPage: hasNextPage(html) };
  }

  async getDetails(sourceUrl: string): Promise<ComicDetails> {
    return parseDetails(await this.request(sourceUrl), sourceUrl);
  }

  async groupIssues(items: ComicSummary[]) {
    const details: ComicDetails[] = [];
    const failed: ComicSummary[] = [];
    const concurrency = 4;
    for (let index = 0; index < items.length; index += concurrency) {
      const batch = items.slice(index, index + concurrency);
      const settled = await Promise.allSettled(
        batch.map(async (item) => {
          let lastError: unknown;
          for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
              return await this.getDetails(item.sourceUrl);
            } catch (error) {
              lastError = error;
            }
          }
          throw lastError;
        }),
      );
      settled.forEach((result, offset) => {
        if (result.status === 'fulfilled') details.push(result.value);
        else failed.push(batch[offset]);
      });
    }
    const grouped = groupSourceSeries(details);
    return {
      groups: grouped.groups,
      ungrouped: [...grouped.ungrouped, ...failed],
    };
  }

  async discoverSeries(
    sourceKey: string,
    name: string,
  ): Promise<SourceSeriesCandidate | null> {
    try {
      const candidates = await this.indexedSeriesCandidates(
        name,
        sourceSeriesStartYear(sourceKey),
      );
      const backfill = await this.numberedBackfill(
        candidates,
        name,
        sourceKey,
        sourceSeriesStartYear(sourceKey),
      );
      const grouped = groupSourceSeries(backfill.items);
      const exact = grouped.groups.find(
        (group) => group.sourceKey === sourceKey,
      );
      if (exact) {
        exact.issues = exact.issues.filter(
          (issue) =>
            issue.editionType !== 'issue' ||
            issue.issueNumber === undefined ||
            backfill.ceiling === undefined ||
            issue.issueNumber <= backfill.ceiling,
        );
        return exact;
      }
    } catch {
      // Fall back to the public HTML search when the WordPress index is unavailable.
    }

    const queries = [sourceSeriesSlug(sourceKey), name];
    const seen = new Map<string, ComicSummary>();
    for (const query of queries) {
      for (let page = 1; page <= 5; page += 1) {
        const result = await this.search(query, page);
        result.items.forEach((item) => seen.set(item.id, item));
        if (!result.hasNextPage) break;
      }
      const grouped = await this.groupIssues([...seen.values()]);
      const match = grouped.groups.find(
        (group) => group.sourceKey === sourceKey,
      );
      if (match && (match.issues.length > 1 || query === name)) return match;
    }
    const grouped = await this.groupIssues([...seen.values()]);
    return (
      grouped.groups.find((group) => group.sourceKey === sourceKey) ?? null
    );
  }

  async resolveDownload(option: DownloadOption): Promise<DownloadOption> {
    return option;
  }
}

export const getComicsSource = new GetComicsSource();
