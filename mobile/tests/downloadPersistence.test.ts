/// <reference types="node" />
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DownloadJob, LibraryItem } from '../src/domain/models';

vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const connection = new DatabaseSync(':memory:');
  const db = {
    execAsync: async (sql: string) => connection.exec(sql),
    runAsync: async (sql: string, ...params: any[]) => connection.prepare(sql).run(...params),
    getAllAsync: async (sql: string, ...params: any[]) => connection.prepare(sql).all(...params),
    getFirstAsync: async (sql: string, ...params: any[]) => connection.prepare(sql).get(...params),
    withTransactionAsync: async (run: () => Promise<void>) => {
      connection.exec('BEGIN');
      try { await run(); connection.exec('COMMIT'); }
      catch (error) { connection.exec('ROLLBACK'); throw error; }
    },
  };
  return { openDatabaseAsync: async () => db };
});

import { libraryRepository } from '../src/data/SQLiteLibraryRepository';
import { getDatabase } from '../src/data/database';

const job: DownloadJob = {
  id: 'job', nativeId: '123', comicId: 'comic', title: 'Test #1',
  sourceUrl: 'https://example.com/download', sourcePageUrl: 'https://example.com/comic',
  destinationUri: 'file:///comics/book.weird', fileName: 'book.weird',
  mimeType: 'application/x-unrecognized', state: 'queued', progress: 0,
  bytesDownloaded: 0, createdAt: '2026-09-25', updatedAt: '2026-09-25',
};

beforeEach(async () => {
  const db = await getDatabase();
  await db.execAsync('DELETE FROM downloads; DELETE FROM library_items;');
});

describe('download and library SQL against the migrated database', () => {
  it('inserts a job with arbitrary format metadata and updates completed reader status', async () => {
    await libraryRepository.saveDownload(job);
    expect((await libraryRepository.listDownloads())[0]).toMatchObject(job);
    await libraryRepository.saveDownload({ ...job, state: 'completed', progress: 1, readable: false, error: 'Reader unavailable' });
    expect((await libraryRepository.listDownloads())[0]).toMatchObject({
      state: 'completed', readable: false, fileName: 'book.weird', error: 'Reader unavailable',
    });
    await libraryRepository.saveDownload({ ...job, state: 'completed', readable: true });
    expect((await libraryRepository.listDownloads())[0]).toMatchObject({ readable: true, error: undefined });
  });

  it('imports a readable item with the correct column count and persists grouping', async () => {
    const item: LibraryItem = {
      id: 'local', originalTitle: 'Test #1 (2026)', displayTitle: 'Test #1',
      archiveUri: 'file:///comic.cbz', fileFormat: 'cbz', editionType: 'issue',
      pageCount: 12, currentPage: 0, status: 'unread', addedAt: '2026-09-25',
    };
    await libraryRepository.importItem(item);
    expect(await libraryRepository.getItem(item.id)).toMatchObject(item);
    expect(await libraryRepository.listSuggestions()).toHaveLength(1);
    await libraryRepository.importItem({ ...item, pageCount: 15 });
    expect((await libraryRepository.getItem(item.id))?.pageCount).toBe(15);
  });
});
