import Storage from 'expo-sqlite/kv-store';
import { create } from 'zustand';

export type ThemeMode = 'system' | 'light' | 'dark';
export type ReaderMode = 'horizontal' | 'vertical' | 'panels';

type AppState = {
  hydrated: boolean;
  themeMode: ThemeMode;
  readerMode: ReaderMode;
  wifiOnly: boolean;
  libraryRevision: number;
  hydrate: () => Promise<void>;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  setReaderMode: (mode: ReaderMode) => Promise<void>;
  setWifiOnly: (value: boolean) => Promise<void>;
  refreshLibrary: () => void;
};

export const useAppStore = create<AppState>((set, get) => ({
  hydrated: false,
  themeMode: 'system',
  readerMode: 'horizontal',
  wifiOnly: false,
  libraryRevision: 0,
  hydrate: async () => {
    if (get().hydrated) return;
    const [themeMode, readerMode, wifiOnly] = await Promise.all([
      Storage.getItemAsync('themeMode'),
      Storage.getItemAsync('readerMode'),
      Storage.getItemAsync('wifiOnly'),
    ]);
    set({
      hydrated: true,
      themeMode:
        themeMode === 'light' || themeMode === 'dark' ? themeMode : 'system',
      readerMode:
        readerMode === 'vertical' || readerMode === 'panels'
          ? readerMode
          : 'horizontal',
      wifiOnly: wifiOnly === 'true',
    });
  },
  setThemeMode: async (themeMode) => {
    set({ themeMode });
    await Storage.setItemAsync('themeMode', themeMode);
  },
  setReaderMode: async (readerMode) => {
    set({ readerMode });
    await Storage.setItemAsync('readerMode', readerMode);
  },
  setWifiOnly: async (wifiOnly) => {
    set({ wifiOnly });
    await Storage.setItemAsync('wifiOnly', String(wifiOnly));
  },
  refreshLibrary: () => set({ libraryRevision: get().libraryRevision + 1 }),
}));
