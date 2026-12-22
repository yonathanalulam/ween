import * as FileSystem from 'expo-file-system/legacy';
import type { DownloadJob } from '@/domain/models';
import type { DownloadService } from '@/services/contracts';
import { makeId } from '@/data/id';
import { YomuNative } from '@/services/native';
import { downloadErrorText } from './errorMessages';

function safeFileName(value: string) {
  const trimmed = value
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
  return trimmed.slice(0, 120) || `comic-${Date.now()}.download`;
}

export class AndroidDownloadService implements DownloadService {
  async probe(sourceUrl: string) {
    if (!YomuNative)
      return {
        resolvedUrl: sourceUrl,
        rangeSupported: false,
        challengeRequired: false,
      };
    return YomuNative.probeDownload(sourceUrl);
  }

  async enqueue(input: {
    comicId: string;
    title: string;
    sourceUrl: string;
    requestUrl?: string;
    sourcePageUrl?: string;
    fileName?: string;
    mimeType?: string;
    coverUrl?: string;
    wifiOnly?: boolean;
  }): Promise<DownloadJob> {
    const now = new Date().toISOString();
    const name = safeFileName(input.fileName ?? `${input.title}.download`);
    let nativeId: string | undefined;
    let destinationUri: string;

    if (YomuNative) {
      const native = await YomuNative.enqueueDownload(
        input.requestUrl ?? input.sourceUrl,
        name,
        Boolean(input.wifiOnly),
      );
      nativeId = native.id;
      destinationUri = native.destinationUri;
    } else {
      const directory = `${FileSystem.documentDirectory}comics/`;
      await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
      destinationUri = `${directory}${name}`;
      const result = await FileSystem.downloadAsync(
        input.requestUrl ?? input.sourceUrl,
        destinationUri,
      );
      if (result.status < 200 || result.status >= 300)
        throw new Error(
          downloadErrorText(
            `Download failed with status ${result.status}.`,
          ),
        );
    }

    return {
      id: makeId('download'),
      nativeId,
      comicId: input.comicId,
      title: input.title,
      sourceUrl: input.sourceUrl,
      fileName: name,
      mimeType: input.mimeType,
      sourcePageUrl: input.sourcePageUrl,
      destinationUri,
      coverUrl: input.coverUrl,
      state: nativeId ? 'queued' : 'completed',
      progress: nativeId ? 0 : 1,
      bytesDownloaded: 0,
      createdAt: now,
      updatedAt: now,
    };
  }

  async status(job: DownloadJob): Promise<DownloadJob> {
    if (!job.nativeId || !YomuNative) return job;
    const status = await YomuNative.queryDownload(job.nativeId);
    const progress =
      status.totalBytes && status.totalBytes > 0
        ? Math.min(1, status.bytesDownloaded / status.totalBytes)
        : status.state === 'completed'
          ? 1
          : job.progress;
    return {
      ...job,
      state: status.state,
      destinationUri: status.destinationUri ?? job.destinationUri,
      bytesDownloaded: status.bytesDownloaded,
      totalBytes: status.totalBytes,
      progress,
      error: status.error ? downloadErrorText(status.error) : undefined,
      updatedAt: new Date().toISOString(),
    };
  }

  async cancel(job: DownloadJob) {
    if (job.nativeId && YomuNative)
      await YomuNative.cancelDownload(job.nativeId);
  }

  async retry(job: DownloadJob, wifiOnly?: boolean) {
    const probe = await this.probe(job.sourceUrl);
    if (probe.challengeRequired) {
      throw new Error(
        'This file host needs browser verification. Open the issue and choose this copy again.',
      );
    }
    return this.enqueue({
      comicId: job.comicId,
      title: job.title,
      sourceUrl: job.sourceUrl,
      requestUrl: probe.resolvedUrl,
      sourcePageUrl: job.sourcePageUrl,
      fileName: job.fileName ?? fileNameFromUri(job.destinationUri, job.title),
      mimeType: job.mimeType,
      coverUrl: job.coverUrl,
      wifiOnly,
    });
  }
}

function fileNameFromUri(uri: string, title: string) {
  const candidate = uri.split('?')[0].split('/').pop();
  return candidate && /\.[a-z0-9]{2,8}$/i.test(candidate)
    ? candidate
    : `${title}.download`;
}

export const downloadService = new AndroidDownloadService();
