// iOS may relocate the private app container when installing an update.
// Persisted Documents paths must follow the current container, never another
// app's directories or paths supplied by an external source.
export function rebaseDocumentsUri(value: string, documents: string): string {
  const match = value.match(/^file:\/\/\/[^?#]*\/Containers\/Data\/Application\/[A-Fa-f0-9-]+\/Documents\/(.*)$/);
  if (!match || !documents.startsWith('file:///')) return value;
  let suffix: string;
  try { suffix = decodeURIComponent(match[1]); } catch { return value; }
  if (suffix.split('/').some(part => part === '..' || part === '.') || suffix.includes('\\') || suffix.includes('\0')) return value;
  return documents.replace(/\/?$/, '/') + match[1];
}
