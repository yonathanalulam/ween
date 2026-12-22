import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import type { LibraryItem } from '@/domain/models';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { archiveService } from '@/services/archives/NativeArchiveService';

const directory = `${FileSystem.documentDirectory}covers/`;
const pending = new Map<string, Promise<string | undefined>>();
const lastFailure = new Map<string, number>();

function stableKey(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function ensureCoverUrl(url: string): Promise<string | undefined> {
  const key = `remote-${stableKey(url)}`;
  const current = pending.get(key);
  if (current) return current;
  const task = (async () => {
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
    const target = `${directory}${key}.${extension(url)}`;
    const existing = await FileSystem.getInfoAsync(target);
    if (existing.exists && (!('size' in existing) || existing.size > 0))
      return target;
    try {
      const result = await FileSystem.downloadAsync(url, target, {
        sessionType: Platform.OS === 'ios' ? FileSystem.FileSystemSessionType.FOREGROUND : undefined,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 Chrome/128.0.0.0 Mobile Safari/537.36',
        },
      });
      const info = await FileSystem.getInfoAsync(target);
      if (result.status >= 200 && result.status < 300 && info.exists)
        return target;
    } catch {
      // Keep the network URL as a fallback in the image component.
    }
    await FileSystem.deleteAsync(target, { idempotent: true });
    return undefined;
  })().finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

function extension(uri: string) {
  const match = uri.split(/[?#]/, 1)[0].match(/\.(jpe?g|png|webp|avif|gif)$/i);
  return match?.[1]?.toLowerCase() ?? 'jpg';
}

async function existingCover(item: LibraryItem) {
  if (!item.localCoverUri) return undefined;
  return (await FileSystem.getInfoAsync(item.localCoverUri)).exists
    ? item.localCoverUri
    : undefined;
}

async function downloadCover(item: LibraryItem) {
  if (!item.coverUrl || !/^https?:\/\//i.test(item.coverUrl)) return undefined;
  const target = `${directory}${item.id}.${extension(item.coverUrl)}`;
  try {
    const result = await FileSystem.downloadAsync(item.coverUrl, target, {
      sessionType: Platform.OS === 'ios' ? FileSystem.FileSystemSessionType.FOREGROUND : undefined,
        headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 Chrome/128.0.0.0 Mobile Safari/537.36',
      },
    });
    const contentType =
      Object.entries(result.headers)
        .find(([key]) => key.toLowerCase() === 'content-type')?.[1]
        ?.toLowerCase() ?? '';
    const info = await FileSystem.getInfoAsync(target);
    if (
      result.status >= 200 &&
      result.status < 300 &&
      contentType.startsWith('image/') &&
      info.exists &&
      'size' in info &&
      info.size > 0
    )
      return target;
  } catch {
    // Use the archive's first page when the source image is unavailable.
  }
  await FileSystem.deleteAsync(target, { idempotent: true });
  return undefined;
}

async function extractCover(item: LibraryItem) {
  const pages = await archiveService.prepare(item.archiveUri, item.id);
  if (!pages.length) return undefined;
  const target = `${directory}${item.id}.${extension(pages[0])}`;
  await FileSystem.deleteAsync(target, { idempotent: true });
  await FileSystem.copyAsync({ from: pages[0], to: target });
  return target;
}

export function ensureLocalCover(
  item: LibraryItem,
): Promise<string | undefined> {
  const current = pending.get(item.id);
  if (current) return current;
  const task = (async () => {
    const existing = await existingCover(item);
    if (existing) return existing;
    if (Date.now() - (lastFailure.get(item.id) ?? 0) < 5 * 60 * 1000)
      return undefined;
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
    const uri = (await downloadCover(item)) ?? (await extractCover(item));
    if (!uri) return undefined;
    await libraryRepository.setLocalCoverUri(item.id, uri);
    return uri;
  })()
    .catch(() => {
      lastFailure.set(item.id, Date.now());
      return undefined;
    })
    .finally(() => pending.delete(item.id));
  pending.set(item.id, task);
  return task;
}

export async function ensureLibraryCovers(
  items: LibraryItem[],
  onUpdated: (id: string, uri: string) => void,
) {
  for (let index = 0; index < items.length; index += 3) {
    await Promise.all(
      items.slice(index, index + 3).map(async (item) => {
        const uri = await ensureLocalCover(item);
        if (uri && uri !== item.localCoverUri) onUpdated(item.id, uri);
      }),
    );
  }
}

export async function deleteLocalCover(item: LibraryItem) {
  const inProgress = await pending.get(item.id);
  for (const uri of new Set(
    [item.localCoverUri, inProgress].filter((value): value is string =>
      Boolean(value),
    ),
  )) {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  }
}
