import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export const isNative = Capacitor.isNativePlatform();
export const Device = registerPlugin<{
  reading(options: { active: boolean }): Promise<void>;
  storage(): Promise<{ available: number }>;
}>('WeenDevice');
const KEYS = ['ween.library.v1', 'ween.preferences', 'ween.route'];
const pending = new Map<string, Promise<void>>();
export function saveSetting(key: string, value: string) {
  localStorage.setItem(key, value);
  if (!isNative) return;
  const work = (pending.get(key) || Promise.resolve()).catch(() => {}).then(async () => {
    await Preferences.set({ key, value });
  });
  pending.set(key, work);
  void work.catch(() => window.dispatchEvent(new Event('ween:storage-error')));
}
export async function flushSettings() { await Promise.all([...pending.values()]); }

export async function initializeNative() {
  if (!isNative) return;
  document.documentElement.classList.add('native-app');
  // Hydrate durable native preferences before React reads the library or reader position.
  for (const key of KEYS) {
    const { value } = await Preferences.get({ key });
    if (value !== null) localStorage.setItem(key, value);
  }
  if (!location.hash) {
    const route = localStorage.getItem('ween.route') || 'library';
    location.hash = /^(discover|library|lists|settings|(?:comic|read)\/\d{1,10})$/.test(route) ? route : 'library';
  }
  addEventListener('hashchange', () => saveSetting('ween.route', location.hash.slice(1)));
  await App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) {
      window.dispatchEvent(new Event('ween:background'));
      void flushSettings().catch(() => window.dispatchEvent(new Event('ween:storage-error')));
    }
  });
  // Source pages stay in Safari's isolated browser, outside the native plugin bridge.
  document.addEventListener('click', event => {
    const anchor = (event.target as Element)?.closest?.('a');
    if (!anchor) return;
    const url = new URL(anchor.href, location.href);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      event.preventDefault();
      if (url.protocol === 'https:') void Browser.open({ url: url.href });
    }
  });
}

export async function shareBackup(contents: string, filename: string) {
  const { uri } = await Filesystem.writeFile({ path: filename, data: contents,
    directory: Directory.Cache, encoding: Encoding.UTF8 });
  await Share.share({ title: 'Ween library backup', files: [uri] });
}
