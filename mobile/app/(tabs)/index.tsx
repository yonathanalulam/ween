import { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import type {
  GroupingSuggestion,
  LibraryItem,
  LibraryStatus,
  ReadingList,
  Series,
  SourceSeries,
  StreamingSession,
} from '@/domain/models';
import { compareLibraryItems } from '@/domain/grouping';
import {
  libraryCoverUri,
  nextInReadingOrder,
  recentlyReadUnfinished,
} from '@/domain/libraryView';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { ensureLibraryCovers } from '@/services/library/coverCache';
import {
  ArchivePasswordRequiredError,
  pickAndImportComic,
} from '@/services/library/importComic';
import { describeDownloadError } from '@/services/downloads/errorMessages';
import { decodeSharedReadingList } from '@/services/lists/readingListSharing';
import { importSharedReadingList } from '@/services/lists/importSharedReadingList';
import { deleteLibraryItem } from '@/services/library/storage';
import { useAppStore } from '@/state/appStore';
import { fonts, useYomuTheme } from '@/theme/theme';
import { YomuText } from '@/components/YomuText';
import { Cover } from '@/components/Cover';
import { EmptyState } from '@/components/EmptyState';
import { InkButton } from '@/components/InkButton';
import { SegmentedProgress } from '@/components/SegmentedProgress';
import { comicGrid } from '@/theme/layout';
import { PasswordPrompt } from '@/components/PasswordPrompt';

type ViewMode = 'series' | 'lists' | 'ungrouped';
const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'series', label: 'Series' },
  { id: 'lists', label: 'Lists' },
  { id: 'ungrouped', label: 'Ungrouped' },
];
const STATUSES: { id: 'all' | LibraryStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'reading', label: 'Reading' },
  { id: 'unread', label: 'Unread' },
  { id: 'completed', label: 'Finished' },
];

type SeriesView = Series & {
  items: LibraryItem[];
  sourceSeries?: SourceSeries;
};
type ListView = ReadingList & {
  items: LibraryItem[];
  sourceItems: { sourceId: string; title: string; coverUrl?: string }[];
};
type ContinueEntry =
  | { kind: 'local'; item: LibraryItem; at: string }
  | { kind: 'stream'; session: StreamingSession; at: string };

export default function LibraryScreen() {
  const { colors } = useYomuTheme();
  const { width, fontScale } = useWindowDimensions();
  const revision = useAppStore((state) => state.libraryRevision);
  const refreshLibrary = useAppStore((state) => state.refreshLibrary);
  const [view, setView] = useState<ViewMode>('series');
  const [status, setStatus] = useState<'all' | LibraryStatus>('all');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [series, setSeries] = useState<SeriesView[]>([]);
  const [lists, setLists] = useState<ListView[]>([]);
  const [suggestions, setSuggestions] = useState<GroupingSuggestion[]>([]);
  const [continueEntries, setContinueEntries] = useState<ContinueEntry[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [groupModal, setGroupModal] = useState(false);
  const [listModal, setListModal] = useState(false);
  const [sharedListModal, setSharedListModal] = useState(false);
  const [passwordImport, setPasswordImport] =
    useState<ArchivePasswordRequiredError>();
  const [passwordImportBusy, setPasswordImportBusy] = useState(false);
  const { columns, gap, cardWidth } = comicGrid(width, fontScale);

  const load = useCallback(async () => {
    const [
      allItems,
      allSeries,
      allLists,
      pending,
      bookmarks,
      sessions,
      downloads,
    ] = await Promise.all([
      libraryRepository.listItems(),
      libraryRepository.listSeries(),
      libraryRepository.listReadingLists(),
      libraryRepository.listSuggestions(),
      libraryRepository.listBookmarkedSourceSeries(),
      libraryRepository.listStreamingSessions(),
      libraryRepository.listDownloads(),
    ]);
    setItems(allItems);
    setSuggestions(pending);
    setSeries(
      allSeries.map((entry) => ({
        ...entry,
        items: allItems
          .filter((item) => item.seriesId === entry.id)
          .sort(compareLibraryItems),
        sourceSeries: bookmarks.find(
          (bookmark) => bookmark.localSeriesId === entry.id,
        ),
      })),
    );
    setLists(
      await Promise.all(
        allLists.map(async (entry) => {
          const result = await libraryRepository.getReadingList(entry.id);
          return {
            ...entry,
            items: result?.items ?? [],
            sourceItems: result?.sourceItems ?? [],
          };
        }),
      ),
    );
    const activeIds = new Set(
      downloads
        .filter((job) => job.state === 'queued' || job.state === 'running')
        .map((job) => job.id),
    );
    const recent: ContinueEntry[] = recentlyReadUnfinished(allItems).map(
      (item) => ({ kind: 'local', item, at: item.lastReadAt! }),
    );
    recent.push(
      ...sessions
        .filter(
          (session) =>
            session.downloadJobId &&
            activeIds.has(session.downloadJobId) &&
            !allItems.some((item) => item.sourceId === session.comicId),
        )
        .map((session) => ({
          kind: 'stream' as const,
          session,
          at: session.updatedAt,
        })),
    );
    setContinueEntries(
      recent.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4),
    );
    setRefreshing(false);
    void ensureLibraryCovers(allItems, (id, uri) => {
      const patch = (item: LibraryItem) =>
        item.id === id ? { ...item, localCoverUri: uri } : item;
      setItems((current) => current.map(patch));
      setSeries((current) =>
        current.map((entry) => ({ ...entry, items: entry.items.map(patch) })),
      );
      setLists((current) =>
        current.map((entry) => ({ ...entry, items: entry.items.map(patch) })),
      );
      setContinueEntries((current) =>
        current.map((entry) =>
          entry.kind === 'local'
            ? { ...entry, item: patch(entry.item) }
            : entry,
        ),
      );
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load, revision]),
  );

  const filteredItems = useMemo(
    () =>
      items.filter((item) => {
        const matchesStatus = status === 'all' || item.status === status;
        const matchesQuery =
          !query ||
          item.displayTitle.toLowerCase().includes(query.toLowerCase());
        return matchesStatus && matchesQuery;
      }),
    [items, query, status],
  );

  const visibleSeries = series.filter(
    (entry) =>
      !query ||
      entry.name.toLowerCase().includes(query.toLowerCase()) ||
      entry.items.some((item) =>
        item.displayTitle.toLowerCase().includes(query.toLowerCase()),
      ),
  );
  const visibleLists = lists.filter(
    (entry) => !query || entry.name.toLowerCase().includes(query.toLowerCase()),
  );
  const ungrouped = filteredItems.filter((item) => !item.seriesId);

  const importFile = async () => {
    try {
      const item = await pickAndImportComic();
      if (item) refreshLibrary();
    } catch (caught) {
      if (caught instanceof ArchivePasswordRequiredError) {
        setPasswordImport(caught);
        return;
      }
      const description = describeDownloadError(
        caught,
        'The selected file could not be read.',
      );
      Alert.alert(description.title, description.message);
    }
  };

  const acceptSuggestion = async (suggestion: GroupingSuggestion) => {
    await libraryRepository.confirmSuggestion(suggestion.id);
    refreshLibrary();
  };

  const continueItem = (groupItems: LibraryItem[]) => {
    const target = nextInReadingOrder(groupItems);
    if (target)
      router.push({ pathname: '/reader/[id]', params: { id: target.id } });
  };

  const header = (
    <View style={styles.header}>
      <View style={styles.headingRow}>
        <View style={{ flex: 1 }}>
          <YomuText variant="hero" style={{ fontSize: 24 }}>
            Your library
          </YomuText>
        </View>
        <YomuText variant="caption" muted>
          {items.length} comics
        </YomuText>
        {view === 'lists' ? (
          <Pressable
            accessibilityLabel="Import shared list"
            onPress={() => setSharedListModal(true)}
            style={[styles.importButton, { backgroundColor: colors.mossSoft }]}
          >
            <Ionicons name="download-outline" size={21} color={colors.moss} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.segmented}>
        {VIEWS.map((entry) => (
          <Pressable
            key={entry.id}
            onPress={() => {
              setView(entry.id);
              setSelected([]);
            }}
            style={[
              styles.segment,
              {
                borderColor: colors.line,
                backgroundColor: entry.id === view ? colors.ink : 'transparent',
              },
            ]}
          >
            <YomuText
              variant="label"
              style={{
                color:
                  entry.id === view ? colors.background : colors.secondaryInk,
              }}
            >
              {entry.label}
            </YomuText>
            {entry.id === 'ungrouped' && ungrouped.length ? (
              <View
                style={[styles.badge, { backgroundColor: colors.persimmon }]}
              >
                <YomuText
                  variant="caption"
                  style={{ color: colors.elevated, fontSize: 9 }}
                >
                  {ungrouped.length}
                </YomuText>
              </View>
            ) : null}
          </Pressable>
        ))}
      </View>
      {continueEntries.length ? (
        <View style={styles.continueSection}>
          <YomuText variant="title" style={{ fontSize: 15 }}>
            Continue reading
          </YomuText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.continueCards}
          >
            {continueEntries.map((entry) => {
              const title =
                entry.kind === 'local'
                  ? entry.item.displayTitle
                  : entry.session.title;
              const cover =
                entry.kind === 'local'
                  ? libraryCoverUri(entry.item)
                  : entry.session.coverUrl;
              const page =
                entry.kind === 'local'
                  ? entry.item.currentPage
                  : entry.session.currentPage;
              const total =
                entry.kind === 'local'
                  ? entry.item.pageCount
                  : entry.session.pageCount;
              return (
                <Pressable
                  key={
                    entry.kind === 'local' ? entry.item.id : entry.session.id
                  }
                  onPress={() =>
                    router.push({
                      pathname: '/reader/[id]',
                      params:
                        entry.kind === 'local'
                          ? { id: entry.item.id }
                          : { id: entry.session.id, stream: '1' },
                    })
                  }
                  style={[
                    styles.continueCard,
                    { width: Math.min(width - 28, 360) },
                    {
                      backgroundColor: colors.elevated,
                      borderTopColor: colors.progress,
                    },
                  ]}
                >
                  <Cover uri={cover} width={60} radius={3} />
                  <View style={styles.continueCopy}>
                    <YomuText variant="label" numberOfLines={2}>
                      {title}
                    </YomuText>
                    <YomuText variant="caption" muted>
                      Page {page + 1} of {total}
                    </YomuText>
                    <SegmentedProgress
                      progress={total ? (page + 1) / total : 0}
                      label="Reading progress"
                    />
                    <View
                      style={[
                        styles.resumeKey,
                        { backgroundColor: colors.accent },
                      ]}
                    >
                      <Ionicons
                        name="play-outline"
                        size={13}
                        color={colors.onAccent}
                      />
                      <YomuText
                        variant="caption"
                        style={{ color: colors.onAccent }}
                      >
                        Resume reading
                      </YomuText>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.statuses}
      >
        {STATUSES.map((entry) => (
          <Pressable
            key={entry.id}
            onPress={() => setStatus(entry.id)}
            style={[
              styles.status,
              {
                borderColor: status === entry.id ? colors.moss : colors.line,
                backgroundColor:
                  status === entry.id ? colors.mossSoft : 'transparent',
              },
            ]}
          >
            <YomuText
              variant="caption"
              style={{
                color: status === entry.id ? colors.moss : colors.secondaryInk,
              }}
            >
              {entry.label}
            </YomuText>
          </Pressable>
        ))}
      </ScrollView>
      {view === 'ungrouped' && selected.length ? (
        <View
          style={[styles.selectionBar, { backgroundColor: colors.mossSoft }]}
        >
          <YomuText variant="label">{selected.length} selected</YomuText>
          <InkButton
            label="Group into series"
            kind="ghost"
            icon="albums-outline"
            onPress={() => setGroupModal(true)}
          />
        </View>
      ) : null}
    </View>
  );

  let data: (SeriesView | ListView | LibraryItem)[] =
    view === 'series'
      ? visibleSeries
      : view === 'lists'
        ? visibleLists
        : ungrouped;
  if (status !== 'all' && view !== 'ungrouped') {
    data = data.filter(
      (group) =>
        'items' in group &&
        ('sourceItems' in group && group.sourceItems.length > 0
          ? true
          : group.items.some((item) => item.status === status)),
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View
        style={[styles.pinnedSearch, { backgroundColor: colors.background }]}
      >
        <View
          style={[
            styles.search,
            { backgroundColor: colors.elevated, borderColor: colors.line },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={colors.moss} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search your library"
            placeholderTextColor={colors.faintInk}
            style={[
              styles.searchInput,
              { color: colors.ink, fontFamily: fonts.regular },
            ]}
          />
        </View>
      </View>
      <FlatList
        key={`${view}-${columns}`}
        data={data}
        numColumns={columns}
        keyExtractor={(entry) => entry.id}
        contentContainerStyle={styles.content}
        columnWrapperStyle={columns > 1 ? { gap } : undefined}
        ItemSeparatorComponent={() => <View style={{ height: 18 }} />}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <EmptyState
            icon={
              view === 'series'
                ? 'albums-outline'
                : view === 'lists'
                  ? 'list-outline'
                  : 'file-tray-outline'
            }
            title={
              view === 'series'
                ? 'No series yet'
                : view === 'lists'
                  ? 'No reading lists yet'
                  : 'Everything is grouped'
            }
            message={
              view === 'series'
                ? 'Import a comic, or select all RAR volumes together for a multipart issue, then confirm Yomu’s series suggestion.'
                : view === 'lists'
                  ? 'Create a reading order that can cross series and events.'
                  : 'New and unconfirmed comics will wait here.'
            }
            action={
              view === 'lists' ? (
                <InkButton
                  label="Create a list"
                  icon="add"
                  onPress={() => setListModal(true)}
                />
              ) : !items.length ? (
                <InkButton
                  label="Import comic"
                  icon="folder-open-outline"
                  onPress={() => void importFile()}
                />
              ) : undefined
            }
          />
        }
        renderItem={({ item }) =>
          view === 'series' ? (
            <SeriesCard
              entry={item as SeriesView}
              width={cardWidth}
              onOpen={() => {
                const entry = item as SeriesView;
                if (entry.sourceSeries)
                  router.push({
                    pathname: '/source-series/[id]',
                    params: { id: entry.sourceSeries.id },
                  });
                else
                  router.push({
                    pathname: '/series/[id]',
                    params: { id: entry.id },
                  });
              }}
              onContinue={() => continueItem((item as SeriesView).items)}
            />
          ) : view === 'lists' ? (
            <ListCard
              entry={item as ListView}
              width={cardWidth}
              onOpen={() =>
                router.push({ pathname: '/list/[id]', params: { id: item.id } })
              }
            />
          ) : (
            <UngroupedCard
              item={item as LibraryItem}
              width={cardWidth}
              selected={selected.includes(item.id)}
              suggestion={suggestions.find(
                (entry) => entry.libraryItemId === item.id,
              )}
              onToggle={() =>
                setSelected((current) =>
                  current.includes(item.id)
                    ? current.filter((id) => id !== item.id)
                    : [...current, item.id],
                )
              }
              onAccept={(suggestion) => void acceptSuggestion(suggestion)}
              onRead={() =>
                router.push({
                  pathname: '/reader/[id]',
                  params: { id: item.id },
                })
              }
              onDelete={() =>
                Alert.alert(
                  'Delete comic?',
                  'The archive, extracted pages, and library record will be removed from this device.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Delete',
                      style: 'destructive',
                      onPress: async () => {
                        await deleteLibraryItem(item as LibraryItem);
                        refreshLibrary();
                      },
                    },
                  ],
                )
              }
            />
          )
        }
        refreshControl={
          <RefreshControl
            tintColor={colors.moss}
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
          />
        }
      />
      {view === 'lists' && lists.length ? (
        <Pressable
          onPress={() => setListModal(true)}
          style={[styles.fab, { backgroundColor: colors.ink }]}
        >
          <Ionicons name="add" size={25} color={colors.background} />
        </Pressable>
      ) : null}
      <GroupModal
        visible={groupModal}
        itemIds={selected}
        series={series}
        onClose={() => setGroupModal(false)}
        onDone={() => {
          setGroupModal(false);
          setSelected([]);
          refreshLibrary();
        }}
      />
      <NewListModal
        visible={listModal}
        onClose={() => setListModal(false)}
        onDone={(id) => {
          setListModal(false);
          refreshLibrary();
          router.push({ pathname: '/list/[id]', params: { id } });
        }}
      />
      <ImportSharedListModal
        visible={sharedListModal}
        onClose={() => setSharedListModal(false)}
        onDone={() => {
          setSharedListModal(false);
          refreshLibrary();
        }}
      />
      <PasswordPrompt
        visible={Boolean(passwordImport)}
        busy={passwordImportBusy}
        onCancel={() => setPasswordImport(undefined)}
        onSubmit={async (password) => {
          if (!passwordImport) return;
          setPasswordImportBusy(true);
          try {
            await passwordImport.retry(password);
            setPasswordImport(undefined);
            refreshLibrary();
          } catch (caught) {
            const description = describeDownloadError(
              caught,
              'The archive password did not open this file.',
            );
            Alert.alert(description.title, description.message);
          } finally {
            setPasswordImportBusy(false);
          }
        }}
      />
    </View>
  );
}

function SeriesCard({
  entry,
  width,
  onOpen,
  onContinue,
}: {
  entry: SeriesView;
  width: number;
  onOpen: () => void;
  onContinue: () => void;
}) {
  const { colors } = useYomuTheme();
  const coverItem =
    entry.items.find((item) => item.id === entry.coverItemId) ?? entry.items[0];
  const unfinished = entry.items.some((item) => item.status !== 'completed');
  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [
        styles.groupCard,
        {
          width,
          opacity: pressed ? 0.72 : 1,
          backgroundColor: colors.background,
          borderColor: colors.line,
        },
      ]}
    >
      <Cover
        uri={
          coverItem ? libraryCoverUri(coverItem) : entry.sourceSeries?.coverUrl
        }
        width={width}
        radius={3}
      />
      <View style={styles.groupCopy}>
        <YomuText variant="label" numberOfLines={2}>
          {entry.name}
        </YomuText>
        <YomuText variant="caption" muted>
          {entry.items.length} {entry.items.length === 1 ? 'issue' : 'issues'}
        </YomuText>
        {unfinished ? (
          <Pressable onPress={onContinue} style={styles.continue}>
            <Ionicons name="play" size={12} color={colors.moss} />
            <YomuText variant="caption" style={{ color: colors.moss }}>
              {entry.items.some((item) => item.lastReadAt)
                ? 'Continue'
                : 'Start'}
            </YomuText>
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );
}

function ListCard({
  entry,
  width,
  onOpen,
}: {
  entry: ListView;
  width: number;
  onOpen: () => void;
}) {
  const { colors } = useYomuTheme();
  const previewWidth = width * 0.54;
  const covers = [
    ...entry.items.map((item) => libraryCoverUri(item)),
    ...entry.sourceItems.map((item) => item.coverUrl),
  ];
  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [
        styles.groupCard,
        {
          width,
          opacity: pressed ? 0.72 : 1,
          backgroundColor: colors.background,
          borderColor: colors.line,
        },
      ]}
    >
      <View
        style={[
          styles.listCollage,
          { height: width * 1.52, backgroundColor: colors.surface },
        ]}
      >
        {covers.slice(0, 3).map((cover, index) => (
          <View
            key={`${entry.id}-cover-${index}`}
            style={{
              position: 'absolute',
              left: index * (width * 0.14) + 8,
              top: index * 10 + 8,
              transform: [{ rotate: `${(index - 1) * 2.4}deg` }],
            }}
          >
            <Cover uri={cover} width={previewWidth} />
          </View>
        ))}
        {!covers.length ? (
          <Ionicons name="list-outline" size={34} color={colors.moss} />
        ) : null}
      </View>
      <View style={styles.groupCopy}>
        <YomuText variant="label" numberOfLines={2}>
          {entry.name}
        </YomuText>
        <YomuText variant="caption" muted>
          {covers.length} {covers.length === 1 ? 'issue' : 'issues'}
        </YomuText>
      </View>
    </Pressable>
  );
}

function UngroupedCard({
  item,
  width,
  suggestion,
  selected,
  onToggle,
  onAccept,
  onRead,
  onDelete,
}: {
  item: LibraryItem;
  width: number;
  suggestion?: GroupingSuggestion;
  selected: boolean;
  onToggle: () => void;
  onAccept: (suggestion: GroupingSuggestion) => void;
  onRead: () => void;
  onDelete: () => void;
}) {
  const { colors } = useYomuTheme();
  return (
    <View
      style={[
        styles.issueCard,
        {
          width,
          backgroundColor: colors.elevated,
          borderColor: selected ? colors.moss : colors.line,
        },
      ]}
    >
      <Pressable onPress={onRead} onLongPress={onToggle}>
        <Cover uri={libraryCoverUri(item)} width={width} radius={3} />
      </Pressable>
      <Pressable
        accessibilityLabel={selected ? 'Deselect issue' : 'Select issue'}
        onPress={onToggle}
        style={[styles.cardSelect, { backgroundColor: colors.elevated }]}
      >
        <Ionicons
          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
          size={22}
          color={selected ? colors.moss : colors.secondaryInk}
        />
      </Pressable>
      <Pressable onPress={onRead}>
        <YomuText variant="label" numberOfLines={2}>
          {item.displayTitle}
        </YomuText>
        <YomuText variant="caption" muted>
          {item.status === 'completed'
            ? 'Finished'
            : item.lastReadAt
              ? `Page ${item.currentPage + 1}`
              : 'Unread'}
        </YomuText>
      </Pressable>
      <View style={styles.cardActions}>
        {suggestion ? (
          <Pressable
            accessibilityLabel={`Group in ${suggestion.suggestedName}`}
            onPress={() => onAccept(suggestion)}
            style={styles.accept}
          >
            <Ionicons name="sparkles-outline" size={14} color={colors.moss} />
            <YomuText variant="caption" style={{ color: colors.moss }}>
              Group
            </YomuText>
          </Pressable>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        <Pressable
          accessibilityLabel="More issue options"
          onPress={onDelete}
          hitSlop={8}
        >
          <Ionicons
            name="ellipsis-horizontal"
            size={19}
            color={colors.faintInk}
          />
        </Pressable>
      </View>
    </View>
  );
}

function GroupModal({
  visible,
  itemIds,
  series,
  onClose,
  onDone,
}: {
  visible: boolean;
  itemIds: string[];
  series: Series[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { colors } = useYomuTheme();
  const [name, setName] = useState('');
  const [year, setYear] = useState('');
  const assign = async (seriesId: string) => {
    await libraryRepository.assignSeries(itemIds, seriesId);
    onDone();
  };
  const create = async () => {
    if (!name.trim()) return;
    const result = await libraryRepository.createSeries({
      name: name.trim(),
      startYear: year ? Number(year) : undefined,
      volume: undefined,
    });
    await assign(result.id);
    setName('');
    setYear('');
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.scrim} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.elevated }]}>
        <View style={styles.sheetHandle} />
        <YomuText variant="title">
          Group {itemIds.length} {itemIds.length === 1 ? 'comic' : 'comics'}
        </YomuText>
        {series.length ? (
          <>
            <YomuText variant="caption" muted>
              CHOOSE AN EXISTING SERIES
            </YomuText>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}
            >
              {series.map((entry) => (
                <Pressable
                  key={entry.id}
                  onPress={() => void assign(entry.id)}
                  style={[styles.seriesChoice, { borderColor: colors.line }]}
                >
                  <YomuText variant="label" numberOfLines={2}>
                    {entry.name}
                  </YomuText>
                  <YomuText variant="caption" muted>
                    {entry.startYear ?? 'Start year unknown'}
                  </YomuText>
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : null}
        <YomuText variant="caption" muted>
          OR CREATE A SERIES
        </YomuText>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Series name"
          placeholderTextColor={colors.faintInk}
          style={[
            styles.modalInput,
            {
              color: colors.ink,
              borderColor: colors.line,
              fontFamily: fonts.regular,
            },
          ]}
        />
        <TextInput
          value={year}
          onChangeText={setYear}
          keyboardType="number-pad"
          placeholder="Start year (optional)"
          placeholderTextColor={colors.faintInk}
          style={[
            styles.modalInput,
            {
              color: colors.ink,
              borderColor: colors.line,
              fontFamily: fonts.regular,
            },
          ]}
        />
        <InkButton
          label="Create and group"
          onPress={() => void create()}
          disabled={!name.trim()}
        />
      </View>
    </Modal>
  );
}

function ImportSharedListModal({
  visible,
  onClose,
  onDone,
}: {
  visible: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { colors } = useYomuTheme();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const importList = async () => {
    if (!code.trim() || busy) return;
    setBusy(true);
    try {
      const payload = decodeSharedReadingList(code);
      const list = await importSharedReadingList(payload);
      setCode('');
      onDone();
      Alert.alert('List imported', `${list.name} is now in your Library.`);
    } catch (caught) {
      Alert.alert(
        'Could not import list',
        caught instanceof Error
          ? caught.message
          : 'That shared list could not be imported.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.scrim} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.elevated }]}>
        <View style={styles.sheetHandle} />
        <YomuText variant="title">Import shared list</YomuText>
        <YomuText muted>
          Paste a Yomu link or the full YOMU-LIST-1 code someone shared with
          you.
        </YomuText>
        <TextInput
          value={code}
          onChangeText={setCode}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="yomu://list/import?..."
          placeholderTextColor={colors.faintInk}
          style={[
            styles.modalInput,
            styles.descriptionInput,
            {
              color: colors.ink,
              borderColor: colors.line,
              fontFamily: fonts.regular,
              textAlignVertical: 'top',
              paddingTop: 12,
            },
          ]}
        />
        <InkButton
          label={busy ? 'Importing…' : 'Import list'}
          onPress={() => void importList()}
          disabled={!code.trim() || busy}
        />
      </View>
    </Modal>
  );
}

function NewListModal({
  visible,
  onClose,
  onDone,
}: {
  visible: boolean;
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const { colors } = useYomuTheme();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const create = async () => {
    if (!name.trim()) return;
    const list = await libraryRepository.createReadingList(
      name.trim(),
      description.trim() || undefined,
    );
    setName('');
    setDescription('');
    onDone(list.id);
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable style={styles.scrim} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.elevated }]}>
        <View style={styles.sheetHandle} />
        <YomuText variant="title">New reading list</YomuText>
        <YomuText muted>
          Build a creator run, crossover, or your own path through the shelves.
        </YomuText>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="List name"
          placeholderTextColor={colors.faintInk}
          style={[
            styles.modalInput,
            {
              color: colors.ink,
              borderColor: colors.line,
              fontFamily: fonts.regular,
            },
          ]}
        />
        <TextInput
          value={description}
          onChangeText={setDescription}
          multiline
          placeholder="A short note (optional)"
          placeholderTextColor={colors.faintInk}
          style={[
            styles.modalInput,
            styles.descriptionInput,
            {
              color: colors.ink,
              borderColor: colors.line,
              fontFamily: fonts.regular,
            },
          ]}
        />
        <InkButton
          label="Create list"
          onPress={() => void create()}
          disabled={!name.trim()}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  pinnedSearch: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
    zIndex: 2,
  },
  content: { paddingHorizontal: 14, paddingBottom: 28 },
  header: { gap: 12, paddingTop: 8, paddingBottom: 18 },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  continueSection: { gap: 10 },
  continueCards: { gap: 10, paddingRight: 14 },
  continueCard: {
    minHeight: 118,
    borderRadius: 2,
    borderTopWidth: 2,
    padding: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  continueCopy: { flex: 1, gap: 6 },
  resumeKey: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 3,
  },
  importButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    minHeight: 44,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 15,
  },
  searchInput: { flex: 1, fontSize: 13, minHeight: 44 },
  segmented: { flexDirection: 'row', gap: 4 },
  segment: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 3,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  badge: {
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  statuses: { gap: 8 },
  status: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: 4,
    borderWidth: 1,
  },
  selectionBar: {
    padding: 10,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  groupCard: { gap: 7, borderRadius: 3 },
  groupCopy: { gap: 3 },
  continue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
    minHeight: 44,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  listCollage: {
    borderRadius: 5,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  issueCard: { borderRadius: 3, borderWidth: 0, padding: 0, gap: 7 },
  cardSelect: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 44,
    height: 44,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardActions: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  accept: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  fab: {
    position: 'absolute',
    right: 24,
    bottom: 24,
    width: 55,
    height: 55,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
  scrim: {
    position: 'absolute',
    inset: 0,
    backgroundColor: 'rgba(8, 10, 8, 0.48)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 22,
    paddingBottom: 36,
    gap: 16,
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94978E',
    opacity: 0.5,
    alignSelf: 'center',
    marginBottom: 2,
  },
  seriesChoice: {
    width: 150,
    minHeight: 76,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  modalInput: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  descriptionInput: { height: 88, paddingTop: 12, textAlignVertical: 'top' },
});
