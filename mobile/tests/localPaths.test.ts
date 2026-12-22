import { describe, expect, it } from 'vitest';
import { rebaseDocumentsUri } from '../src/domain/localPaths';

const current = 'file:///var/mobile/Containers/Data/Application/BBBB-BBBB/Documents/';
const previous = 'file:///private/var/mobile/Containers/Data/Application/AAAA-AAAA/Documents/';
describe('offline files after an iOS container relocation', () => {
  it('preserves document-relative archive and cover locations without a download', () => {
    expect(rebaseDocumentsUri(previous + 'Yomu/downloads/archives/book%20one.cbz', current))
      .toBe(current + 'Yomu/downloads/archives/book%20one.cbz');
    expect(rebaseDocumentsUri(current + 'covers/one.jpg', current)).toBe(current + 'covers/one.jpg');
  });
  it('does not rewrite network, Android, other directories or traversal paths', () => {
    for (const value of ['https://example.com/book.cbz', 'file:///data/user/com.yomu/book.cbz', previous.replace('/Documents/', '/Library/') + 'one', previous + '%2e%2e/secret', previous + 'a%2f..%2fsecret']) {
      expect(rebaseDocumentsUri(value, current)).toBe(value);
    }
  });
});
