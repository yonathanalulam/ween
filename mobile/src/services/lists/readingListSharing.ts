import type {
  ReadingList,
  ReadingListEntry,
  ReadingListSourceItem,
} from '@/domain/models';

const PREFIX = 'YOMU-LIST-1:';

export type SharedReadingList = {
  version: 1;
  name: string;
  description?: string;
  items: Array<{
    sourceId: string;
    sourceUrl: string;
    title: string;
    coverUrl?: string;
    publisher: ReadingListSourceItem['publisher'];
    year?: number;
    issueLabel?: string;
    issueNumber?: number;
    editionType: ReadingListSourceItem['editionType'];
    position: number;
  }>;
};

function normalizePayload(value: unknown): SharedReadingList {
  if (!value || typeof value !== 'object') throw new Error('Invalid list data.');
  const input = value as Partial<SharedReadingList>;
  if (input.version !== 1 || !input.name || !Array.isArray(input.items)) {
    throw new Error('This is not a valid Yomu reading list.');
  }
  if (input.items.length > 2000) {
    throw new Error('This shared list contains too many comics.');
  }
  return {
    version: 1,
    name: String(input.name).slice(0, 160),
    description: input.description ? String(input.description).slice(0, 1000) : undefined,
    items: input.items.map((item, index) => {
      if (!item || !item.sourceId || !item.title) {
        throw new Error('This shared list contains an invalid comic.');
      }
      return {
        sourceId: String(item.sourceId),
        sourceUrl: String(item.sourceUrl ?? ''),
        title: String(item.title).slice(0, 300),
        coverUrl: item.coverUrl ? String(item.coverUrl) : undefined,
        publisher: item.publisher ?? 'Other',
        year: item.year == null ? undefined : Number(item.year),
        issueLabel: item.issueLabel ? String(item.issueLabel) : undefined,
        issueNumber:
          item.issueNumber == null ? undefined : Number(item.issueNumber),
        editionType: item.editionType ?? 'issue',
        position: Number.isFinite(item.position) ? Number(item.position) : index,
      };
    }),
  };
}

export function createSharedReadingList(
  list: ReadingList,
  entries: ReadingListEntry[],
): SharedReadingList {
  return normalizePayload({
    version: 1,
    name: list.name,
    description: list.description,
    items: entries.map((entry) =>
      entry.kind === 'source'
        ? {
            sourceId: entry.item.sourceId,
            sourceUrl: entry.item.sourceUrl,
            title: entry.item.title,
            coverUrl: entry.item.coverUrl,
            publisher: entry.item.publisher,
            year: entry.item.year,
            issueLabel: entry.item.issueLabel,
            issueNumber: entry.item.issueNumber,
            editionType: entry.item.editionType,
            position: entry.position,
          }
        : {
            sourceId: entry.item.sourceId ?? `local:${entry.item.id}`,
            sourceUrl: entry.item.sourceUrl ?? '',
            title: entry.item.displayTitle,
            coverUrl: entry.item.coverUrl,
            publisher: 'Other' as const,
            year: entry.item.publishedYear,
            issueLabel: entry.item.issueLabel,
            issueNumber: entry.item.issueNumber,
            editionType: entry.item.editionType,
            position: entry.position,
          },
    ),
  });
}

export function encodeSharedReadingList(payload: SharedReadingList) {
  return `${PREFIX}${encodeURIComponent(JSON.stringify(payload))}`;
}

export function decodeSharedReadingList(code: string): SharedReadingList {
  const trimmed = code.trim();
  let encoded: string | null;
  if (trimmed.startsWith(PREFIX)) {
    encoded = trimmed.slice(PREFIX.length);
  } else if (trimmed.startsWith('{') || trimmed.startsWith('%7B')) {
    encoded = trimmed;
  } else {
    try {
      encoded = new URL(trimmed).searchParams.get('data');
    } catch {
      throw new Error('Paste a Yomu reading-list link or code.');
    }
  }
  if (!encoded) throw new Error('Paste a Yomu reading-list link or code.');
  try {
    const json = encoded.trim().startsWith('{')
      ? encoded
      : decodeURIComponent(encoded);
    return normalizePayload(JSON.parse(json));
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('This shared')) {
      throw error;
    }
    throw new Error('That reading-list link or code is invalid or incomplete.');
  }
}

export function sharedReadingListLink(payload: SharedReadingList) {
  return `yomu://list/import?data=${encodeURIComponent(
    JSON.stringify(payload),
  )}`;
}
