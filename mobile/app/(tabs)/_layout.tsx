import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ComponentProps } from 'react';
type BottomTabBarProps = Parameters<
  NonNullable<ComponentProps<typeof Tabs>['tabBar']>
>[0];
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useYomuTheme } from '@/theme/theme';
import { AppHeader } from '@/components/AppHeader';
import { YomuText } from '@/components/YomuText';

const icons = {
  index: 'library-outline',
  search: 'search-outline',
  downloads: 'download-outline',
} as const;

function ArchiveTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors } = useYomuTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          paddingBottom: Math.max(8, insets.bottom),
        },
      ]}
    >
      {state.routes.map((route, index) => {
        const active = state.index === index;
        const label = descriptors[route.key].options.title ?? route.name;
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: active }}
            onPress={() => {
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!active && !event.defaultPrevented)
                navigation.navigate(route.name, route.params);
            }}
            onLongPress={() =>
              navigation.emit({ type: 'tabLongPress', target: route.key })
            }
            style={styles.tab}
          >
            {active ? (
              <View
                style={[
                  styles.indicator,
                  { backgroundColor: colors.persimmon },
                ]}
              />
            ) : null}
            <Ionicons
              name={icons[route.name as keyof typeof icons] ?? 'book-outline'}
              size={17}
              color={active ? colors.persimmon : colors.secondaryInk}
            />
            <YomuText
              variant="caption"
              style={{
                fontSize: 10,
                color: active ? colors.persimmon : colors.secondaryInk,
              }}
            >
              {label}
            </YomuText>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabLayout() {
  return (
    <Tabs
      initialRouteName="index"
      tabBar={(props) => <ArchiveTabBar {...props} />}
      screenOptions={{ header: () => <AppHeader /> }}
    >
      <Tabs.Screen name="index" options={{ title: 'Library' }} />
      <Tabs.Screen name="search" options={{ title: 'Search' }} />
      <Tabs.Screen name="downloads" options={{ title: 'Downloads' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingTop: 4,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    flexWrap: 'wrap',
    paddingVertical: 8,
  },
  indicator: {
    position: 'absolute',
    top: -5,
    width: 32,
    height: 2,
    alignSelf: 'center',
  },
});
