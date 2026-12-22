import type { LibraryItem } from './models';

export function libraryCoverUri(
  item: Pick<LibraryItem, 'localCoverUri' | 'coverUrl'>,
) {
  return item.localCoverUri ?? item.coverUrl;
}

export function nextInReadingOrder(items: LibraryItem[]) {
  return (
    items
      .filter((item) => item.status === 'reading')
      .sort((a, b) =>
        (b.lastReadAt ?? '').localeCompare(a.lastReadAt ?? ''),
      )[0] ??
    items.find((item) => item.status === 'unread') ??
    items[0]
  );
}

export function recentlyReadUnfinished(items: LibraryItem[], limit = 4) {
  return items
    .filter((item) => item.lastReadAt && item.status !== 'completed')
    .sort((a, b) => (b.lastReadAt ?? '').localeCompare(a.lastReadAt ?? ''))
    .slice(0, limit);
}
