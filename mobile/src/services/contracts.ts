import type {
  ComicDetails,
  ComicSummary,
  ComicFileFormat,
  DownloadJob,
  DownloadOption,
  GroupingSuggestion,
  LibraryItem,
  PageResult,
  ReadingList,
  ReadingListEntry,
  ReadingListSourceItem,
  Series,
  SourceSeries,
  SourceSeriesCandidate,
  SourceSeriesIssue,
  StreamingSession,
} from '@/domain/models';

export interface ComicSource {
  browse(page?: number, publisher?: string): Promise<PageResult<ComicSummary>>;
  search(query: string, page?: number): Promise<PageResult<ComicSummary>>;
  getDetails(sourceUrl: string): Promise<ComicDetails>;
  groupIssues(
    items: ComicSummary[],
  ): Promise<{ groups: SourceSeriesCandidate[]; ungrouped: ComicSummary[] }>;
  discoverSeries(
    sourceKey: string,
    name: string,
  ): Promise<SourceSeriesCandidate | null>;
  resolveDownload(option: DownloadOption): Promise<DownloadOption>;
}

export interface DownloadService {
  enqueue(input: {
    comicId: string;
    title: string;
    sourceUrl: string;
    requestUrl?: string;
    sourcePageUrl?: string;
    fileName?: string;
    mimeType?: string;
    coverUrl?: string;
    wifiOnly?: boolean;
  }): Promise<DownloadJob>;
  status(job: DownloadJob): Promise<DownloadJob>;
  cancel(job: DownloadJob): Promise<void>;
  retry(job: DownloadJob, wifiOnly?: boolean): Promise<DownloadJob>;
}

export interface ArchiveService {
  inspect(
    archiveUri: string,
    password?: string,
  ): Promise<{
    pageCount: number;
    format: ComicFileFormat;
    valid: boolean;
    reason?: string;
  }>;
  prepare(
    archiveUri: string,
    itemId: string,
    password?: string,
  ): Promise<string[]>;
  clear(itemId: string): Promise<void>;
}

export interface RemoteArchiveService {
  inspect(
    sourceUrl: string,
    sessionId: string,
    wifiOnly: boolean,
  ): Promise<{ pageCount: number; format: 'cbz'; rangeSupported: true }>;
  preparePage(
    sourceUrl: string,
    sessionId: string,
    pageIndex: number,
    wifiOnly: boolean,
  ): Promise<string>;
  clear(sessionId: string): Promise<void>;
}

export interface LibraryRepository {
  listItems(): Promise<LibraryItem[]>;
  getItem(id: string): Promise<LibraryItem | null>;
  importItem(item: LibraryItem): Promise<void>;
  deleteItem(id: string): Promise<void>;
  setLocalCoverUri(id: string, uri: string): Promise<void>;
  updateProgress(
    id: string,
    currentPage: number,
    pageCount: number,
  ): Promise<void>;
  listSeries(): Promise<Series[]>;
  getSeries(
    id: string,
  ): Promise<{ series: Series; items: LibraryItem[] } | null>;
  createSeries(
    input: Pick<Series, 'name' | 'startYear' | 'volume'>,
  ): Promise<Series>;
  updateSeries(
    id: string,
    input: Partial<
      Pick<Series, 'name' | 'startYear' | 'volume' | 'coverItemId'>
    >,
  ): Promise<void>;
  assignSeries(itemIds: string[], seriesId: string | null): Promise<void>;
  setSeriesItemOrder(seriesId: string, itemIds: string[]): Promise<void>;
  listSuggestions(): Promise<GroupingSuggestion[]>;
  confirmSuggestion(suggestionId: string, seriesId?: string): Promise<void>;
  listReadingLists(): Promise<ReadingList[]>;
  getReadingList(
    id: string,
  ): Promise<{
    list: ReadingList;
    items: LibraryItem[];
    sourceItems: ReadingListSourceItem[];
    entries: ReadingListEntry[];
  } | null>;
  createReadingList(name: string, description?: string): Promise<ReadingList>;
  updateReadingList(
    id: string,
    name: string,
    description?: string,
  ): Promise<void>;
  setReadingListItems(listId: string, itemIds: string[]): Promise<void>;
  addReadingListItem(listId: string, itemId: string): Promise<void>;
  addReadingListSourceItem(
    listId: string,
    comic: ComicSummary,
  ): Promise<void>;
  setReadingListEntries(
    listId: string,
    entries: Array<
      { kind: 'library'; id: string } | { kind: 'source'; id: string }
    >,
  ): Promise<void>;
  removeReadingListSourceItem(listId: string, sourceId: string): Promise<void>;
  deleteSeries(id: string): Promise<void>;
  deleteReadingList(id: string): Promise<void>;
  listDownloads(): Promise<DownloadJob[]>;
  saveDownload(job: DownloadJob): Promise<void>;
  saveSourceSeries(candidate: SourceSeriesCandidate): Promise<SourceSeries>;
  listBookmarkedSourceSeries(): Promise<SourceSeries[]>;
  getSourceSeries(
    id: string,
  ): Promise<{ series: SourceSeries; issues: SourceSeriesIssue[] } | null>;
  setSourceSeriesBookmarked(
    id: string,
    bookmarked: boolean,
  ): Promise<SourceSeries>;
  saveStreamingSession(session: StreamingSession): Promise<void>;
  getStreamingSession(id: string): Promise<StreamingSession | null>;
  getStreamingSessionForComic(
    comicId: string,
  ): Promise<StreamingSession | null>;
  listStreamingSessions(): Promise<StreamingSession[]>;
  updateStreamingProgress(id: string, currentPage: number): Promise<void>;
}
