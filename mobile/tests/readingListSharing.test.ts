import { describe, expect, it } from 'vitest';
import {
  decodeSharedReadingList,
  encodeSharedReadingList,
  sharedReadingListLink,
} from '../src/services/lists/readingListSharing';

const payload = {
  version: 1 as const,
  name: 'Invincible reading order',
  description: 'A shared run',
  items: [
    {
      sourceId: 'issue-1',
      sourceUrl: 'https://getcomics.org/issue-1',
      title: 'Invincible #1 (2003)',
      publisher: 'Image' as const,
      year: 2003,
      editionType: 'issue' as const,
      position: 0,
    },
  ],
};

describe('reading list sharing', () => {
  it('round-trips a code', () => {
    expect(decodeSharedReadingList(encodeSharedReadingList(payload))).toEqual(
      payload,
    );
  });

  it('round-trips an app link', () => {
    const withPercent = {
      ...payload,
      name: '100% reading order',
      items: [{ ...payload.items[0], title: 'Invincible #1 (2003) 100%' }],
    };
    expect(
      decodeSharedReadingList(sharedReadingListLink(withPercent)),
    ).toEqual(withPercent);
  });

  it('accepts the encoded query value passed by Expo Router', () => {
    const code = encodeSharedReadingList(payload);
    expect(decodeSharedReadingList(code.slice('YOMU-LIST-1:'.length))).toEqual(
      payload,
    );
  });

  it('rejects malformed input', () => {
    expect(() => decodeSharedReadingList('YOMU-LIST-1:not-json')).toThrow(
      'invalid or incomplete',
    );
  });
});
