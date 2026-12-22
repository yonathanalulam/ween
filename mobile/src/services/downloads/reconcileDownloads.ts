import type { DownloadJob } from '@/domain/models';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { importCompletedDownload } from '@/services/library/importComic';
import { downloadService } from './AndroidDownloadService';
import { downloadErrorText } from './errorMessages';

export type ReconcileResult = {
  jobs: DownloadJob[];
  libraryChanged: boolean;
};

let reconciliation: Promise<ReconcileResult> | undefined;

async function runReconciliation(): Promise<ReconcileResult> {
  const saved = await libraryRepository.listDownloads();
  const jobs: DownloadJob[] = [];
  let libraryChanged = false;

  for (const job of saved) {
    let updated = job;
    if (job.state === 'queued' || job.state === 'running') {
      try {
        updated = await downloadService.status(job);
      } catch (error) {
        updated = {
          ...job,
          state: 'failed',
          error: downloadErrorText(error, 'Could not read download status.'),
          updatedAt: new Date().toISOString(),
        };
      }
      await libraryRepository.saveDownload(updated);
    }

    if (updated.state === 'completed' && updated.readable == null) {
      const before = await libraryRepository.listItems();
      let imported;
      try {
        imported = await importCompletedDownload(updated);
      } catch (error) {
        updated = {
          ...updated,
          readable: false,
          error: error instanceof Error ? error.message : String(error),
          updatedAt: new Date().toISOString(),
        };
      }
      if (imported) {
        updated = {
          ...updated,
          readable: true,
          detectedFormat: imported?.fileFormat,
          error: undefined,
        };
        libraryChanged ||= !before.some(
          (item) =>
            item.sourceId === updated.comicId &&
            item.archiveUri === updated.destinationUri,
        );
      }
      await libraryRepository.saveDownload(updated);
    }
    jobs.push(updated);
  }

  return { jobs, libraryChanged };
}

export function reconcileDownloads() {
  if (!reconciliation) {
    reconciliation = runReconciliation().finally(() => {
      reconciliation = undefined;
    });
  }
  return reconciliation;
}
