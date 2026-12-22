import { afterEach, describe, expect, it, vi } from 'vitest';
import { GetComicsSource } from '../src/services/getComics/GetComicsSource';

function indexed(
  title: string,
  path: string,
  run: string,
  issue: number,
  date = '2026-08-01T00:00:00',
) {
  return {
    link: `https://getcomics.org/dc/${path}/`,
    title: { rendered: title },
    date,
    content: {
      rendered: `<p>A sufficiently long story description.</p><a href="https://readcomicsonline.ru/comic/${run}/${issue}">READ ONLINE</a>`,
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('publication run discovery', () => {
  it('scans every bounded index page, filters exact titles, and verifies the stable run id', async () => {
    const indexPages = {
      1: [
        indexed('Batman #13 (2026)', 'batman-13-2026', 'batman-2025', 13),
        indexed(
          'Absolute Batman #23 (2026)',
          'absolute-batman-23-2026',
          'absolute-batman-2024',
          23,
        ),
        indexed('Batman #163 (2026)', 'batman-163-2026', 'batman-2025', 163),
      ],
      2: [
        indexed(
          'Batman #1 (2025)',
          'batman-1-2025',
          'batman-2025',
          1,
          '2025-09-01T00:00:00',
        ),
        indexed('Batman #12 (2026)', 'batman-12-2026', 'batman-2025', 12),
        indexed(
          'Batman – The Brave and the Bold (TPB) (2026)',
          'batman-brave-bold-tpb-2026',
          'batman-brave-bold-2025',
          1,
        ),
      ],
    };
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.includes('/wp-json/wp/v2/posts')) {
        const slug = url.searchParams.get('slug');
        if (slug) {
          const result =
            slug === 'batman-2-2025'
              ? [
                  indexed(
                    'Batman #2 (2025)',
                    'batman-2-2025',
                    'batman-2025',
                    2,
                    '2025-10-01T00:00:00',
                  ),
                ]
              : [];
          return new Response(JSON.stringify(result), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        const page = Number(url.searchParams.get('page') ?? 1) as 1 | 2;
        return new Response(JSON.stringify(indexPages[page]), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'x-wp-totalpages': '2',
          },
        });
      }
      return new Response('missing', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await new GetComicsSource().discoverSeries(
      'readcomicsonline:batman-2025',
      'Batman',
    );

    expect(
      result?.issues
        .map((issue) => issue.issueNumber)
        .sort((a, b) => (a ?? 0) - (b ?? 0)),
    ).toEqual([1, 2, 12, 13]);
    expect(result?.sourceKey).toBe('readcomicsonline:batman-2025');
    expect(
      fetchMock.mock.calls.filter(([input]) => {
        const url = new URL(String(input));
        return (
          url.pathname.includes('/wp-json/wp/v2/posts') &&
          !url.searchParams.has('slug')
        );
      }),
    ).toHaveLength(2);
    expect(
      fetchMock.mock.calls.every(([url]) =>
        String(url).includes('/wp-json/wp/v2/posts'),
      ),
    ).toBe(true);
  });

  it.runIf(Boolean(process.env.YOMU_LIVE_SERIES_KEY))(
    'discovers a live exact run in one pass',
    async () => {
      const key = process.env.YOMU_LIVE_SERIES_KEY!;
      const name = process.env.YOMU_LIVE_SERIES_NAME ?? 'Batman';
      const result = await new GetComicsSource().discoverSeries(key, name);
      expect(result?.sourceKey).toBe(key);
      expect(result?.issues.length).toBeGreaterThan(1);
      if (key === 'readcomicsonline:batman-2025') {
        const numbers = [
          ...new Set(result?.issues.map((issue) => issue.issueNumber)),
        ].sort((a, b) => (a ?? 0) - (b ?? 0));
        expect(numbers).toEqual(
          expect.arrayContaining(
            Array.from({ length: 13 }, (_, index) => index + 1),
          ),
        );
      }
    },
    120_000,
  );
});
