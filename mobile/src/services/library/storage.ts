import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import type { LibraryItem } from '@/domain/models';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { archiveService } from '@/services/archives/NativeArchiveService';
import { deleteLocalCover } from './coverCache';

async function directorySize(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) return 0;
  if (!info.isDirectory)
    return 'size' in info && typeof info.size === 'number' ? info.size : 0;
  const names = await FileSystem.readDirectoryAsync(uri);
  const sizes = await Promise.all(
    names.map((name) => directorySize(`${uri.replace(/\/$/, '')}/${name}`)),
  );
  return sizes.reduce((sum, size) => sum + size, 0);
}

export async function getStorageUsage() {
  const items = await libraryRepository.listItems();
  const archiveUris = [...new Set(items.map((item) => item.archiveUri))];
  const archiveSizes = await Promise.all(
    archiveUris.map(async (uri) => {
      const info = await FileSystem.getInfoAsync(uri);
      return info.exists && 'size' in info && typeof info.size === 'number'
        ? info.size
        : 0;
    }),
  );
  return {
    archiveBytes: archiveSizes.reduce((sum, size) => sum + size, 0),
    cacheBytes:
      (await directorySize(
        Platform.OS === 'ios'
          ? `${FileSystem.documentDirectory}Yomu/pages`
          : `${FileSystem.cacheDirectory}yomu-pages`,
      )) +
      (await directorySize(
        Platform.OS === 'ios'
          ? `${FileSystem.documentDirectory}Yomu/streams`
          : `${FileSystem.cacheDirectory}yomu-streams`,
      )) +
      (Platform.OS === 'ios'
        ? await directorySize(`${FileSystem.documentDirectory}Yomu/panels`)
        : 0),
  };
}

export async function deleteLibraryItem(item: LibraryItem) {
  await archiveService.clear(item.id);
  await FileSystem.deleteAsync(item.archiveUri, { idempotent: true });
  await deleteLocalCover(item);
  await libraryRepository.deleteItem(item.id);
}
