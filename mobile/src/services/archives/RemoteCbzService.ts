import * as FileSystem from 'expo-file-system/legacy';
import type { RemoteArchiveService } from '@/services/contracts';
import { YomuNative } from '@/services/native';

export class NativeRemoteCbzService implements RemoteArchiveService {
  async inspect(sourceUrl: string, sessionId: string, wifiOnly: boolean) {
    if (!YomuNative)
      throw new Error(
        'Reading during download requires the Yomu Android development build.',
      );
    return YomuNative.inspectRemoteCbz(sourceUrl, sessionId, wifiOnly);
  }

  async preparePage(
    sourceUrl: string,
    sessionId: string,
    pageIndex: number,
    wifiOnly: boolean,
  ) {
    if (!YomuNative)
      throw new Error(
        'Reading during download requires the Yomu Android development build.',
      );
    return YomuNative.prepareRemotePage(
      sourceUrl,
      sessionId,
      pageIndex,
      wifiOnly,
    );
  }

  async clear(sessionId: string) {
    if (YomuNative) {
      await YomuNative.clearRemoteCache(sessionId);
      return;
    }
    await FileSystem.deleteAsync(
      `${FileSystem.cacheDirectory}yomu-streams/${sessionId}`,
      { idempotent: true },
    );
  }
}

export const remoteCbzService = new NativeRemoteCbzService();
