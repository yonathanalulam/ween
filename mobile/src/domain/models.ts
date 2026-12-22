export type Publisher = 'Marvel' | 'DC' | 'Image' | 'Other';

export type ComicSummary = {
  id: string;
  sourceUrl: string;
  title: string;
  coverUrl?: string;
  excerpt?: string;
  year?: number;
  publisher: Publisher;
  postedAt?: string;
  sourceSeriesKey?: string;
};

export type DownloadOption = {
  id: string;
  label: string;
  host: string;
  url: string;
  sizeLabel?: string;
  kind: 'direct' | 'external';
};

export type ComicDetails = ComicSummary & {
  description: string;
  language?: string;
  imageFormat?: string;
  readOnlineUrl?: string;
  downloadOptions: DownloadOption[];
};

export type SourceSeriesIssue = ComicSummary & {
  sourceSeriesId?: string;
  issueLabel?: string;
  issueNumber?: number;
  editionType: EditionType;
  discoveredAt: string;
};

export type SourceSeriesCandidate = {
  source: 'getcomics';
  sourceKey: string;
  name: string;
  publisher: Publisher;
  startYear?: number;
  coverUrl?: string;
  issues: SourceSeriesIssue[];
};

export type SourceSeries = Omit<SourceSeriesCandidate, 'issues'> & {
  id: string;
  localSeriesId?: string;
  bookmarkedAt?: string;
  lastRefreshedAt: string;
  createdAt: string;
  updatedAt: string;
  issueCount: number;
};

export type LibraryStatus = 'unread' | 'reading' | 'completed';
export type EditionType = 'issue' | 'annual' | 'special' | 'collection';

export type ComicFileFormat =
  | 'cbz'
  | 'cbr'
  | '7z'
  | 'epub'
  | 'pdf'
  | 'folder'
  | 'image'
  | 'unknown';

export type LibraryItem = {
  id: string;
  sourceId?: string;
  sourceUrl?: string;
  originalTitle: string;
  displayTitle: string;
  coverUrl?: string;
  localCoverUri?: string;
  archiveUri: string;
  fileFormat?: ComicFileFormat;
  cacheDirectory?: string;
  issueLabel?: string;
  issueNumber?: number;
  editionType: EditionType;
  publishedYear?: number;
  seriesId?: string;
  seriesPosition?: number;
  pageCount: number;
  currentPage: number;
  status: LibraryStatus;
  addedAt: string;
  lastReadAt?: string;
};

export type Series = {
  id: string;
  name: string;
  startYear?: number;
  volume?: string;
  coverItemId?: string;
  createdAt: string;
  updatedAt: string;
};

export type ReadingList = {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
};

export type ReadingListItem = {
  listId: string;
  libraryItemId: string;
  position: number;
};

export type ReadingListSourceItem = {
  listId: string;
  sourceId: string;
  sourceUrl: string;
  title: string;
  coverUrl?: string;
  publisher: Publisher;
  year?: number;
  issueLabel?: string;
  issueNumber?: number;
  editionType: EditionType;
  position: number;
};

export type ReadingListEntry =
  | { kind: 'library'; item: LibraryItem; position: number }
  | { kind: 'source'; item: ReadingListSourceItem; position: number };

export type GroupingSuggestion = {
  id: string;
  libraryItemId: string;
  suggestedSeriesId?: string;
  suggestedName: string;
  suggestedStartYear?: number;
  confidence: number;
  reason: string;
  state: 'pending' | 'accepted' | 'dismissed';
  createdAt: string;
};

export type DownloadState =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type DownloadJob = {
  id: string;
  nativeId?: string;
  comicId: string;
  title: string;
  sourceUrl: string;
  sourcePageUrl?: string;
  destinationUri: string;
  fileName?: string;
  mimeType?: string;
  detectedFormat?: ComicFileFormat;
  readable?: boolean;
  coverUrl?: string;
  state: DownloadState;
  progress: number;
  bytesDownloaded: number;
  totalBytes?: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
};

export type StreamingSession = {
  id: string;
  comicId: string;
  title: string;
  sourceUrl: string;
  coverUrl?: string;
  downloadJobId?: string;
  wifiOnly: boolean;
  pageCount: number;
  currentPage: number;
  createdAt: string;
  updatedAt: string;
};

export type PageResult<T> = {
  items: T[];
  page: number;
  hasNextPage: boolean;
};
