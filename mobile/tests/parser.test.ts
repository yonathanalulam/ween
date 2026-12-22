import { describe, expect, it } from 'vitest';
import {
  hasNextPage,
  parseDetails,
  parseListing,
  parsePostIndex,
} from '../src/services/getComics/parser';

describe('GetComics parsing', () => {
  it('parses the structured post index and decodes title entities', () => {
    expect(
      parsePostIndex([
        {
          link: 'https://getcomics.org/dc/batman-13-2026/',
          title: { rendered: 'Batman &#35;13 (2026)' },
          date: '2026-09-02T00:00:00',
        },
      ])[0],
    ).toMatchObject({
      title: 'Batman #13 (2026)',
      year: 2026,
      publisher: 'DC',
      postedAt: '2026-09-02T00:00:00',
    });
  });

  it('parses listing cards and skips editorial posts', () => {
    const html = `
      <article class="post type-post">
        <a><img src="https://img.test/batman.jpg" /></a>
        <h2 class="post-title"><a href="https://getcomics.org/dc/batman-4-2026/">Batman #4 (2026)</a></h2>
        <div class="post-excerpt"><p>A detective story.</p></div>
      </article>
      <article class="post type-post"><h2><a href="https://getcomics.org/news/discord/">Discord Channel!</a></h2></article>
      <a class="pagination-button pagination-older" href="/page/2/">Older Posts</a>`;
    const result = parseListing(html);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      title: 'Batman #4 (2026)',
      publisher: 'DC',
      year: 2026,
    });
    expect(result[0].coverUrl).toBe('https://img.test/batman.jpg');
    expect(hasNextPage(html)).toBe(true);
  });

  it('classifies direct redirects separately from interactive hosts', () => {
    const html = `
      <html><head><meta property="og:image" content="https://img.test/spidey.jpg" /></head><body>
      <article><h1 class="post-title">The Amazing Spider-Man #1 (2025)</h1>
      <div class="post-contents">
        <p>The next era of Amazing Spider-Man begins with a new mystery in New York City.</p>
        <p>Language : English | Image Format : JPG | Year : 2025 | Size : 84 MB</p>
        <a class="aio-red" href="https://getcomics.org/dls/opaque-token">DOWNLOAD NOW</a>
        <a class="aio-blue" href="https://1024terabox.com/s/file">TERABOX</a>
        <a href="https://readcomicsonline.ru/comic/amazing-spider-man-2025/1">READ ONLINE</a>
      </div></article></body></html>`;
    const result = parseDetails(
      html,
      'https://getcomics.org/marvel/spider-man/',
    );
    expect(result.coverUrl).toBe('https://img.test/spidey.jpg');
    expect(result.downloadOptions.map((option) => option.kind)).toEqual([
      'direct',
      'external',
    ]);
    expect(
      result.downloadOptions.some((option) =>
        /read online/i.test(option.label),
      ),
    ).toBe(false);
    expect(result.readOnlineUrl).toBe(
      'https://readcomicsonline.ru/comic/amazing-spider-man-2025/1',
    );
    expect(result.sourceSeriesKey).toBe(
      'readcomicsonline:amazing-spider-man-2025',
    );
  });
});
