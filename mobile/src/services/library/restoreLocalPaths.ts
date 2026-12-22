import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { getDatabase } from '@/data/database';
import { rebaseDocumentsUri } from '@/domain/localPaths';

let restoring: Promise<void> | undefined;
export function restoreLocalPaths() {
  if (Platform.OS !== 'ios' || !FileSystem.documentDirectory) return Promise.resolve();
  return restoring ??= (async () => {
    const db = await getDatabase();
    const documents = FileSystem.documentDirectory!;
    await db.withTransactionAsync(async () => {
      for (const [table, columns] of [
        ['library_items', ['archive_uri', 'local_cover_uri', 'cache_directory']],
        ['downloads', ['destination_uri']],
      ] as const) {
        const rows = await db.getAllAsync<Record<string, unknown>>(`SELECT id, ${columns.join(', ')} FROM ${table}`);
        for (const row of rows) for (const column of columns) {
          const value = row[column];
          if (typeof value !== 'string') continue;
          const restored = rebaseDocumentsUri(value, documents);
          if (restored !== value) await db.runAsync(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, restored, String(row.id));
        }
      }
    });
  })().catch(error => { restoring = undefined; throw error; });
}
