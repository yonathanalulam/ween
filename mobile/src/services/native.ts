import { requireOptionalNativeModule } from 'expo-modules-core';
import type { ComicFileFormat } from '@/domain/models';

export type NativeDownloadStatus = {
  id: string;
  state: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  bytesDownloaded: number;
  totalBytes?: number;
  destinationUri?: string;
  error?: string;
};

export type YomuNativeModule = {
  captureBrowserDownloads(viewTag: number): Promise<void>;
  probeDownload(url: string): Promise<{
    resolvedUrl: string;
    rangeSupported: boolean;
    challengeRequired: boolean;
    suggestedFileName?: string;
    mimeType?: string;
  }>;
  hasChallengeClearance(url: string): Promise<boolean>;
  enqueueDownload(
    url: string,
    fileName: string,
    wifiOnly: boolean,
  ): Promise<{ id: string; destinationUri: string }>;
  queryDownload(id: string): Promise<NativeDownloadStatus>;
  cancelDownload(id: string): Promise<void>;
  inspectArchive(
    archiveUri: string,
    password?: string,
  ): Promise<{
    pageCount: number;
    format: ComicFileFormat;
    valid: boolean;
    reason?: string;
  }>;
  prepareArchive(
    archiveUri: string,
    itemId: string,
    password?: string,
  ): Promise<string[]>;
  clearArchiveCache(itemId: string): Promise<void>;
  preparePanels(pageUri: string, cacheKey: string): Promise<string[]>;
  inspectRemoteCbz(
    sourceUrl: string,
    sessionId: string,
    wifiOnly: boolean,
  ): Promise<{ pageCount: number; format: 'cbz'; rangeSupported: true }>;
  prepareRemotePage(
    sourceUrl: string,
    sessionId: string,
    pageIndex: number,
    wifiOnly: boolean,
  ): Promise<string>;
  clearRemoteCache(sessionId: string): Promise<void>;
};

export const YomuNative =
  requireOptionalNativeModule<YomuNativeModule>('YomuNative');
