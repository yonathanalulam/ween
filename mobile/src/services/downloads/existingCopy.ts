import type {
  DownloadJob,
  LibraryItem,
  StreamingSession,
} from '@/domain/models';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { reconcileDownloads } from './reconcileDownloads';

export type ExistingCopy = {
  item?: LibraryItem;
  activeJob?: DownloadJob;
  completedJob?: DownloadJob;
  session?: StreamingSession;
};

export async function findExistingCopy(
  comicId: string,
  optionUrl: string,
): Promise<ExistingCopy> {
  let [jobs, items] = await Promise.all([
    libraryRepository.listDownloads(),
    libraryRepository.listItems(),
  ]);
  const matchingJobs = jobs
    .filter((job) => job.comicId === comicId && job.sourceUrl === optionUrl)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (matchingJobs.some((job) => job.state === 'completed')) {
    await reconcileDownloads();
    [jobs, items] = await Promise.all([
      libraryRepository.listDownloads(),
      libraryRepository.listItems(),
    ]);
  }

  const matchingItem = items.find((item) =>
    matchingJobs.some((job) => job.destinationUri === item.archiveUri),
  );
  if (matchingItem) return { item: matchingItem };

  const completedJob = jobs.find(
    (job) =>
      job.comicId === comicId &&
      job.sourceUrl === optionUrl &&
      job.state === 'completed' &&
      job.readable === false,
  );
  if (completedJob) return { completedJob };

  const activeJob = jobs
    .filter((job) => job.comicId === comicId && job.sourceUrl === optionUrl)
    .find((job) => job.state === 'queued' || job.state === 'running');
  if (activeJob) {
    const session =
      await libraryRepository.getStreamingSessionForComic(comicId);
    return {
      activeJob,
      session: session?.downloadJobId === activeJob.id ? session : undefined,
    };
  }

  const imported = items.find(
    (item) =>
      item.sourceId === comicId &&
      !jobs.some((job) => job.destinationUri === item.archiveUri),
  );
  return { item: imported };
}
