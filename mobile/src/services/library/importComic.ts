import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import type { ComicDetails, DownloadJob, LibraryItem } from '@/domain/models';
import { parseComicIdentity } from '@/domain/grouping';
import { makeId } from '@/data/id';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { archiveService } from '@/services/archives/NativeArchiveService';
import { ensureLocalCover } from './coverCache';

export class ArchivePasswordRequiredError extends Error {
  constructor(
    message: string,
    readonly retry: (password: string) => Promise<LibraryItem>,
  ) {
    super(message);
    this.name = 'ArchivePasswordRequiredError';
  }
}

function safeFileName(value: string) {
  return value
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 140);
}

function multipartOrder(name: string) {
  const lower = name.toLowerCase();
  const part = lower.match(/\.part(\d+)\.rar$/);
  if (part) return Number(part[1]);
  if (/\.rar$/i.test(lower)) return 0;
  const oldStyle = lower.match(/\.r(\d{2})$/);
  if (oldStyle) return Number(oldStyle[1]) + 1;
  return Number.MAX_SAFE_INTEGER;
}

async function addToLibrary(input: {
  title: string;
  archiveUri: string;
  sourceId?: string;
  sourceUrl?: string;
  coverUrl?: string;
  publishedYear?: number;
  currentPage?: number;
  lastReadAt?: string;
  password?: string;
}) {
  const identity = parseComicIdentity(input.title);
  const inspection = await archiveService.inspect(
    input.archiveUri,
    input.password,
  );
  if (!inspection.valid)
    throw new Error(
      inspection.reason ??
        `The downloaded file is ${inspection.format}, but Yomu could not find readable comic pages in it.`,
    );
  const id = makeId('comic');
  const item: LibraryItem = {
    id,
    sourceId: input.sourceId,
    sourceUrl: input.sourceUrl,
    originalTitle: input.title,
    displayTitle: input.title,
    coverUrl: input.coverUrl,
    archiveUri: input.archiveUri,
    fileFormat: inspection.format,
    issueLabel: identity.issueLabel,
    issueNumber: identity.issueNumber,
    editionType: identity.editionType,
    publishedYear: input.publishedYear ?? identity.publishedYear,
    pageCount: inspection.pageCount,
    currentPage: Math.max(
      0,
      Math.min(input.currentPage ?? 0, Math.max(0, inspection.pageCount - 1)),
    ),
    status:
      input.currentPage && input.currentPage > 0
        ? input.currentPage >= inspection.pageCount - 1
          ? 'completed'
          : 'reading'
        : 'unread',
    addedAt: new Date().toISOString(),
    lastReadAt: input.lastReadAt,
  };
  await libraryRepository.importItem(item);
  void ensureLocalCover(item);
  return item;
}

export async function pickAndImportComic(details?: ComicDetails) {
  const selection = await DocumentPicker.getDocumentAsync({
    type: [
      'application/zip',
      'application/vnd.comicbook+zip',
      'application/vnd.rar',
      'application/x-rar-compressed',
      'application/x-7z-compressed',
      'application/epub+zip',
      'application/pdf',
      'image/*',
      'application/octet-stream',
    ],
    copyToCacheDirectory: Platform.OS === 'ios',
    // Selecting every volume in Files lets the native RAR reader resolve a
    // multipart set from the shared directory (for example .part1.rar,
    // .part2.rar, and so on).
    multiple: true,
  });
  if (selection.canceled || !selection.assets.length) return null;
  const assets = [...selection.assets].sort(
    (left, right) =>
      multipartOrder(left.name) - multipartOrder(right.name) ||
      left.name.localeCompare(right.name, undefined, {
        numeric: true,
        sensitivity: 'base',
      }),
  );
  const importDirectory = `${FileSystem.documentDirectory}comics/${makeId('import')}/`;
  await FileSystem.makeDirectoryAsync(importDirectory, { intermediates: true });
  const firstAsset = assets[0];
  const firstTitle = details?.title ?? firstAsset.name.replace(/\.[^.]+$/, '');
  const destinations: string[] = [];
  const usedNames = new Set<string>();
  for (const [index, asset] of assets.entries()) {
    const originalName =
      safeFileName(asset.name || `part-${index + 1}.archive`) ||
      `part-${index + 1}.archive`;
    let storedName = originalName;
    if (usedNames.has(storedName)) {
      storedName = `${index}-${storedName}`;
    }
    usedNames.add(storedName);
    const destination = `${importDirectory}${storedName}`;
    await FileSystem.copyAsync({ from: asset.uri, to: destination });
    destinations.push(destination);
  }
  try {
    return await addToLibrary({
      title: firstTitle,
      archiveUri: destinations[0],
      sourceId: details?.id,
      sourceUrl: details?.sourceUrl,
      coverUrl: details?.coverUrl,
      publishedYear: details?.year,
    });
  } catch (error) {
    if (
      /password|encrypted/i.test(error instanceof Error ? error.message : '')
    ) {
      throw new ArchivePasswordRequiredError(
        error instanceof Error
          ? error.message
          : 'This archive is password protected.',
        (password) =>
          addToLibrary({
            title: firstTitle,
            archiveUri: destinations[0],
            sourceId: details?.id,
            sourceUrl: details?.sourceUrl,
            coverUrl: details?.coverUrl,
            publishedYear: details?.year,
            password,
          }),
      );
    }
    await FileSystem.deleteAsync(importDirectory, { idempotent: true });
    throw error;
  }
}

export async function pickAndImportImageFolder(details?: ComicDetails) {
  const selection = await DocumentPicker.getDocumentAsync({
    type: 'image/*',
    copyToCacheDirectory: Platform.OS === 'ios',
    multiple: true,
  });
  if (selection.canceled || !selection.assets.length) return null;
  const directory = `${FileSystem.documentDirectory}comics/${makeId('folder')}/`;
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  try {
    for (const [index, asset] of selection.assets.entries()) {
      const name = `${String(index).padStart(5, '0')}-${safeFileName(asset.name || `page-${index}.jpg`)}`;
      await FileSystem.copyAsync({
        from: asset.uri,
        to: `${directory}${name}`,
      });
    }
    return await addToLibrary({
      title: details?.title ?? 'Imported image folder',
      archiveUri: directory,
      sourceId: details?.id,
      sourceUrl: details?.sourceUrl,
      coverUrl: details?.coverUrl,
      publishedYear: details?.year,
    });
  } catch (error) {
    await FileSystem.deleteAsync(directory, { idempotent: true });
    throw error;
  }
}

export async function importCompletedDownload(
  job: DownloadJob,
  password?: string,
) {
  const existing = (await libraryRepository.listItems()).find(
    (item) =>
      item.sourceId === job.comicId && item.archiveUri === job.destinationUri,
  );
  if (existing) return existing;
  const recentSession = await libraryRepository.getStreamingSessionForComic(
    job.comicId,
  );
  const streaming =
    recentSession?.downloadJobId === job.id ? recentSession : undefined;
  return addToLibrary({
    title: job.title,
    archiveUri: job.destinationUri,
    sourceId: job.comicId,
    sourceUrl: job.sourcePageUrl,
    coverUrl: job.coverUrl,
    currentPage: streaming?.currentPage,
    lastReadAt: streaming?.updatedAt,
    password,
  });
}
