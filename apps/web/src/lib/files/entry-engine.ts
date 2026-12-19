import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "@/src/lib/api/files";
import { kindLabel } from "@/src/components/apps/files/file-icons";
import { isDesktopRuntime } from "@/src/lib/runtime";

export type SortField = "name" | "modified" | "size" | "kind";
export type SortDirection = "asc" | "desc";

export type ProcessEntriesOptions = {
  query: string;
  sortBy: SortField;
  sortDir: SortDirection;
};

type RustExplorerEntry = FileEntry & { kindLabel?: string };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const RUST_IPC_THRESHOLD = 200;

/** Pure TypeScript filter + folder-first sort (used on web, tests, and small folders). */
export function processFileEntriesSync(
  entries: readonly FileEntry[],
  { query, sortBy, sortDir }: ProcessEntriesOptions,
): FileEntry[] {
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? entries.filter((entry) => entry.name.toLowerCase().includes(needle))
    : [...entries];

  const dir = sortDir === "desc" ? -1 : 1;
  filtered.sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    let cmp = 0;
    switch (sortBy) {
      case "modified":
        cmp = a.modified.localeCompare(b.modified);
        break;
      case "size":
        cmp = a.size - b.size;
        break;
      case "kind":
        cmp = collator.compare(kindLabel(a), kindLabel(b));
        break;
      case "name":
      default:
        cmp = collator.compare(a.name, b.name);
        break;
    }
    if (cmp !== 0) return cmp * dir;
    return collator.compare(a.name, b.name);
  });

  return filtered;
}

/**
 * Filters and sorts file entries. On Tauri desktop with large folders (>= 200 items),
 * offloads work to the pure in-memory Rust IPC command `sort_filter_entries`, with
 * automatic fallback to TypeScript if IPC is unavailable.
 */
export async function processFileEntries(
  entries: readonly FileEntry[],
  options: ProcessEntriesOptions,
): Promise<FileEntry[]> {
  if (!isDesktopRuntime() || entries.length < RUST_IPC_THRESHOLD) {
    return processFileEntriesSync(entries, options);
  }
  try {
    const payload: RustExplorerEntry[] =
      options.sortBy === "kind"
        ? entries.map((entry) => ({ ...entry, kindLabel: kindLabel(entry) }))
        : [...entries];

    const result = await invoke<RustExplorerEntry[]>("sort_filter_entries", {
      entries: payload,
      query: options.query,
      sortBy: options.sortBy,
      sortDir: options.sortDir,
    });
    if (options.sortBy !== "kind") return result;
    // Strip transient kindLabel so returned objects stay pure FileEntry shapes.
    return result.map(({ kindLabel: _ignored, ...rest }) => {
      void _ignored;
      return rest;
    });
  } catch {
    return processFileEntriesSync(entries, options);
  }
}
