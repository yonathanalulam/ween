import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { ComicSummary, ReadingList } from '@/domain/models';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { getComicsSource } from '@/services/getComics/GetComicsSource';
import { useYomuTheme, fonts } from '@/theme/theme';
import { YomuText } from '@/components/YomuText';
import { comicGrid } from '@/theme/layout';
import { ComicCard } from '@/components/ComicCard';
import { EmptyState } from '@/components/EmptyState';
import { PressableScale } from '@/components/PressableScale';

const FILTERS = ['All', 'Marvel', 'DC', 'Image'] as const;

export default function SearchScreen() {
  const { colors } = useYomuTheme();
  const { width, fontScale } = useWindowDimensions();
  const { columns, gap: gutter, cardWidth } = comicGrid(width, fontScale);
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [items, setItems] = useState<ComicSummary[]>([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();
  const [listComic, setListComic] = useState<ComicSummary>();

  useEffect(() => {
    void getComicsSource
      .browse(1)
      .then((result) => {
        setItems(result.items);
        setPage(result.page);
        setHasNext(result.hasNextPage);
      })
      .catch((caught) =>
        setError(
          caught instanceof Error
            ? caught.message
            : 'GetComics could not be reached.',
        ),
      )
      .finally(() => setLoading(false));
  }, []);

  const load = useCallback(
    async (nextPage = 1, append = false, requestedQuery = activeQuery) => {
      if (!append) setLoading(true);
      setError(undefined);
      try {
        const result = requestedQuery
          ? await getComicsSource.search(requestedQuery, nextPage)
          : await getComicsSource.browse(
              nextPage,
              filter === 'All' ? undefined : filter,
            );
        const merged = append
          ? [
              ...items,
              ...result.items.filter(
                (item) => !items.some((old) => old.id === item.id),
              ),
            ]
          : result.items;
        setItems(merged);
        setPage(result.page);
        setHasNext(result.hasNextPage);
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : 'GetComics could not be reached.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeQuery, filter, items],
  );

  const submitSearch = () => {
    const next = query.trim();
    if (!next) {
      clearSearch();
      return;
    }
    setLoading(true);
    setItems([]);
    setActiveQuery(next);
    void load(1, false, next);
  };

  const clearSearch = () => {
    setQuery('');
    setActiveQuery('');
    void load(1, false, '');
  };

  const selectFilter = (next: (typeof FILTERS)[number]) => {
    setFilter(next);
    setQuery('');
    setActiveQuery('');
    setError(undefined);
    setLoading(true);
    void (async () => {
      try {
        const result = await getComicsSource.browse(
          1,
          next === 'All' ? undefined : next,
        );
        setItems(result.items);
        setPage(result.page);
        setHasNext(result.hasNextPage);
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : 'GetComics could not be reached.',
        );
      } finally {
        setLoading(false);
      }
    })();
  };

  const openIssue = (comic: ComicSummary) =>
    router.push({
      pathname: '/comic/[id]',
      params: { id: comic.id, url: comic.sourceUrl },
    });
  const results = items;

  const header = (
    <View style={styles.header}>
      <View style={styles.intro}>
        <YomuText variant="hero" style={{ fontSize: 24 }}>
          Search
        </YomuText>
      </View>
      {!activeQuery && (
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={FILTERS}
          keyExtractor={(item) => item}
          contentContainerStyle={styles.filters}
          renderItem={({ item }) => {
            const active = item === filter;
            return (
              <PressableScale
                onPress={() => selectFilter(item)}
                style={[
                  styles.filter,
                  {
                    backgroundColor: active ? colors.mossSoft : 'transparent',
                    borderColor: active ? colors.mossSoft : colors.line,
                  },
                ]}
              >
                <YomuText
                  variant="label"
                  style={{ color: active ? colors.moss : colors.secondaryInk }}
                >
                  {item}
                </YomuText>
              </PressableScale>
            );
          }}
        />
      )}
      <View style={styles.sectionRow}>
        <View style={{ flex: 1 }}>
          <YomuText variant="title" style={{ fontSize: 16 }}>
            {activeQuery
              ? `Results for “${activeQuery}”`
              : filter === 'All'
                ? 'New arrivals'
                : filter}
          </YomuText>
        </View>
        {results.length ? (
          <YomuText variant="caption" muted>
            {results.length} shown
          </YomuText>
        ) : null}
      </View>
    </View>
  );

  const searchBar = (
    <View style={[styles.pinnedSearch, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.search,
          { backgroundColor: colors.elevated, borderColor: colors.line },
        ]}
      >
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={submitSearch}
          returnKeyType="search"
          placeholder="Batman, Spider-Man, Saga…"
          placeholderTextColor={colors.faintInk}
          style={[
            styles.input,
            { color: colors.ink, fontFamily: fonts.regular },
          ]}
        />
        <PressableScale
          accessibilityLabel="Search GetComics"
          onPress={submitSearch}
          style={[styles.searchKey, { backgroundColor: colors.accent }]}
        >
          <Ionicons name="search-outline" size={18} color={colors.onAccent} />
        </PressableScale>
        {query ? (
          <Pressable
            accessibilityLabel="Clear search"
            onPress={clearSearch}
            style={{
              minWidth: 44,
              minHeight: 44,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="close-circle" size={19} color={colors.faintInk} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      {searchBar}
      {loading && !items.length ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.moss} />
          <YomuText muted>
            {activeQuery ? 'Searching GetComics…' : 'Opening the catalog…'}
          </YomuText>
        </View>
      ) : (
        <FlatList
          key={`${columns}-${activeQuery ? 'search' : 'browse'}`}
          data={results}
          numColumns={columns}
          keyExtractor={(item) => `issue-${item.id}`}
          style={styles.results}
          contentContainerStyle={styles.content}
          columnWrapperStyle={columns > 1 ? { gap: gutter } : undefined}
          ItemSeparatorComponent={() => <View style={{ height: 18 }} />}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <EmptyState
              icon="search-outline"
              title={error ? 'The shelf is out of reach' : 'Nothing found'}
              message={error ?? 'Try a broader title or another publisher.'}
            />
          }
          ListFooterComponent={
            hasNext ? (
              <Pressable
                onPress={() => void load(page + 1, true)}
                style={[styles.more, { borderColor: colors.line }]}
              >
                <YomuText variant="label">Load more</YomuText>
                <Ionicons name="arrow-down" size={17} color={colors.ink} />
              </Pressable>
            ) : (
              <View style={{ height: 24 }} />
            )
          }
          renderItem={({ item }) => (
            <ComicCard
              comic={item}
              width={cardWidth}
              onPress={() => openIssue(item)}
              onAddToList={() => setListComic(item)}
            />
          )}
          refreshControl={
            <RefreshControl
              tintColor={colors.moss}
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load(1, false);
              }}
            />
          }
        />
      )}
      {listComic ? (
        <SearchListPicker
          comic={listComic}
          onClose={() => setListComic(undefined)}
        />
      ) : null}
    </View>
  );
}

function SearchListPicker({
  comic,
  onClose,
}: {
  comic: ComicSummary;
  onClose: () => void;
}) {
  const { colors } = useYomuTheme();
  const [lists, setLists] = useState<ReadingList[]>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    void libraryRepository.listReadingLists().then(setLists);
  }, []);

  const addToList = async (list: ReadingList) => {
    const local = (await libraryRepository.listItems()).find(
      (item) => item.sourceId === comic.id,
    );
    if (local) await libraryRepository.addReadingListItem(list.id, local.id);
    else await libraryRepository.addReadingListSourceItem(list.id, comic);
    Alert.alert('Added to list', `${comic.title} is now in ${list.name}.`);
    onClose();
  };

  const create = async () => {
    if (!name.trim()) return;
    const list = await libraryRepository.createReadingList(
      name.trim(),
      description.trim() || undefined,
    );
    await libraryRepository.addReadingListSourceItem(list.id, comic);
    Alert.alert('List created', `${comic.title} is now in ${list.name}.`);
    onClose();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} />
      <View style={[styles.listSheet, { backgroundColor: colors.elevated }]}>
        <View style={styles.sheetHeader}>
          <View style={{ flex: 1 }}>
            <YomuText variant="title">Add to reading list</YomuText>
            <YomuText variant="caption" muted numberOfLines={1}>
              {comic.title}
            </YomuText>
          </View>
          <Pressable onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={22} color={colors.ink} />
          </Pressable>
        </View>
        {!creating ? (
          <>
            <PressableScale
              onPress={() => setCreating(true)}
              style={[styles.createList, { borderColor: colors.moss }]}
            >
              <Ionicons name="add" size={19} color={colors.moss} />
              <YomuText variant="label" style={{ color: colors.moss }}>
                Create a new list
              </YomuText>
            </PressableScale>
            <FlatList
              data={lists}
              keyExtractor={(item) => item.id}
              style={styles.listChoices}
              ListEmptyComponent={
                <YomuText muted>No lists yet. Create one above.</YomuText>
              }
              renderItem={({ item }) => (
                <PressableScale
                  onPress={() => void addToList(item)}
                  style={[styles.listChoice, { borderColor: colors.line }]}
                >
                  <Ionicons name="list-outline" size={20} color={colors.moss} />
                  <View style={{ flex: 1 }}>
                    <YomuText variant="label">{item.name}</YomuText>
                    {item.description ? (
                      <YomuText variant="caption" muted numberOfLines={1}>
                        {item.description}
                      </YomuText>
                    ) : null}
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={colors.faintInk}
                  />
                </PressableScale>
              )}
            />
          </>
        ) : (
          <View style={styles.createForm}>
            <TextInput
              autoFocus
              value={name}
              onChangeText={setName}
              placeholder="List name"
              placeholderTextColor={colors.faintInk}
              style={[
                styles.modalInput,
                { color: colors.ink, borderColor: colors.line },
              ]}
            />
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="Description (optional)"
              placeholderTextColor={colors.faintInk}
              style={[
                styles.modalInput,
                { color: colors.ink, borderColor: colors.line },
              ]}
            />
            <Pressable
              onPress={() => void create()}
              disabled={!name.trim()}
              style={[
                styles.createButton,
                { backgroundColor: name.trim() ? colors.ink : colors.surface },
              ]}
            >
              <YomuText
                variant="label"
                style={{
                  color: name.trim() ? colors.background : colors.faintInk,
                }}
              >
                Create and add comic
              </YomuText>
            </Pressable>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  results: { flex: 1 },
  pinnedSearch: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
    zIndex: 2,
  },
  content: { paddingHorizontal: 14, paddingBottom: 32 },
  header: { paddingTop: 14, paddingBottom: 18, gap: 12 },
  intro: { gap: 8, maxWidth: 520 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  input: { flex: 1, fontSize: 13, minHeight: 44 },
  searchKey: {
    width: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 3,
  },
  filters: { gap: 9 },
  filter: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 9,
    minHeight: 44,
    justifyContent: 'center',
  },
  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 6,
    gap: 12,
  },
  identifying: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 6,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  more: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 4,
    paddingVertical: 12,
    paddingHorizontal: 18,
    marginTop: 32,
  },
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(8,10,8,.48)',
  },
  listSheet: {
    maxHeight: '76%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 22,
    paddingBottom: 34,
    gap: 14,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  createList: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  listChoices: { flexGrow: 0 },
  listChoice: {
    minHeight: 58,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  createForm: { gap: 12 },
  modalInput: {
    minHeight: 49,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  createButton: {
    minHeight: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
