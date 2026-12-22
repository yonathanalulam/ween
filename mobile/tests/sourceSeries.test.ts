import { describe, expect, it } from 'vitest';
import {
  groupSourceSeries,
  sourceSeriesCandidateFromDetails,
  sourceSeriesKeyFromUrl,
} from '../src/domain/sourceSeries';
import type { ComicDetails } from '../src/domain/models';

function detail(
  title: string,
  issue: number,
  run = 'batman-2025',
): ComicDetails {
  return {
    id: `batman-${issue}`,
    sourceUrl: `https://getcomics.org/dc/batman-${issue}/`,
    title,
    publisher: 'DC',
    year: 2026,
    description: '',
    readOnlineUrl: `https://readcomicsonline.ru/comic/${run}/${issue}`,
    sourceSeriesKey: `readcomicsonline:${run}`,
    downloadOptions: [],
  };
}

describe('source series identity', () => {
  it('extracts a stable publication run key from a reader URL', () => {
    expect(
      sourceSeriesKeyFromUrl(
        'https://readcomicsonline.ru/comic/batman-2025/13',
      ),
    ).toBe('readcomicsonline:batman-2025');
  });

  it('uses the run start year rather than an issue publication year', () => {
    const candidate = sourceSeriesCandidateFromDetails(
      detail('Batman #13 (2026)', 13),
    );
    expect(candidate).toMatchObject({
      name: 'Batman',
      startYear: 2025,
      sourceKey: 'readcomicsonline:batman-2025',
    });
  });

  it('keeps separate relaunches apart and groups exact run matches', () => {
    const result = groupSourceSeries([
      detail('Batman #12 (2026)', 12),
      detail('Batman #13 (2026)', 13),
      detail('Batman #1 (2022)', 1, 'batman-2022'),
    ]);
    expect(result.groups).toHaveLength(2);
    expect(
      result.groups.find((group) => group.sourceKey.endsWith('2025'))?.issues,
    ).toHaveLength(2);
    expect(
      result.groups.find((group) => group.sourceKey.endsWith('2022'))?.issues,
    ).toHaveLength(1);
  });
});
