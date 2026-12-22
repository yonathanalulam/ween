import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DownloadJob } from '../src/domain/models';

const mocks = vi.hoisted(() => ({
  listDownloads: vi.fn(), saveDownload: vi.fn(), listItems: vi.fn(),
  status: vi.fn(), importFile: vi.fn(),
}));
vi.mock('../src/data/SQLiteLibraryRepository', () => ({ libraryRepository: mocks }));
vi.mock('../src/services/library/importComic', () => ({ importCompletedDownload: mocks.importFile }));
vi.mock('../src/services/downloads/AndroidDownloadService', () => ({ downloadService: mocks }));
import { reconcileDownloads } from '../src/services/downloads/reconcileDownloads';
import { findExistingCopy } from '../src/services/downloads/existingCopy';

const job: DownloadJob = {
  id: 'job', comicId: 'comic', title: 'Book', sourceUrl: 'https://example.com/file',
  destinationUri: 'file:///book.unknown', fileName: 'book.unknown',
  state: 'completed', progress: 1, bytesDownloaded: 32,
  createdAt: '2026-09-25', updatedAt: '2026-09-25',
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.listItems.mockResolvedValue([]);
  mocks.listDownloads.mockResolvedValue([job]);
});

describe('download completion independent of reading', () => {
  it('retains an unsupported file as completed without obscuring its reading error', async () => {
    mocks.importFile.mockRejectedValue(new Error('Unsupported file format'));
    const result = await reconcileDownloads();
    expect(result.jobs[0]).toMatchObject({ ...job, updatedAt: expect.any(String), readable: false, error: 'Unsupported file format' });
    expect(result.libraryChanged).toBe(false);
    expect(mocks.saveDownload).toHaveBeenCalledWith(expect.objectContaining({ state: 'completed', destinationUri: job.destinationUri }));
  });
  it('does not repeatedly extract or inspect already checked files', async () => {
    mocks.listDownloads.mockResolvedValue([{ ...job, readable: false }, { ...job, id: 'readable', readable: true }]);
    await reconcileDownloads();
    expect(mocks.importFile).not.toHaveBeenCalled();
  });
  it('imports a supported file once after Android completes the transfer', async () => {
    mocks.listDownloads.mockResolvedValue([{ ...job, state: 'running' }]);
    mocks.status.mockResolvedValue(job);
    mocks.importFile.mockResolvedValue({ id: 'local', fileFormat: 'pdf' });
    const result = await reconcileDownloads();
    expect(result.jobs[0]).toMatchObject({ state: 'completed', readable: true, detectedFormat: 'pdf' });
    expect(result.libraryChanged).toBe(true);
  });
  it('returns the saved unsupported copy to prevent another download', async () => {
    mocks.listDownloads.mockResolvedValue([{ ...job, readable: false }]);
    expect(await findExistingCopy(job.comicId, job.sourceUrl)).toMatchObject({ completedJob: { id: job.id } });
  });
});
