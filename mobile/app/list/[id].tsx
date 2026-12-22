import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DraggableFlatList, {
  ScaleDecorator,
  type RenderItemParams,
} from 'react-native-draggable-flatlist';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type {
  LibraryItem,
  ReadingList,
  ReadingListEntry,
} from '@/domain/models';
import { libraryCoverUri, nextInReadingOrder } from '@/domain/libraryView';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { useAppStore } from '@/state/appStore';
import { fonts, useYomuTheme } from '@/theme/theme';
import { YomuText } from '@/components/YomuText';
import { Cover } from '@/components/Cover';
import { InkButton } from '@/components/InkButton';
import { PressableScale } from '@/components/PressableScale';
import { getComicsSource } from '@/services/getComics/GetComicsSource';
import type { ComicSummary } from '@/domain/models';
import {
  createSharedReadingList,
  encodeSharedReadingList,
  sharedReadingListLink,
} from '@/services/lists/readingListSharing';

export default function ReadingListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useYomuTheme();
  const refreshLibrary = useAppStore((state) => state.refreshLibrary);
  const [list, setList] = useState<ReadingList>();
  const [entries, setEntries] = useState<ReadingListEntry[]>([]);
  const [allItems, setAllItems] = useState<LibraryItem[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [editing, setEditing] = useState(false);
  const load = useCallback(async () => {
    const [result, library] = await Promise.all([
      libraryRepository.getReadingList(id),
      libraryRepository.listItems(),
    ]);
    if (result) {
      setList(result.list);
      setEntries(result.entries);
    }
    setAllItems(library);
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  if (!list)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <YomuText muted>Opening reading list…</YomuText>
      </View>
    );
  const saveOrder = async (ordered: ReadingListEntry[]) => {
    setEntries(ordered);
    await libraryRepository.setReadingListEntries(
      list.id,
      ordered.map((entry) =>
        entry.kind === 'library'
          ? { kind: 'library' as const, id: entry.item.id }
          : { kind: 'source' as const, id: entry.item.sourceId },
      ),
    );
    refreshLibrary();
  };
  const remove = (entry: ReadingListEntry) => {
    const title =
      entry.kind === 'library' ? entry.item.displayTitle : entry.item.title;
    return Alert.alert(
      'Remove from list?',
      `${title} will remain available elsewhere.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          onPress: () =>
            void saveOrder(
              entries.filter((current) =>
                current.kind === 'library' && entry.kind === 'library'
                  ? current.item.id !== entry.item.id
                  : current.kind === 'source' && entry.kind === 'source'
                    ? current.item.sourceId !== entry.item.sourceId
                    : true,
              ),
            ),
        },
      ],
    );
  };
  const continueReading = () => {
    const target = nextInReadingOrder(
      entries
        .filter(
          (entry): entry is Extract<ReadingListEntry, { kind: 'library' }> =>
            entry.kind === 'library',
        )
        .map((entry) => entry.item),
    );
    if (target)
      router.push({ pathname: '/reader/[id]', params: { id: target.id } });
  };
  const addSearchComic = async (comic: ComicSummary) => {
    try {
      const local = allItems.find((item) => item.sourceId === comic.id);
      if (local) await libraryRepository.addReadingListItem(list.id, local.id);
      else await libraryRepository.addReadingListSourceItem(list.id, comic);
      await load();
      refreshLibrary();
      Alert.alert('Added to list', `${comic.title} is now in ${list.name}.`);
    } catch (caught) {
      Alert.alert(
        'Could not add comic',
        caught instanceof Error
          ? caught.message
          : 'The comic could not be added to this list.',
      );
    }
  };
  const deleteList = () =>
    Alert.alert(
      'Delete this list?',
      'The comics and their reading progress will stay in your library.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete list',
          style: 'destructive',
          onPress: async () => {
            await libraryRepository.deleteReadingList(list.id);
            refreshLibrary();
            router.back();
          },
        },
      ],
    );
  const shareList = async () => {
    const payload = createSharedReadingList(list, entries);
    const link = sharedReadingListLink(payload);
    await Share.share({
      title: list.name,
      message: `${list.name}\n\nOpen in Yomu:\n${link}\n\nOr enter this code in Yomu:\n${encodeSharedReadingList(payload)}`,
    });
  };
  const renderItem = ({
    item,
    drag,
    isActive,
    getIndex,
  }: RenderItemParams<ReadingListEntry>) => {
    const isSource = item.kind === 'source';
    const title = isSource ? item.item.title : item.item.displayTitle;
    const cover = isSource ? item.item.coverUrl : libraryCoverUri(item.item);
    const subtitle = isSource
      ? 'From search · Open details to download'
      : item.item.status === 'completed'
        ? 'Finished'
        : item.item.status === 'reading'
          ? `Page ${item.item.currentPage + 1}`
          : 'Unread';
    return (
      <ScaleDecorator>
        <Pressable
          onPress={() => {
            if (isSource && item.item.sourceUrl) {
              router.push({
                pathname: '/comic/[id]',
                params: { id: item.item.sourceId, url: item.item.sourceUrl },
              });
            } else if (!isSource) {
              router.push({
                pathname: '/reader/[id]',
                params: { id: item.item.id },
              });
            }
          }}
          onLongPress={drag}
          disabled={isActive}
          style={[
            styles.issue,
            {
              backgroundColor: colors.elevated,
              borderColor: isActive ? colors.moss : colors.line,
            },
          ]}
        >
          <View style={[styles.order, { backgroundColor: colors.mossSoft }]}>
            <YomuText variant="caption" style={{ color: colors.moss }}>
              {(getIndex() ?? 0) + 1}
            </YomuText>
          </View>
          <Cover uri={cover} width={53} />
          <View style={{ flex: 1, gap: 3 }}>
            <YomuText variant="label" numberOfLines={2}>
              {title}
            </YomuText>
            <YomuText variant="caption" muted>
              {subtitle}
            </YomuText>
          </View>
          <Pressable onPress={() => remove(item)} hitSlop={8}>
            <Ionicons name="close-outline" size={20} color={colors.faintInk} />
          </Pressable>
          <Ionicons
            name="reorder-three-outline"
            size={22}
            color={colors.faintInk}
          />
        </Pressable>
      </ScaleDecorator>
    );
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <DraggableFlatList
        data={entries}
        keyExtractor={(entry) =>
          entry.kind === 'library'
            ? entry.item.id
            : `source-${entry.item.sourceId}`
        }
        renderItem={renderItem}
        onDragEnd={({ data }) => void saveOrder(data)}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.nav}>
              <PressableScale
                onPress={() => router.back()}
                style={[styles.round, { backgroundColor: colors.elevated }]}
              >
                <Ionicons name="arrow-back" size={21} color={colors.ink} />
              </PressableScale>
              <View style={styles.navActions}>
                <PressableScale
                  onPress={() => void shareList()}
                  style={[styles.round, { backgroundColor: colors.elevated }]}
                >
                  <Ionicons name="share-outline" size={20} color={colors.ink} />
                </PressableScale>
                <PressableScale
                  onPress={() => setEditing(true)}
                  style={[styles.round, { backgroundColor: colors.elevated }]}
                >
                  <Ionicons
                    name="create-outline"
                    size={20}
                    color={colors.ink}
                  />
                </PressableScale>
                <PressableScale
                  onPress={deleteList}
                  style={[styles.round, { backgroundColor: colors.elevated }]}
                >
                  <Ionicons
                    name="trash-outline"
                    size={19}
                    color={colors.danger}
                  />
                </PressableScale>
              </View>
            </View>
            <View style={styles.title}>
              <YomuText
                variant="caption"
                style={{ color: colors.persimmon, letterSpacing: 1.7 }}
              >
                READING LIST
              </YomuText>
              <YomuText variant="hero" style={{ fontSize: 24 }}>
                {list.name}
              </YomuText>
              {list.description ? (
                <YomuText muted>{list.description}</YomuText>
              ) : null}
              <YomuText variant="caption" muted>
                {entries.length} {entries.length === 1 ? 'comic' : 'comics'} ·
                Hold and drag to reorder
              </YomuText>
            </View>
            <View style={styles.actions}>
              <InkButton
                label={
                  entries.some(
                    (entry) =>
                      entry.kind === 'library' &&
                      entry.item.status === 'reading',
                  )
                    ? 'Continue'
                    : 'Start reading'
                }
                icon="book-outline"
                onPress={continueReading}
                disabled={!entries.some((entry) => entry.kind === 'library')}
              />
              <InkButton
                label="Add comics"
                icon="add"
                kind="soft"
                onPress={() => setChoosing(true)}
              />
              <InkButton
                label="Search GetComics"
                icon="search-outline"
                kind="soft"
                onPress={() => setSearching(true)}
              />
            </View>
            <YomuText
              variant="caption"
              style={{ color: colors.persimmon, letterSpacing: 1.7 }}
            >
              READING ORDER
            </YomuText>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="list-outline" size={32} color={colors.moss} />
            <YomuText variant="title" style={{ fontSize: 20 }}>
              This list is waiting
            </YomuText>
            <YomuText muted style={{ textAlign: 'center' }}>
              Add comics from your library or search GetComics, then drag them
              into reading order.
            </YomuText>
            <InkButton
              label="Add comics"
              icon="add"
              onPress={() => setChoosing(true)}
            />
            <InkButton
              label="Search GetComics"
              icon="search-outline"
              kind="soft"
              onPress={() => setSearching(true)}
            />
          </View>
        }
        ItemSeparatorComponent={() => <View style={{ height: 9 }} />}
        ListFooterComponent={<View style={{ height: 50 }} />}
      />
      <ChooseItemsModal
        visible={choosing}
        allItems={allItems}
        selected={entries
          .filter(
            (entry): entry is Extract<ReadingListEntry, { kind: 'library' }> =>
              entry.kind === 'library',
          )
          .map((entry) => entry.item)}
        onClose={() => setChoosing(false)}
        onSave={(next) => {
          setChoosing(false);
          const selectedIds = new Set(next.map((item) => item.id));
          const retained = entries.filter(
            (entry) =>
              entry.kind === 'source' || selectedIds.has(entry.item.id),
          );
          const existingIds = new Set(
            retained
              .filter(
                (
                  entry,
                ): entry is Extract<ReadingListEntry, { kind: 'library' }> =>
                  entry.kind === 'library',
              )
              .map((entry) => entry.item.id),
          );
          const additions = next
            .filter((item) => !existingIds.has(item.id))
            .map((item) => ({ kind: 'library' as const, item, position: 0 }));
          void saveOrder([...retained, ...additions]);
        }}
      />
      <SearchListItemsModal
        visible={searching}
        onClose={() => setSearching(false)}
        onAdd={(comic) => void addSearchComic(comic)}
      />
      <EditListModal
        visible={editing}
        list={list}
        onClose={() => setEditing(false)}
        onDone={() => {
          setEditing(false);
          refreshLibrary();
          void load();
        }}
      />
    </View>
  );
}

function SearchListItemsModal({
  visible,
  onClose,
  onAdd,
}: {
  visible: boolean;
  onClose: () => void;
  onAdd: (comic: ComicSummary) => void;
}) {
  const { colors } = useYomuTheme();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ComicSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const search = async () => {
    const value = query.trim();
    if (!value || loading) return;
    setLoading(true);
    setError(undefined);
    try {
      const result = await getComicsSource.search(value, 1);
      setResults(result.items);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'GetComics could not be reached.',
      );
    } finally {
      setLoading(false);
    }
  };
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.modalPage, { backgroundColor: colors.background }]}>
        <View style={styles.modalNav}>
          <Pressable onPress={onClose}>
            <YomuText variant="label" muted>
              Done
            </YomuText>
          </Pressable>
          <YomuText variant="title" style={{ fontSize: 20 }}>
            Search GetComics
          </YomuText>
          <View style={{ width: 42 }} />
        </View>
        <View
          style={[
            styles.searchRow,
            { backgroundColor: colors.elevated, borderColor: colors.line },
          ]}
        >
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => void search()}
            returnKeyType="search"
            placeholder="Search comics"
            placeholderTextColor={colors.faintInk}
            style={[styles.searchInput, { color: colors.ink }]}
          />
          <Pressable onPress={() => void search()} hitSlop={8}>
            <Ionicons name="search-outline" size={21} color={colors.moss} />
          </Pressable>
        </View>
        {loading ? (
          <View style={styles.searchCenter}>
            <ActivityIndicator color={colors.moss} />
            <YomuText muted>Searching GetComics…</YomuText>
          </View>
        ) : error ? (
          <View style={styles.searchCenter}>
            <YomuText muted>{error}</YomuText>
          </View>
        ) : (
          <FlatList
            data={results}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ gap: 9, paddingBottom: 30 }}
            ListEmptyComponent={
              <View style={styles.searchCenter}>
                <YomuText muted>
                  Search for a comic to add it to this list.
                </YomuText>
              </View>
            }
            renderItem={({ item }) => (
              <View
                style={[
                  styles.searchResult,
                  {
                    backgroundColor: colors.elevated,
                    borderColor: colors.line,
                  },
                ]}
              >
                <Cover uri={item.coverUrl} width={52} />
                <View style={{ flex: 1, gap: 3 }}>
                  <YomuText variant="label" numberOfLines={2}>
                    {item.title}
                  </YomuText>
                  <YomuText variant="caption" muted>
                    {item.publisher}
                    {item.year ? ` · ${item.year}` : ''}
                  </YomuText>
                </View>
                <PressableScale
                  accessibilityLabel={`Add ${item.title} to this list`}
                  onPress={() => onAdd(item)}
                  style={[
                    styles.addSearch,
                    { backgroundColor: colors.mossSoft },
                  ]}
                >
                  <Ionicons name="add" size={21} color={colors.moss} />
                </PressableScale>
              </View>
            )}
          />
        )}
      </View>
    </Modal>
  );
}

function ChooseItemsModal({
  visible,
  allItems,
  selected,
  onClose,
  onSave,
}: {
  visible: boolean;
  allItems: LibraryItem[];
  selected: LibraryItem[];
  onClose: () => void;
  onSave: (items: LibraryItem[]) => void;
}) {
  const { colors } = useYomuTheme();
  const [ids, setIds] = useState<string[]>(selected.map((item) => item.id));
  const toggle = (id: string) =>
    setIds((current) =>
      current.includes(id)
        ? current.filter((entry) => entry !== id)
        : [...current, id],
    );
  const save = () => {
    const existing = selected.filter((item) => ids.includes(item.id));
    const additions = allItems.filter(
      (item) =>
        ids.includes(item.id) && !existing.some((old) => old.id === item.id),
    );
    onSave([...existing, ...additions]);
  };
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.modalPage, { backgroundColor: colors.background }]}>
        <View style={styles.modalNav}>
          <Pressable onPress={onClose}>
            <YomuText variant="label" muted>
              Cancel
            </YomuText>
          </Pressable>
          <YomuText variant="title" style={{ fontSize: 20 }}>
            Add comics
          </YomuText>
          <Pressable onPress={save}>
            <YomuText variant="label" style={{ color: colors.moss }}>
              Done
            </YomuText>
          </Pressable>
        </View>
        <DraggableFlatList
          data={allItems}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => toggle(item.id)}
              style={[styles.pickRow, { borderColor: colors.line }]}
            >
              <Cover uri={libraryCoverUri(item)} width={43} />
              <YomuText variant="label" numberOfLines={2} style={{ flex: 1 }}>
                {item.displayTitle}
              </YomuText>
              <Ionicons
                name={
                  ids.includes(item.id) ? 'checkmark-circle' : 'ellipse-outline'
                }
                size={23}
                color={ids.includes(item.id) ? colors.moss : colors.faintInk}
              />
            </Pressable>
          )}
          ItemSeparatorComponent={() => <View style={{ height: 7 }} />}
        />
      </View>
    </Modal>
  );
}

function EditListModal({
  visible,
  list,
  onClose,
  onDone,
}: {
  visible: boolean;
  list: ReadingList;
  onClose: () => void;
  onDone: () => void;
}) {
  const { colors } = useYomuTheme();
  const [name, setName] = useState(list.name);
  const [description, setDescription] = useState(list.description ?? '');
  const save = async () => {
    if (!name.trim()) return;
    await libraryRepository.updateReadingList(
      list.id,
      name.trim(),
      description.trim() || undefined,
    );
    onDone();
  };
  return (
    <Modal visible={visible} transparent animationType="slide">
      <Pressable style={styles.scrim} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.elevated }]}>
        <YomuText variant="title">Edit reading list</YomuText>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Name"
          placeholderTextColor={colors.faintInk}
          style={[
            styles.input,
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
          placeholder="Description"
          placeholderTextColor={colors.faintInk}
          style={[
            styles.input,
            {
              height: 82,
              color: colors.ink,
              borderColor: colors.line,
              fontFamily: fonts.regular,
              textAlignVertical: 'top',
              paddingTop: 12,
            },
          ]}
        />
        <InkButton label="Save changes" onPress={() => void save()} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 14 },
  header: { gap: 22, paddingBottom: 20 },
  nav: { flexDirection: 'row', justifyContent: 'space-between' },
  navActions: { flexDirection: 'row', gap: 9 },
  round: {
    width: 43,
    height: 43,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { gap: 7 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  issue: {
    minHeight: 88,
    borderRadius: 5,
    borderWidth: 1,
    padding: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  order: {
    width: 27,
    height: 27,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { padding: 42, alignItems: 'center', gap: 12 },
  modalPage: { flex: 1, padding: 20, paddingTop: 58 },
  modalNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 22,
  },
  searchRow: {
    minHeight: 50,
    borderRadius: 5,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  searchInput: { flex: 1, minHeight: 48, fontSize: 15 },
  searchCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 11,
    padding: 28,
  },
  searchResult: {
    minHeight: 78,
    borderRadius: 5,
    borderWidth: 1,
    padding: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  addSearch: {
    width: 36,
    height: 36,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickRow: {
    minHeight: 66,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  scrim: {
    position: 'absolute',
    inset: 0,
    backgroundColor: 'rgba(8,10,8,.48)',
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
    gap: 14,
  },
  input: {
    minHeight: 49,
    borderRadius: 5,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
});
