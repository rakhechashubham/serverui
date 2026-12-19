import type { EditorState } from "@codemirror/state";

/** A textarea/CodeMirror view tracks "\n"; files that used "\r\n" get it back on save. */
export function toDisk(text: string, crlf: boolean): string {
  return crlf ? text.replace(/\r?\n/g, "\r\n") : text;
}

export function fromDisk(content: string): { text: string; crlf: boolean } {
  return { text: content.replace(/\r\n/g, "\n"), crlf: content.includes("\r\n") };
}

export type CursorPosition = {
  line: number;
  col: number;
  selectionLength: number;
};

export type EditorTab = {
  path: string;
  name: string;
  serverId: string;
  savedContent: string;
  content: string;
  crlf: boolean;
  writable: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
  refused: { title: string; detail: string } | null;
  status: { ok: boolean; message: string } | null;
  cursor: CursorPosition;
  scrollToLine?: { line: number; seq: number };
};

export function editorTabKey(serverId: string, path: string): string {
  return `${serverId}:${path}`;
}

export function isTabDirty(
  tab: Pick<EditorTab, "loading" | "refused" | "error" | "content" | "savedContent">,
): boolean {
  return !tab.loading && !tab.refused && !tab.error && tab.content !== tab.savedContent;
}

export function hasDirtyTabs(tabs: readonly EditorTab[]): boolean {
  return tabs.some(isTabDirty);
}

export type CachedTabEditorState = {
  state: EditorState;
  scrollTop: number;
};

export type TabStateCache = Map<string, CachedTabEditorState>;

export function createTabStateCache(): TabStateCache {
  return new Map();
}

export function getCachedTabState(
  cache: TabStateCache,
  key: string,
): CachedTabEditorState | undefined {
  return cache.get(key);
}

export function setCachedTabState(
  cache: TabStateCache,
  key: string,
  state: EditorState,
  scrollTop: number,
): void {
  cache.set(key, { state, scrollTop });
}

export function deleteCachedTabState(cache: TabStateCache, key: string): void {
  cache.delete(key);
}

export function clearTabStateCacheForServer(cache: TabStateCache, serverId: string): void {
  const prefix = `${serverId}:`;
  for (const key of [...cache.keys()]) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

export type RecentFileItem = {
  path: string;
  name: string;
  openedAt: number;
};

const RECENT_FILES_PREFIX = "serverui-editor-recent:";
const MAX_RECENT_FILES = 15;

function recentFilesKey(serverId: string): string {
  return `${RECENT_FILES_PREFIX}${serverId}`;
}

export function getRecentFiles(serverId: string): RecentFileItem[] {
  if (!serverId) return [];
  try {
    const raw = localStorage.getItem(recentFilesKey(serverId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentFileItem =>
        Boolean(item) &&
        typeof item.path === "string" &&
        typeof item.name === "string" &&
        typeof item.openedAt === "number",
    );
  } catch {
    return [];
  }
}

export function addRecentFile(serverId: string, path: string, name?: string): RecentFileItem[] {
  if (!serverId || !path) return [];
  const fileName = name || path.split("/").pop() || path;
  const existing = getRecentFiles(serverId).filter((item) => item.path !== path);
  const next: RecentFileItem[] = [
    { path, name: fileName, openedAt: Date.now() },
    ...existing,
  ].slice(0, MAX_RECENT_FILES);
  try {
    localStorage.setItem(recentFilesKey(serverId), JSON.stringify(next));
  } catch {
    // Ignore storage quota/private-mode errors.
  }
  return next;
}

export function removeRecentFile(serverId: string, path: string): RecentFileItem[] {
  if (!serverId || !path) return [];
  const next = getRecentFiles(serverId).filter((item) => item.path !== path);
  try {
    localStorage.setItem(recentFilesKey(serverId), JSON.stringify(next));
  } catch {
    // Ignore storage errors.
  }
  return next;
}

export function clearRecentFiles(serverId: string): void {
  if (!serverId) return;
  try {
    localStorage.removeItem(recentFilesKey(serverId));
  } catch {
    // Ignore storage errors.
  }
}
