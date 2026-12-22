import * as FileSystem from 'expo-file-system/legacy';
import type { ArchiveService } from '@/services/contracts';
import { YomuNative } from '@/services/native';

export class NativeArchiveService implements ArchiveService {
  async inspect(archiveUri: string, password?: string) {
    if (!YomuNative) {
      const extension = archiveUri
        .split('?')[0]
        .split('.')
        .pop()
        ?.toLowerCase();
      return {
        pageCount: 0,
        format:
          extension === 'cbr' || extension === 'rar'
            ? ('cbr' as const)
            : extension === 'pdf'
              ? ('pdf' as const)
              : extension === '7z'
                ? ('7z' as const)
                : extension === 'epub'
                  ? ('epub' as const)
                  : ('unknown' as const),
        valid: false,
      };
    }
    return YomuNative.inspectArchive(archiveUri, password);
  }

  async prepare(archiveUri: string, itemId: string, password?: string) {
    if (!YomuNative)
      throw new Error('Archive reading requires the Yomu development build.');
    return YomuNative.prepareArchive(archiveUri, itemId, password);
  }

  async clear(itemId: string) {
    if (YomuNative) {
      await YomuNative.clearArchiveCache(itemId);
      return;
    }
    const directory = `${FileSystem.cacheDirectory}yomu-pages/${itemId}`;
    const info = await FileSystem.getInfoAsync(directory);
    if (info.exists)
      await FileSystem.deleteAsync(directory, { idempotent: true });
  }

  async preparePanels(pageUri: string, cacheKey: string) {
    if (!YomuNative) return [pageUri];
    return YomuNative.preparePanels(pageUri, cacheKey);
  }
}

export const archiveService = new NativeArchiveService();
