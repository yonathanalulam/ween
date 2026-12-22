import type { SQLiteDatabase } from 'expo-sqlite';
import type {
  ComicSummary,
  DownloadJob,
  GroupingSuggestion,
  LibraryItem,
  ReadingList,
  ReadingListEntry,
  ReadingListSourceItem,
  Series,
  SourceSeries,
  SourceSeriesCandidate,
  SourceSeriesIssue,
  StreamingSession,
} from '@/domain/models';
import {
  compareLibraryItems,
  parseComicIdentity,
  suggestSeries,
} from '@/domain/grouping';
import type { LibraryRepository } from '@/services/contracts';
import { getDatabase } from './database';
import { makeId } from './id';

type Row = Record<string, unknown>;
const text = (value: unknown) => (value == null ? undefined : String(value));
const number = (value: unknown) => (value == null ? undefined : Number(value));

function toItem(row: Row): LibraryItem {
  return {
    id: String(row.id),
    sourceId: text(row.source_id),
    sourceUrl: text(row.source_url),
    originalTitle: String(row.original_title),
    displayTitle: String(row.display_title),
    coverUrl: text(row.cover_url),
    localCoverUri: text(row.local_cover_uri),
    archiveUri: String(row.archive_uri),
    fileFormat: text(row.file_format) as LibraryItem['fileFormat'],
    cacheDirectory: text(row.cache_directory),
    issueLabel: text(row.issue_label),
    issueNumber: number(row.issue_number),
    editionType: row.edition_type as LibraryItem['editionType'],
    publishedYear: number(row.published_year),
    seriesId: text(row.series_id),
    seriesPosition: number(row.series_position),
    pageCount: Number(row.page_count),
    currentPage: Number(row.current_page),
    status: row.status as LibraryItem['status'],
    addedAt: String(row.added_at),
    lastReadAt: text(row.last_read_at),
  };
}

function toSeries(row: Row): Series {
  return {
    id: String(row.id),
    name: String(row.name),
    startYear: number(row.start_year),
    volume: text(row.volume),
    coverItemId: text(row.cover_item_id),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function toList(row: Row): ReadingList {
  return {
    id: String(row.id),
    name: String(row.name),
    description: text(row.description),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function toReadingListSourceItem(row: Row): ReadingListSourceItem {
  return {
    listId: String(row.list_id),
    sourceId: String(row.source_id),
    sourceUrl: String(row.source_url),
    title: String(row.title),
    coverUrl: text(row.cover_url),
    publisher: row.publisher as ReadingListSourceItem['publisher'],
    year: number(row.published_year),
    issueLabel: text(row.issue_label),
    issueNumber: number(row.issue_number),
    editionType: row.edition_type as ReadingListSourceItem['editionType'],
    position: Number(row.position),
  };
}

function toSuggestion(row: Row): GroupingSuggestion {
  return {
    id: String(row.id),
    libraryItemId: String(row.library_item_id),
    suggestedSeriesId: text(row.suggested_series_id),
    suggestedName: String(row.suggested_name),
    suggestedStartYear: number(row.suggested_start_year),
    confidence: Number(row.confidence),
    reason: String(row.reason),
    state: row.state as GroupingSuggestion['state'],
    createdAt: String(row.created_at),
  };
}

function toDownload(row: Row): DownloadJob {
  return {
    id: String(row.id),
    nativeId: text(row.native_id),
    comicId: String(row.comic_id),
    title: String(row.title),
    sourceUrl: String(row.source_url),
    sourcePageUrl: text(row.source_page_url),
    destinationUri: String(row.destination_uri),
    fileName: text(row.file_name),
    mimeType: text(row.mime_type),
    detectedFormat: text(row.detected_format) as DownloadJob['detectedFormat'],
    readable: row.readable == null ? undefined : Boolean(row.readable),
    coverUrl: text(row.cover_url),
    state: row.state as DownloadJob['state'],
    progress: Number(row.progress),
    bytesDownloaded: Number(row.bytes_downloaded),
    totalBytes: number(row.total_bytes),
    error: text(row.error),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function toSourceSeries(row: Row): SourceSeries {
  return {
    id: String(row.id),
    source: row.source as SourceSeries['source'],
    sourceKey: String(row.source_key),
    name: String(row.name),
    publisher: row.publisher as SourceSeries['publisher'],
    startYear: number(row.start_year),
    coverUrl: text(row.cover_url),
    localSeriesId: text(row.local_series_id),
    bookmarkedAt: text(row.bookmarked_at),
    lastRefreshedAt: String(row.last_refreshed_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    issueCount: Number(row.issue_count ?? 0),
  };
}

function toSourceSeriesIssue(row: Row): SourceSeriesIssue {
  return {
    id: String(row.source_id),
    sourceSeriesId: String(row.source_series_id),
    sourceUrl: String(row.source_url),
    title: String(row.title),
    coverUrl: text(row.cover_url),
    excerpt: text(row.excerpt),
    publisher: row.publisher as SourceSeriesIssue['publisher'],
    year: number(row.published_year),
    postedAt: text(row.posted_at),
    issueLabel: text(row.issue_label),
    issueNumber: number(row.issue_number),
    editionType: row.edition_type as SourceSeriesIssue['editionType'],
    discoveredAt: String(row.discovered_at),
  };
}

function toStreamingSession(row: Row): StreamingSession {
  return {
    id: String(row.id),
    comicId: String(row.comic_id),
    title: String(row.title),
    sourceUrl: String(row.source_url),
    coverUrl: text(row.cover_url),
    downloadJobId: text(row.download_job_id),
    wifiOnly: Boolean(row.wifi_only),
    pageCount: Number(row.page_count),
    currentPage: Number(row.current_page),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export class SQLiteLibraryRepository implements LibraryRepository {
  private db(): Promise<SQLiteDatabase> {
    return getDatabase();
  }

  async listItems() {
    return (
      await (
        await this.db()
      ).getAllAsync<Row>('SELECT * FROM library_items ORDER BY added_at DESC')
    ).map(toItem);
  }

  async getItem(id: string) {
    const row = await (
      await this.db()
    ).getFirstAsync<Row>('SELECT * FROM library_items WHERE id = ?', id);
    return row ? toItem(row) : null;
  }

  async importItem(item: LibraryItem) {
    const db = await this.db();
    const identity = parseComicIdentity(item.originalTitle);
    const allSeries = await this.listSeries();
    const suggestion = suggestSeries(identity, allSeries);
    const mapped =
      item.seriesId || !item.sourceId
        ? undefined
        : await db.getFirstAsync<Row>(
            `SELECT s.local_series_id FROM source_series s
       JOIN source_series_issues i ON i.source_series_id = s.id
       WHERE i.source_id = ? AND s.bookmarked_at IS NOT NULL AND s.local_series_id IS NOT NULL
       LIMIT 1`,
            item.sourceId,
          );
    const targetSeriesId = item.seriesId ?? text(mapped?.local_series_id);
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO library_items (
          id, source_id, source_url, original_title, display_title, cover_url, local_cover_uri, archive_uri, file_format, cache_directory,
          issue_label, issue_number, edition_type, published_year, series_id, page_count, current_page, status,
          added_at, last_read_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          archive_uri = excluded.archive_uri, cache_directory = excluded.cache_directory,
          file_format = COALESCE(excluded.file_format, library_items.file_format),
          page_count = excluded.page_count, cover_url = COALESCE(excluded.cover_url, library_items.cover_url),
          local_cover_uri = COALESCE(excluded.local_cover_uri, library_items.local_cover_uri)`,
        item.id,
        item.sourceId ?? null,
        item.sourceUrl ?? null,
        item.originalTitle,
        item.displayTitle,
        item.coverUrl ?? null,
        item.localCoverUri ?? null,
        item.archiveUri,
        item.fileFormat ?? null,
        item.cacheDirectory ?? null,
        item.issueLabel ?? identity.issueLabel ?? null,
        item.issueNumber ?? identity.issueNumber ?? null,
        item.editionType ?? identity.editionType,
        item.publishedYear ?? identity.publishedYear ?? null,
        targetSeriesId ?? null,
        item.pageCount,
        item.currentPage,
        item.status,
        item.addedAt,
        item.lastReadAt ?? null,
      );
      if (!targetSeriesId) {
        await db.runAsync(
          `INSERT INTO grouping_suggestions (
            id, library_item_id, suggested_series_id, suggested_name, suggested_start_year,
            confidence, reason, state, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
          makeId('suggestion'),
          item.id,
          suggestion.series?.id ?? null,
          identity.seriesName,
          identity.publishedYear ?? null,
          suggestion.confidence,
          suggestion.reason,
          new Date().toISOString(),
        );
      }
      if (item.sourceId) {
        const sourceMemberships = await db.getAllAsync<Row>(
          'SELECT list_id, position FROM reading_list_source_items WHERE source_id = ?',
          item.sourceId,
        );
        for (const membership of sourceMemberships) {
          await db.runAsync(
            `INSERT OR IGNORE INTO reading_list_items(list_id, library_item_id, position)
             VALUES (?, ?, ?)`,
            String(membership.list_id),
            item.id,
            Number(membership.position),
          );
          await db.runAsync(
            'DELETE FROM reading_list_source_items WHERE list_id = ? AND source_id = ?',
            String(membership.list_id),
            item.sourceId,
          );
        }
      }
    });
  }

  async deleteItem(id: string) {
    await (
      await this.db()
    ).runAsync('DELETE FROM library_items WHERE id = ?', id);
  }

  async setLocalCoverUri(id: string, uri: string) {
    await (
      await this.db()
    ).runAsync(
      'UPDATE library_items SET local_cover_uri = ? WHERE id = ?',
      uri,
      id,
    );
  }

  async updateProgress(id: string, currentPage: number, pageCount: number) {
    const status =
      pageCount > 0 && currentPage >= pageCount - 1
        ? 'completed'
        : currentPage > 0
          ? 'reading'
          : 'unread';
    await (
      await this.db()
    ).runAsync(
      'UPDATE library_items SET current_page = ?, page_count = ?, status = ?, last_read_at = ? WHERE id = ?',
      currentPage,
      pageCount,
      status,
      new Date().toISOString(),
      id,
    );
  }

  async listSeries() {
    const rows = await (
      await this.db()
    ).getAllAsync<Row>(
      `SELECT s.* FROM series s
       LEFT JOIN library_items i ON i.series_id = s.id
       GROUP BY s.id ORDER BY MAX(COALESCE(i.last_read_at, i.added_at, s.updated_at)) DESC`,
    );
    return rows.map(toSeries);
  }

  async getSeries(id: string) {
    const db = await this.db();
    const row = await db.getFirstAsync<Row>(
      'SELECT * FROM series WHERE id = ?',
      id,
    );
    if (!row) return null;
    const items = (
      await db.getAllAsync<Row>(
        'SELECT * FROM library_items WHERE series_id = ?',
        id,
      )
    )
      .map(toItem)
      .sort(compareLibraryItems);
    return { series: toSeries(row), items };
  }

  async createSeries(input: Pick<Series, 'name' | 'startYear' | 'volume'>) {
    const now = new Date().toISOString();
    const series: Series = {
      id: makeId('series'),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    await (
      await this.db()
    ).runAsync(
      'INSERT INTO series(id, name, start_year, volume, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      series.id,
      series.name,
      series.startYear ?? null,
      series.volume ?? null,
      now,
      now,
    );
    return series;
  }

  async updateSeries(
    id: string,
    input: Partial<
      Pick<Series, 'name' | 'startYear' | 'volume' | 'coverItemId'>
    >,
  ) {
    const current = await (
      await this.db()
    ).getFirstAsync<Row>('SELECT * FROM series WHERE id = ?', id);
    if (!current) return;
    await (
      await this.db()
    ).runAsync(
      'UPDATE series SET name = ?, start_year = ?, volume = ?, cover_item_id = ?, updated_at = ? WHERE id = ?',
      input.name ?? String(current.name),
      input.startYear ?? number(current.start_year) ?? null,
      input.volume ?? text(current.volume) ?? null,
      input.coverItemId ?? text(current.cover_item_id) ?? null,
      new Date().toISOString(),
      id,
    );
  }

  async assignSeries(itemIds: string[], seriesId: string | null) {
    if (!itemIds.length) return;
    const db = await this.db();
    await db.withTransactionAsync(async () => {
      for (const id of itemIds) {
        await db.runAsync(
          'UPDATE library_items SET series_id = ?, series_position = NULL, series_assignment_locked = 1 WHERE id = ?',
          seriesId,
          id,
        );
        await db.runAsync(
          "UPDATE grouping_suggestions SET state = 'dismissed' WHERE library_item_id = ? AND state = 'pending'",
          id,
        );
      }
      if (seriesId)
        await db.runAsync(
          'UPDATE series SET updated_at = ? WHERE id = ?',
          new Date().toISOString(),
          seriesId,
        );
    });
  }

  async setSeriesItemOrder(seriesId: string, itemIds: string[]) {
    const db = await this.db();
    await db.withTransactionAsync(async () => {
      for (let position = 0; position < itemIds.length; position += 1) {
        await db.runAsync(
          'UPDATE library_items SET series_position = ? WHERE id = ? AND series_id = ?',
          position,
          itemIds[position],
          seriesId,
        );
      }
      await db.runAsync(
        'UPDATE series SET updated_at = ? WHERE id = ?',
        new Date().toISOString(),
        seriesId,
      );
    });
  }

  async listSuggestions() {
    return (
      await (
        await this.db()
      ).getAllAsync<Row>(
        "SELECT * FROM grouping_suggestions WHERE state = 'pending' ORDER BY created_at DESC",
      )
    ).map(toSuggestion);
  }

  async confirmSuggestion(suggestionId: string, seriesId?: string) {
    const db = await this.db();
    const row = await db.getFirstAsync<Row>(
      'SELECT * FROM grouping_suggestions WHERE id = ?',
      suggestionId,
    );
    if (!row) return;
    const suggestion = toSuggestion(row);
    let targetId = seriesId ?? suggestion.suggestedSeriesId;
    await db.withTransactionAsync(async () => {
      if (!targetId) {
        const now = new Date().toISOString();
        targetId = makeId('series');
        await db.runAsync(
          'INSERT INTO series(id, name, start_year, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          targetId,
          suggestion.suggestedName,
          suggestion.suggestedStartYear ?? null,
          now,
          now,
        );
      }
      await db.runAsync(
        'UPDATE library_items SET series_id = ?, series_position = NULL, series_assignment_locked = 1 WHERE id = ?',
        targetId,
        suggestion.libraryItemId,
      );
      await db.runAsync(
        "UPDATE grouping_suggestions SET state = 'accepted', suggested_series_id = ? WHERE id = ?",
        targetId,
        suggestionId,
      );
    });
  }

  async listReadingLists() {
    return (
      await (
        await this.db()
      ).getAllAsync<Row>('SELECT * FROM reading_lists ORDER BY updated_at DESC')
    ).map(toList);
  }

  async getReadingList(id: string) {
    const db = await this.db();
    const row = await db.getFirstAsync<Row>(
      'SELECT * FROM reading_lists WHERE id = ?',
      id,
    );
    if (!row) return null;
    const localRows = await db.getAllAsync<Row>(
      `SELECT i.*, r.position AS list_position
       FROM library_items i JOIN reading_list_items r ON r.library_item_id = i.id
       WHERE r.list_id = ? ORDER BY r.position`,
      id,
    );
    const sourceRows = await db.getAllAsync<Row>(
      'SELECT * FROM reading_list_source_items WHERE list_id = ? ORDER BY position',
      id,
    );
    const items = localRows.map(toItem);
    const sourceItems = sourceRows.map(toReadingListSourceItem);
    const entries: ReadingListEntry[] = [
      ...localRows.map((raw, index) => ({
        kind: 'library' as const,
        item: items[index],
        position: Number(raw.list_position),
      })),
      ...sourceItems.map((item) => ({
        kind: 'source' as const,
        item,
        position: item.position,
      })),
    ].sort((a, b) => a.position - b.position);
    return { list: toList(row), items, sourceItems, entries };
  }

  async createReadingList(name: string, description?: string) {
    const now = new Date().toISOString();
    const list: ReadingList = {
      id: makeId('list'),
      name,
      description,
      createdAt: now,
      updatedAt: now,
    };
    await (
      await this.db()
    ).runAsync(
      'INSERT INTO reading_lists(id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      list.id,
      list.name,
      list.description ?? null,
      now,
      now,
    );
    return list;
  }

  async updateReadingList(id: string, name: string, description?: string) {
    await (
      await this.db()
    ).runAsync(
      'UPDATE reading_lists SET name = ?, description = ?, updated_at = ? WHERE id = ?',
      name,
      description ?? null,
      new Date().toISOString(),
      id,
    );
  }

  async setReadingListItems(listId: string, itemIds: string[]) {
    const db = await this.db();
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        'DELETE FROM reading_list_items WHERE list_id = ?',
        listId,
      );
      for (let position = 0; position < itemIds.length; position += 1) {
        await db.runAsync(
          'INSERT INTO reading_list_items(list_id, library_item_id, position) VALUES (?, ?, ?)',
          listId,
          itemIds[position],
          position,
        );
      }
      await db.runAsync(
        'UPDATE reading_lists SET updated_at = ? WHERE id = ?',
        new Date().toISOString(),
        listId,
      );
    });
  }

  async addReadingListItem(listId: string, itemId: string) {
    const db = await this.db();
    const item = await db.getFirstAsync<{ source_id: string | null }>(
      'SELECT source_id FROM library_items WHERE id = ?',
      itemId,
    );
    const position = await db.getFirstAsync<{ position: number | null }>(
      `SELECT MAX(position) + 1 AS position FROM (
         SELECT position FROM reading_list_items WHERE list_id = ?
         UNION ALL
         SELECT position FROM reading_list_source_items WHERE list_id = ?
       )`,
      listId,
      listId,
    );
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT OR IGNORE INTO reading_list_items(list_id, library_item_id, position)
         VALUES (?, ?, ?)`,
        listId,
        itemId,
        Number(position?.position ?? 0),
      );
      if (item?.source_id) {
        await db.runAsync(
          'DELETE FROM reading_list_source_items WHERE list_id = ? AND source_id = ?',
          listId,
          item.source_id,
        );
      }
      await db.runAsync(
        'UPDATE reading_lists SET updated_at = ? WHERE id = ?',
        new Date().toISOString(),
        listId,
      );
    });
  }

  async addReadingListSourceItem(listId: string, comic: ComicSummary) {
    const db = await this.db();
    const position = await db.getFirstAsync<{ position: number | null }>(
      `SELECT MAX(position) + 1 AS position FROM (
         SELECT position FROM reading_list_items WHERE list_id = ?
         UNION ALL
         SELECT position FROM reading_list_source_items WHERE list_id = ?
       )`,
      listId,
      listId,
    );
    const identity = parseComicIdentity(comic.title);
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT OR IGNORE INTO reading_list_source_items(
          list_id, source_id, source_url, title, cover_url, publisher, published_year,
          issue_label, issue_number, edition_type, position
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        listId,
        comic.id,
        comic.sourceUrl,
        comic.title,
        comic.coverUrl ?? null,
        comic.publisher,
        comic.year ?? identity.publishedYear ?? null,
        identity.issueLabel ?? null,
        identity.issueNumber ?? null,
        identity.editionType,
        Number(position?.position ?? 0),
      );
      await db.runAsync(
        'UPDATE reading_lists SET updated_at = ? WHERE id = ?',
        new Date().toISOString(),
        listId,
      );
    });
  }

  async setReadingListEntries(
    listId: string,
    entries: Array<{ kind: 'library'; id: string } | { kind: 'source'; id: string }>,
  ) {
    const db = await this.db();
    await db.withTransactionAsync(async () => {
      const sourceRows = await db.getAllAsync<Row>(
        'SELECT * FROM reading_list_source_items WHERE list_id = ?',
        listId,
      );
      await db.runAsync('DELETE FROM reading_list_items WHERE list_id = ?', listId);
      await db.runAsync(
        'DELETE FROM reading_list_source_items WHERE list_id = ?',
        listId,
      );
      for (let position = 0; position < entries.length; position += 1) {
        const entry = entries[position];
        if (entry.kind === 'library') {
          await db.runAsync(
            'INSERT INTO reading_list_items(list_id, library_item_id, position) VALUES (?, ?, ?)',
            listId,
            entry.id,
            position,
          );
        } else {
          const source = sourceRows.find(
            (row) => String(row.source_id) === entry.id,
          );
          if (!source) continue;
          await db.runAsync(
            `INSERT INTO reading_list_source_items(
              list_id, source_id, source_url, title, cover_url, publisher, published_year,
              issue_label, issue_number, edition_type, position
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            listId,
            String(source.source_id),
            String(source.source_url),
            String(source.title),
            text(source.cover_url) ?? null,
            String(source.publisher),
            number(source.published_year) ?? null,
            text(source.issue_label) ?? null,
            number(source.issue_number) ?? null,
            String(source.edition_type),
            position,
          );
        }
      }
      await db.runAsync(
        'UPDATE reading_lists SET updated_at = ? WHERE id = ?',
        new Date().toISOString(),
        listId,
      );
    });
  }

  async removeReadingListSourceItem(listId: string, sourceId: string) {
    await (
      await this.db()
    ).runAsync(
      'DELETE FROM reading_list_source_items WHERE list_id = ? AND source_id = ?',
      listId,
      sourceId,
    );
  }

  async deleteSeries(id: string) {
    const db = await this.db();
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        'UPDATE library_items SET series_position = NULL WHERE series_id = ?',
        id,
      );
      await db.runAsync('DELETE FROM series WHERE id = ?', id);
    });
  }

  async deleteReadingList(id: string) {
    await (
      await this.db()
    ).runAsync('DELETE FROM reading_lists WHERE id = ?', id);
  }

  async listDownloads() {
    return (
      await (
        await this.db()
      ).getAllAsync<Row>('SELECT * FROM downloads ORDER BY created_at DESC')
    ).map(toDownload);
  }

  async saveDownload(job: DownloadJob) {
    await (
      await this.db()
    ).runAsync(
      `INSERT INTO downloads (
        id, native_id, comic_id, title, source_url, source_page_url, destination_uri, file_name, mime_type,
        detected_format, readable, cover_url, state, progress, bytes_downloaded, total_bytes, error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET native_id = excluded.native_id, destination_uri = excluded.destination_uri,
        file_name = COALESCE(excluded.file_name, downloads.file_name), mime_type = COALESCE(excluded.mime_type, downloads.mime_type),
        detected_format = COALESCE(excluded.detected_format, downloads.detected_format), readable = COALESCE(excluded.readable, downloads.readable),
        state = excluded.state, progress = excluded.progress, bytes_downloaded = excluded.bytes_downloaded,
        total_bytes = excluded.total_bytes, error = excluded.error, updated_at = excluded.updated_at`,
      job.id,
      job.nativeId ?? null,
      job.comicId,
      job.title,
      job.sourceUrl,
      job.sourcePageUrl ?? null,
      job.destinationUri,
      job.fileName ?? null,
      job.mimeType ?? null,
      job.detectedFormat ?? null,
      job.readable == null ? null : job.readable ? 1 : 0,
      job.coverUrl ?? null,
      job.state,
      job.progress,
      job.bytesDownloaded,
      job.totalBytes ?? null,
      job.error ?? null,
      job.createdAt,
      job.updatedAt,
    );
  }

  async saveSourceSeries(candidate: SourceSeriesCandidate) {
    const db = await this.db();
    const existing = await db.getFirstAsync<Row>(
      'SELECT id FROM source_series WHERE source = ? AND source_key = ?',
      candidate.source,
      candidate.sourceKey,
    );
    const id = existing ? String(existing.id) : makeId('source-series');
    const now = new Date().toISOString();
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        `INSERT INTO source_series (
          id, source, source_key, name, publisher, start_year, cover_url, last_refreshed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(source, source_key) DO UPDATE SET
          name = excluded.name, publisher = excluded.publisher,
          start_year = COALESCE(source_series.start_year, excluded.start_year),
          cover_url = COALESCE(excluded.cover_url, source_series.cover_url),
          last_refreshed_at = excluded.last_refreshed_at, updated_at = excluded.updated_at`,
        id,
        candidate.source,
        candidate.sourceKey,
        candidate.name,
        candidate.publisher,
        candidate.startYear ?? null,
        candidate.coverUrl ?? null,
        now,
        now,
        now,
      );
      for (const issue of candidate.issues) {
        await db.runAsync(
          `INSERT INTO source_series_issues (
            source_series_id, source_id, source_url, title, cover_url, excerpt, publisher, published_year,
            posted_at, issue_label, issue_number, edition_type, discovered_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(source_series_id, source_id) DO UPDATE SET
            source_url = excluded.source_url, title = excluded.title,
            cover_url = COALESCE(excluded.cover_url, source_series_issues.cover_url),
            excerpt = COALESCE(excluded.excerpt, source_series_issues.excerpt),
            published_year = COALESCE(excluded.published_year, source_series_issues.published_year),
            posted_at = COALESCE(excluded.posted_at, source_series_issues.posted_at),
            issue_label = COALESCE(excluded.issue_label, source_series_issues.issue_label),
            issue_number = COALESCE(excluded.issue_number, source_series_issues.issue_number),
            edition_type = excluded.edition_type`,
          id,
          issue.id,
          issue.sourceUrl,
          issue.title,
          issue.coverUrl ?? null,
          issue.excerpt ?? null,
          issue.publisher,
          issue.year ?? null,
          issue.postedAt ?? null,
          issue.issueLabel ?? null,
          issue.issueNumber ?? null,
          issue.editionType,
          issue.discoveredAt,
        );
      }
      const grouping = await db.getFirstAsync<Row>(
        'SELECT local_series_id, bookmarked_at FROM source_series WHERE id = ?',
        id,
      );
      const localSeriesId = text(grouping?.local_series_id);
      if (localSeriesId && text(grouping?.bookmarked_at)) {
        await db.runAsync(
          `UPDATE library_items SET series_id = ?
           WHERE series_id IS NULL AND series_assignment_locked = 0 AND source_id IN (
             SELECT source_id FROM source_series_issues WHERE source_series_id = ?
           )`,
          localSeriesId,
          id,
        );
      }
    });
    return (await this.getSourceSeries(id))!.series;
  }

  async listBookmarkedSourceSeries() {
    const rows = await (
      await this.db()
    ).getAllAsync<Row>(
      `SELECT s.*, COUNT(i.source_id) AS issue_count FROM source_series s
       LEFT JOIN source_series_issues i ON i.source_series_id = s.id
       WHERE s.bookmarked_at IS NOT NULL GROUP BY s.id ORDER BY s.bookmarked_at DESC`,
    );
    return rows.map(toSourceSeries);
  }

  async getSourceSeries(id: string) {
    const db = await this.db();
    const row = await db.getFirstAsync<Row>(
      `SELECT s.*, COUNT(i.source_id) AS issue_count FROM source_series s
       LEFT JOIN source_series_issues i ON i.source_series_id = s.id
       WHERE s.id = ? GROUP BY s.id`,
      id,
    );
    if (!row) return null;
    const issues = (
      await db.getAllAsync<Row>(
        `SELECT * FROM source_series_issues WHERE source_series_id = ?
       ORDER BY CASE edition_type WHEN 'issue' THEN 0 WHEN 'annual' THEN 1 WHEN 'special' THEN 2 ELSE 3 END,
       issue_number IS NULL, issue_number, title`,
        id,
      )
    ).map(toSourceSeriesIssue);
    return { series: toSourceSeries(row), issues };
  }

  async setSourceSeriesBookmarked(id: string, bookmarked: boolean) {
    const db = await this.db();
    const current = await db.getFirstAsync<Row>(
      'SELECT * FROM source_series WHERE id = ?',
      id,
    );
    if (!current) throw new Error('This series is no longer available.');
    const now = new Date().toISOString();
    await db.withTransactionAsync(async () => {
      let localSeriesId = text(current.local_series_id);
      if (bookmarked && !localSeriesId) {
        localSeriesId = makeId('series');
        await db.runAsync(
          'INSERT INTO series(id, name, start_year, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          localSeriesId,
          String(current.name),
          number(current.start_year) ?? null,
          now,
          now,
        );
      }
      if (bookmarked && localSeriesId) {
        await db.runAsync(
          `UPDATE library_items SET series_id = ?
           WHERE series_id IS NULL AND series_assignment_locked = 0 AND source_id IN (
             SELECT source_id FROM source_series_issues WHERE source_series_id = ?
           )`,
          localSeriesId,
          id,
        );
      }
      await db.runAsync(
        'UPDATE source_series SET local_series_id = ?, bookmarked_at = ?, updated_at = ? WHERE id = ?',
        localSeriesId ?? null,
        bookmarked ? (text(current.bookmarked_at) ?? now) : null,
        now,
        id,
      );
    });
    return (await this.getSourceSeries(id))!.series;
  }

  async saveStreamingSession(session: StreamingSession) {
    await (
      await this.db()
    ).runAsync(
      `INSERT INTO streaming_sessions (
        id, comic_id, title, source_url, cover_url, download_job_id, wifi_only, page_count, current_page, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        source_url = excluded.source_url, cover_url = COALESCE(excluded.cover_url, streaming_sessions.cover_url),
        download_job_id = COALESCE(excluded.download_job_id, streaming_sessions.download_job_id), wifi_only = excluded.wifi_only,
        page_count = excluded.page_count, updated_at = excluded.updated_at`,
      session.id,
      session.comicId,
      session.title,
      session.sourceUrl,
      session.coverUrl ?? null,
      session.downloadJobId ?? null,
      session.wifiOnly ? 1 : 0,
      session.pageCount,
      session.currentPage,
      session.createdAt,
      session.updatedAt,
    );
  }

  async getStreamingSession(id: string) {
    const row = await (
      await this.db()
    ).getFirstAsync<Row>('SELECT * FROM streaming_sessions WHERE id = ?', id);
    return row ? toStreamingSession(row) : null;
  }

  async getStreamingSessionForComic(comicId: string) {
    const row = await (
      await this.db()
    ).getFirstAsync<Row>(
      'SELECT * FROM streaming_sessions WHERE comic_id = ? ORDER BY updated_at DESC LIMIT 1',
      comicId,
    );
    return row ? toStreamingSession(row) : null;
  }

  async listStreamingSessions() {
    return (
      await (
        await this.db()
      ).getAllAsync<Row>(
        'SELECT * FROM streaming_sessions ORDER BY updated_at DESC',
      )
    ).map(toStreamingSession);
  }

  async updateStreamingProgress(id: string, currentPage: number) {
    await (
      await this.db()
    ).runAsync(
      'UPDATE streaming_sessions SET current_page = ?, updated_at = ? WHERE id = ?',
      currentPage,
      new Date().toISOString(),
      id,
    );
  }
}

export const libraryRepository = new SQLiteLibraryRepository();
