import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import type { SharedReadingList } from './readingListSharing';

export async function importSharedReadingList(payload: SharedReadingList) {
  const list = await libraryRepository.createReadingList(
    payload.name,
    payload.description,
  );
  const localItems = await libraryRepository.listItems();
  for (const item of [...payload.items].sort(
    (left, right) => left.position - right.position,
  )) {
    const local = localItems.find((entry) => entry.sourceId === item.sourceId);
    if (local) {
      await libraryRepository.addReadingListItem(list.id, local.id);
    } else {
      await libraryRepository.addReadingListSourceItem(list.id, {
        id: item.sourceId,
        sourceUrl: item.sourceUrl,
        title: item.title,
        coverUrl: item.coverUrl,
        publisher: item.publisher,
        year: item.year,
      });
    }
  }
  return list;
}
