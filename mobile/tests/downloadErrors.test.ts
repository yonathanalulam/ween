import { describe, expect, it } from 'vitest';
import { describeDownloadError } from '../src/services/downloads/errorMessages';

describe('download archive errors', () => {
  it('explains that RAR5 is supported after a full download', () => {
    const description = describeDownloadError(
      new Error('UnsupportedRarV5Exception'),
    );

    expect(description.kind).toBe('archive');
    expect(description.message).toContain('CBR/RAR4/RAR5');
    expect(description.message).toContain('file is incomplete');
  });

  it('distinguishes CBR reading from CBZ page streaming', () => {
    const description = describeDownloadError(
      new Error('This copy is a CBR archive. Read now supports CBZ copies'),
    );

    expect(description.title).toBe('Download this comic before reading');
    expect(description.message).toContain('page-by-page reading');
  });

  it('explains encrypted archive rejection', () => {
    const description = describeDownloadError(
      new Error('Encrypted RAR archives are not supported'),
    );

    expect(description.title).toBe('This archive is password-protected');
    expect(description.canChooseAnother).toBe(true);
  });

  it('identifies a host response that is not an archive', () => {
    const description = describeDownloadError(
      new Error('The downloaded file is an HTML web page'),
    );

    expect(description.kind).toBe('archive');
    expect(description.message).toContain('CBZ/ZIP');
  });
});
