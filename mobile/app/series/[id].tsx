import { useCallback, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { EditionType, LibraryItem, Series } from '@/domain/models';
import { libraryCoverUri, nextInReadingOrder } from '@/domain/libraryView';
import { libraryRepository } from '@/data/SQLiteLibraryRepository';
import { deleteLibraryItem } from '@/services/library/storage';
import { useAppStore } from '@/state/appStore';
import { fonts, useYomuTheme } from '@/theme/theme';
import { YomuText } from '@/components/YomuText';
import { comicGrid } from '@/theme/layout';
import { Cover } from '@/components/Cover';
import { InkButton } from '@/components/InkButton';

const SECTIONS: { type: EditionType; label: string }[] = [
  { type: 'issue', label: 'ISSUES' },
  { type: 'annual', label: 'ANNUALS' },
  { type: 'special', label: 'SPECIALS' },
  { type: 'collection', label: 'COLLECTED EDITIONS' },
];

export default function SeriesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useYomuTheme();
  const { width, fontScale } = useWindowDimensions();
  const { cardWidth } = comicGrid(width, fontScale);
  const refreshLibrary = useAppStore((state) => state.refreshLibrary);
  const [series, setSeries] = useState<Series>();
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [editing, setEditing] = useState(false);
  const [coverMode, setCoverMode] = useState(false);
  const [reorderMode, setReorderMode] = useState(false);

  const load = useCallback(async () => {
    const result = await libraryRepository.getSeries(id);
    if (result) {
      setSeries(result.series);
      setItems(result.items);
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  if (!series)
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <YomuText muted>Opening series…</YomuText>
      </View>
    );
  const coverItem =
    items.find((item) => item.id === series.coverItemId) ?? items[0];
  const completed = items.filter((item) => item.status === 'completed').length;
  const progress = items.length ? completed / items.length : 0;
  const continueReading = () => {
    const target = nextInReadingOrder(items);
    if (target)
      router.push({ pathname: '/reader/[id]', params: { id: target.id } });
  };
  const removeItem = (item: LibraryItem) =>
    Alert.alert(item.displayTitle, 'Choose what to do with this comic.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Move to Ungrouped',
        onPress: async () => {
          await libraryRepository.assignSeries([item.id], null);
          refreshLibrary();
          void load();
        },
      },
      {
        text: 'Delete comic',
        style: 'destructive',
        onPress: async () => {
          await deleteLibraryItem(item);
          refreshLibrary();
          void load();
        },
      },
    ]);
  const deleteSeries = () =>
    Alert.alert(
      'Delete series?',
      'All comics will return to Ungrouped. No files or reading progress will be deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete series',
          style: 'destructive',
          onPress: async () => {
            await libraryRepository.deleteSeries(series.id);
            refreshLibrary();
            router.back();
          },
        },
      ],
    );
  const chooseCover = async (item: LibraryItem) => {
    await libraryRepository.updateSeries(series.id, { coverItemId: item.id });
    setCoverMode(false);
    void load();
  };
  const moveItem = async (
    sectionItems: LibraryItem[],
    index: number,
    offset: number,
  ) => {
    const nextIndex = index + offset;
    if (nextIndex < 0 || nextIndex >= sectionItems.length) return;
    const next = [...sectionItems];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    await libraryRepository.setSeriesItemOrder(
      series.id,
      next.map((item) => item.id),
    );
    await load();
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.nav}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.round, { backgroundColor: colors.elevated }]}
        >
          <Ionicons name="arrow-back" size={21} color={colors.ink} />
        </Pressable>
        <View style={styles.navActions}>
          <Pressable
            onPress={() => setReorderMode((value) => !value)}
            style={[
              styles.round,
              {
                backgroundColor: reorderMode
                  ? colors.mossSoft
                  : colors.elevated,
              },
            ]}
          >
            <Ionicons
              name={reorderMode ? 'checkmark' : 'swap-vertical-outline'}
              size={20}
              color={reorderMode ? colors.moss : colors.ink}
            />
          </Pressable>
          <Pressable
            onPress={() => setEditing(true)}
            style={[styles.round, { backgroundColor: colors.elevated }]}
          >
            <Ionicons name="create-outline" size={20} color={colors.ink} />
          </Pressable>
          <Pressable
            onPress={deleteSeries}
            style={[styles.round, { backgroundColor: colors.elevated }]}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.ink} />
          </Pressable>
        </View>
      </View>
      <View style={styles.hero}>
        <View style={[styles.heroCover, { shadowColor: colors.shadow }]}>
          <Cover
            uri={coverItem ? libraryCoverUri(coverItem) : undefined}
            width={160}
            radius={6}
          />
        </View>
        <View style={styles.heroCopy}>
          <YomuText
            variant="caption"
            style={{ color: colors.persimmon, letterSpacing: 1.6 }}
          >
            SERIES
          </YomuText>
          <YomuText variant="title" style={{ fontSize: 24, lineHeight: 31 }}>
            {series.name}
          </YomuText>
          <YomuText muted>
            {series.volume ? `${series.volume} · ` : ''}
            {series.startYear ? `Started ${series.startYear} · ` : ''}
            {items.length} {items.length === 1 ? 'item' : 'items'}
          </YomuText>
          <InkButton
            label={
              items.some((item) => item.status === 'reading')
                ? 'Continue reading'
                : 'Start reading'
            }
            icon="book-outline"
            onPress={continueReading}
            disabled={!items.length}
          />
        </View>
      </View>
      <View style={[styles.progressCard, { backgroundColor: colors.mossSoft }]}>
        <View style={{ flex: 1, gap: 4 }}>
          <YomuText variant="label">Series progress</YomuText>
          <YomuText variant="caption" muted>
            {completed} of {items.length} finished
          </YomuText>
        </View>
        <View style={[styles.progressRing, { borderColor: colors.moss }]}>
          <YomuText variant="caption" style={{ color: colors.moss }}>
            {Math.round(progress * 100)}%
          </YomuText>
        </View>
      </View>
      {coverMode ? (
        <View style={styles.coverPicker}>
          <YomuText variant="caption" muted>
            CHOOSE A SERIES COVER
          </YomuText>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 10 }}
          >
            {items.map((item) => (
              <Pressable key={item.id} onPress={() => void chooseCover(item)}>
                <Cover uri={libraryCoverUri(item)} width={64} />
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : (
        <Pressable
          onPress={() => setCoverMode(true)}
          style={styles.changeCover}
        >
          <Ionicons name="images-outline" size={16} color={colors.moss} />
          <YomuText variant="caption" style={{ color: colors.moss }}>
            Choose series cover
          </YomuText>
        </Pressable>
      )}
      {reorderMode ? (
        <View
          style={[styles.orderNotice, { backgroundColor: colors.mossSoft }]}
        >
          <Ionicons
            name="swap-vertical-outline"
            size={18}
            color={colors.moss}
          />
          <YomuText variant="caption" style={{ color: colors.moss, flex: 1 }}>
            Use the arrows to set a manual order inside each section.
          </YomuText>
        </View>
      ) : null}
      {SECTIONS.map((section) => {
        const sectionItems = items.filter(
          (item) => item.editionType === section.type,
        );
        if (!sectionItems.length) return null;
        return (
          <View key={section.type} style={styles.section}>
            <YomuText
              variant="caption"
              style={{ color: colors.persimmon, letterSpacing: 1.7 }}
            >
              {section.label}
            </YomuText>
            <View style={styles.issues}>
              {sectionItems.map((item, index) => (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    if (!reorderMode)
                      router.push({
                        pathname: '/reader/[id]',
                        params: { id: item.id },
                      });
                  }}
                  onLongPress={() => {
                    if (!reorderMode) removeItem(item);
                  }}
                  style={[
                    styles.issue,
                    {
                      width: cardWidth,
                      backgroundColor: colors.elevated,
                      borderColor: colors.line,
                    },
                  ]}
                >
                  <Cover
                    uri={libraryCoverUri(item)}
                    width={cardWidth - 16}
                    radius={9}
                  />
                  <View style={{ flex: 1, gap: 4 }}>
                    <YomuText variant="label" numberOfLines={2}>
                      {item.displayTitle}
                    </YomuText>
                    <YomuText variant="caption" muted>
                      {item.issueLabel ?? section.label.toLowerCase()} ·{' '}
                      {item.status === 'completed'
                        ? 'Finished'
                        : item.status === 'reading'
                          ? `Page ${item.currentPage + 1} of ${item.pageCount}`
                          : 'Unread'}
                    </YomuText>
                  </View>
                  {reorderMode ? (
                    <View style={styles.orderControls}>
                      <Pressable
                        accessibilityLabel="Move earlier"
                        disabled={index === 0}
                        onPress={() => void moveItem(sectionItems, index, -1)}
                        style={{ opacity: index === 0 ? 0.25 : 1 }}
                      >
                        <Ionicons
                          name="chevron-up"
                          size={20}
                          color={colors.moss}
                        />
                      </Pressable>
                      <Pressable
                        accessibilityLabel="Move later"
                        disabled={index === sectionItems.length - 1}
                        onPress={() => void moveItem(sectionItems, index, 1)}
                        style={{
                          opacity: index === sectionItems.length - 1 ? 0.25 : 1,
                        }}
                      >
                        <Ionicons
                          name="chevron-down"
                          size={20}
                          color={colors.moss}
                        />
                      </Pressable>
                    </View>
                  ) : (
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={colors.faintInk}
                    />
                  )}
                </Pressable>
              ))}
            </View>
          </View>
        );
      })}
      <YomuText variant="caption" muted style={{ textAlign: 'center' }}>
        {reorderMode
          ? 'Manual order is saved immediately.'
          : 'Press and hold an item to remove it from this series.'}
      </YomuText>
      <EditSeriesModal
        series={series}
        visible={editing}
        onClose={() => setEditing(false)}
        onDone={() => {
          setEditing(false);
          refreshLibrary();
          void load();
        }}
      />
    </ScrollView>
  );
}

function EditSeriesModal({
  series,
  visible,
  onClose,
  onDone,
}: {
  series: Series;
  visible: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { colors } = useYomuTheme();
  const [name, setName] = useState(series.name);
  const [year, setYear] = useState(series.startYear?.toString() ?? '');
  const [volume, setVolume] = useState(series.volume ?? '');
  const save = async () => {
    if (!name.trim()) return;
    await libraryRepository.updateSeries(series.id, {
      name: name.trim(),
      startYear: year ? Number(year) : undefined,
      volume: volume.trim() || undefined,
    });
    onDone();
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
        <View style={styles.handle} />
        <YomuText variant="title">Edit series</YomuText>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Series name"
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
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TextInput
            value={year}
            onChangeText={setYear}
            keyboardType="number-pad"
            placeholder="Start year"
            placeholderTextColor={colors.faintInk}
            style={[
              styles.input,
              {
                flex: 1,
                color: colors.ink,
                borderColor: colors.line,
                fontFamily: fonts.regular,
              },
            ]}
          />
          <TextInput
            value={volume}
            onChangeText={setVolume}
            placeholder="Volume"
            placeholderTextColor={colors.faintInk}
            style={[
              styles.input,
              {
                flex: 1,
                color: colors.ink,
                borderColor: colors.line,
                fontFamily: fonts.regular,
              },
            ]}
          />
        </View>
        <InkButton label="Save changes" onPress={() => void save()} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 54, gap: 25 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  nav: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  navActions: { flexDirection: 'row', gap: 9 },
  round: {
    width: 43,
    height: 43,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: { flexDirection: 'row', alignItems: 'flex-end', gap: 22 },
  heroCover: {
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 7,
  },
  heroCopy: { flex: 1, gap: 10, paddingBottom: 4 },
  progressCard: {
    borderRadius: 5,
    padding: 15,
    flexDirection: 'row',
    alignItems: 'center',
  },
  progressRing: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeCover: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    alignSelf: 'flex-start',
  },
  coverPicker: { gap: 10 },
  orderNotice: {
    borderRadius: 5,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  section: { gap: 12 },
  issues: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  issue: {
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 8,
    alignItems: 'flex-start',
    gap: 8,
  },
  orderControls: { flexDirection: 'row', gap: 16, alignItems: 'center' },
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
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94978E',
    opacity: 0.5,
    alignSelf: 'center',
  },
  input: {
    minHeight: 49,
    borderRadius: 5,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
});
