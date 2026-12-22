import { parse } from 'node-html-parser';
import type {
  ComicDetails,
  ComicSummary,
  DownloadOption,
  Publisher,
} from '@/domain/models';
import { sourceSeriesKeyFromUrl } from '../../domain/sourceSeries';

const BASE_URL = 'https://getcomics.org';

function absoluteUrl(value?: string | null) {
  if (!value) return undefined;
  try {
    return new URL(value, BASE_URL).toString();
  } catch {
    return undefined;
  }
}

function clean(value?: string | null) {
  return value?.replace(/\s+/g, ' ').trim() ?? '';
}

function publisherFor(url: string, text: string): Publisher {
  const haystack = `${url} ${text}`.toLowerCase();
  if (haystack.includes('/marvel/') || haystack.includes('marvel comics'))
    return 'Marvel';
  if (haystack.includes('/dc/') || haystack.includes('dc comics')) return 'DC';
  if (haystack.includes('image comics')) return 'Image';
  return 'Other';
}

function idFromUrl(url: string) {
  return url
    .replace(/^https?:\/\/(?:www\.)?getcomics\.(?:org|info)\//, '')
    .replace(/\/$/, '')
    .replace(/[^a-z0-9]+/gi, '-');
}

function readCover(node: ReturnType<typeof parse>) {
  const image = node.querySelector(
    '.post-contents img, .post-content img, article img, .featured-image img, img',
  );
  return absoluteUrl(
    image?.getAttribute('data-lazy-src') ??
      image?.getAttribute('data-src') ??
      image?.getAttribute('src'),
  );
}

export function parsePostIndex(payload: unknown): ComicSummary[] {
  if (!Array.isArray(payload)) return [];
  const seen = new Set<string>();
  const items: ComicSummary[] = [];
  for (const value of payload) {
    if (!value || typeof value !== 'object') continue;
    const post = value as {
      link?: unknown;
      title?: { rendered?: unknown };
      date?: unknown;
      content?: { rendered?: unknown };
    };
    const sourceUrl = absoluteUrl(
      typeof post.link === 'string' ? post.link : undefined,
    );
    const rendered =
      typeof post.title?.rendered === 'string' ? post.title.rendered : '';
    const title = clean(parse(`<span>${rendered}</span>`).textContent);
    if (!sourceUrl || !title || seen.has(sourceUrl)) continue;
    seen.add(sourceUrl);
    const renderedContent =
      typeof post.content?.rendered === 'string' ? post.content.rendered : '';
    const content = parse(renderedContent);
    const readOnlineUrl = content
      .querySelectorAll('a')
      .map((anchor) => ({
        label: clean(anchor.textContent),
        url: absoluteUrl(anchor.getAttribute('href')),
      }))
      .find(
        (anchor) =>
          /read online/i.test(anchor.label) ||
          /readcomicsonline\./i.test(anchor.url ?? ''),
      )?.url;
    const yearMatch = title.match(/\((19|20)\d{2}\)/);
    const excerpt = clean(content.querySelector('p')?.textContent);
    items.push({
      id: idFromUrl(sourceUrl),
      sourceUrl,
      title,
      coverUrl: readCover(content),
      excerpt: excerpt || undefined,
      year: yearMatch ? Number(yearMatch[0].slice(1, 5)) : undefined,
      publisher: publisherFor(sourceUrl, title),
      postedAt: typeof post.date === 'string' ? post.date : undefined,
      sourceSeriesKey: sourceSeriesKeyFromUrl(readOnlineUrl),
    });
  }
  return items;
}

export function parseListing(html: string): ComicSummary[] {
  const root = parse(html);
  const candidates = root.querySelectorAll(
    'article, .post, .post-item, .type-post',
  );
  const seen = new Set<string>();
  const items: ComicSummary[] = [];

  for (const candidate of candidates) {
    const anchor = candidate.querySelector(
      'h1 a, h2 a, h3 a, .post-title a, .entry-title a',
    );
    const title = clean(anchor?.textContent);
    const sourceUrl = absoluteUrl(anchor?.getAttribute('href'));
    if (!title || !sourceUrl || seen.has(sourceUrl)) continue;
    if (/discord|site update|support getcomics|how to download/i.test(title))
      continue;
    seen.add(sourceUrl);
    const yearMatch = title.match(/\((19|20)\d{2}\)/);
    const excerpt = clean(
      candidate.querySelector(
        '.post-excerpt, .entry-summary, .post-content p, .post-contents p',
      )?.textContent,
    );
    items.push({
      id: idFromUrl(sourceUrl),
      sourceUrl,
      title,
      coverUrl: readCover(candidate as ReturnType<typeof parse>),
      excerpt,
      year: yearMatch ? Number(yearMatch[0].slice(1, 5)) : undefined,
      publisher: publisherFor(sourceUrl, candidate.textContent),
      postedAt: clean(
        candidate.querySelector('time')?.getAttribute('datetime') ??
          candidate.querySelector('time')?.textContent,
      ),
    });
  }

  return items;
}

const EXTERNAL_HOSTS =
  /(?:terabox|mega\.|mediafire|pixeldrain|vikingfile|datanodes|rootz|fileq|drive\.google|dropbox)/i;
const DOWNLOAD_LABEL =
  /(?:download now|terabox|mega|mediafire|pixeldrain|vikingfile|datanodes|rootz|fileq|google drive)/i;

function optionKind(url: string, label: string): DownloadOption['kind'] {
  if (EXTERNAL_HOSTS.test(url) || EXTERNAL_HOSTS.test(label)) return 'external';
  return 'direct';
}

export function parseDetails(html: string, sourceUrl: string): ComicDetails {
  const root = parse(html);
  const article =
    root.querySelector('.post-contents') ??
    root.querySelector('article') ??
    root.querySelector('.post-body') ??
    root;
  const title =
    clean(
      (
        root.querySelector('h1.post-title') ??
        root.querySelector('h1') ??
        root.querySelector('.entry-title') ??
        root.querySelector('.post-title')
      )?.textContent,
    ) || 'Untitled comic';
  const yearMatch = title.match(/\((19|20)\d{2}\)/);
  const paragraphs = article
    .querySelectorAll('.post-contents p, .post-content p, .entry-content p, p')
    .map((paragraph) => clean(paragraph.textContent))
    .filter(
      (paragraph) =>
        paragraph.length > 30 &&
        !/if you have any difficulties|all of the comic files|want to see all/i.test(
          paragraph,
        ),
    );
  const fullText = clean(article.textContent);
  const sizeMatch = fullText.match(
    /Size\s*:\s*([^|\n]+?)(?=DOWNLOAD|Language|Image Format|$)/i,
  );
  const languageMatch = fullText.match(/Language\s*:\s*([^|]+)/i);
  const formatMatch = fullText.match(/Image Format\s*:\s*([^|]+)/i);
  const readOnlineUrl = article
    .querySelectorAll('a')
    .map((anchor) => ({
      label: clean(anchor.textContent),
      url: absoluteUrl(anchor.getAttribute('href')),
    }))
    .find(
      (anchor) =>
        /read online/i.test(anchor.label) ||
        /readcomicsonline\./i.test(anchor.url ?? ''),
    )?.url;

  const options: DownloadOption[] = [];
  const seen = new Set<string>();
  for (const anchor of article.querySelectorAll('a')) {
    const label = clean(anchor.textContent);
    const url = absoluteUrl(anchor.getAttribute('href'));
    if (
      !url ||
      !DOWNLOAD_LABEL.test(label) ||
      /read online/i.test(label) ||
      seen.has(url)
    )
      continue;
    seen.add(url);
    let host = 'Direct';
    try {
      host = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      /* handled by absoluteUrl */
    }
    options.push({
      id: `${idFromUrl(sourceUrl)}-${options.length}`,
      label,
      host,
      url,
      sizeLabel: clean(sizeMatch?.[1]),
      kind: optionKind(url, label),
    });
  }

  return {
    id: idFromUrl(sourceUrl),
    sourceUrl,
    title,
    coverUrl:
      absoluteUrl(
        root
          .querySelector('meta[property="og:image"]')
          ?.getAttribute('content'),
      ) ?? readCover(article as ReturnType<typeof parse>),
    description: paragraphs[0] ?? '',
    excerpt: paragraphs[0],
    year: yearMatch ? Number(yearMatch[0].slice(1, 5)) : undefined,
    publisher: publisherFor(sourceUrl, article.textContent),
    language: clean(languageMatch?.[1]),
    imageFormat: clean(formatMatch?.[1]),
    readOnlineUrl,
    sourceSeriesKey: sourceSeriesKeyFromUrl(readOnlineUrl),
    downloadOptions: options,
  };
}

export function hasNextPage(html: string) {
  const root = parse(html);
  return Boolean(
    root.querySelector(
      'a.next, .next.page-numbers, a[rel="next"], .pagination .older, a.pagination-older',
    ),
  );
}
