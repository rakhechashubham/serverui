"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  Search,
} from "lucide-react";
import { ApiError } from "@/src/lib/api/client";
import {
  createDirectory,
  createFile,
  deleteFile,
  joinPath,
  listFiles,
  parentPath,
  renameFile,
  type FileEntry,
} from "@/src/lib/api/files";
import {
  createPreviewDirectory,
  createPreviewFile,
  deletePreviewFile,
  listPreviewFiles,
  renamePreviewFile,
} from "@/src/lib/preview-files";
import { isSampleServer } from "@/src/lib/sample-servers";
import { FinderIcon } from "@/src/components/apps/files/file-icons";
import { MenuList, type MenuEntry } from "@/src/components/apps/files/FileContextMenu";
import { PageLayer } from "@/src/components/window/window-chrome";

function fetchDir(serverId: string, path: string) {
  return isSampleServer(serverId)
    ? Promise.resolve(listPreviewFiles(serverId, path))
    : listFiles(serverId, path);
}

function sortEntries(entries: FileEntry[]): FileEntry[] {
  return [...entries].sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

type InlinePrompt =
  | { kind: "new-file"; parent: string; value: string }
  | { kind: "new-dir"; parent: string; value: string }
  | { kind: "rename"; entry: FileEntry; value: string };

export function FileExplorer({
  serverId,
  rootPath,
  activeFilePath,
  onChangeRoot,
  onOpenFile,
  onOpenTerminalAt,
  onIndexFiles,
  onFileDeleted,
  onFileRenamed,
}: {
  serverId: string;
  rootPath: string;
  activeFilePath: string | null;
  onChangeRoot: (nextRoot: string) => void;
  onOpenFile: (path: string, name: string) => void;
  onOpenTerminalAt?: (dir: string) => void;
  onIndexFiles?: (files: Array<{ path: string; name: string }>) => void;
  onFileDeleted?: (path: string) => void;
  onFileRenamed?: (from: string, to: string, name: string) => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [childrenByDir, setChildrenByDir] = useState<Record<string, FileEntry[]>>({});
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [resolvedRoot, setResolvedRoot] = useState(rootPath);
  const [prompt, setPrompt] = useState<InlinePrompt | null>(null);
  const [rootDialogOpen, setRootDialogOpen] = useState(false);
  const [rootDraft, setRootDraft] = useState(rootPath);
  const [menu, setMenu] = useState<{ x: number; y: number; entry: FileEntry | null } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const indexKnownFiles = useCallback(
    (entries: FileEntry[]) => {
      if (!onIndexFiles) return;
      const files = entries
        .filter((item) => item.type === "file")
        .map((item) => ({ path: item.path, name: item.name }));
      if (files.length > 0) onIndexFiles(files);
    },
    [onIndexFiles],
  );

  const loadDirectory = useCallback(
    async (dirPath: string, isRoot = false) => {
      if (!serverId) return;
      setLoadingDirs((prev) => new Set(prev).add(dirPath));
      if (isRoot) setError(null);
      try {
        const result = await fetchDir(serverId, dirPath);
        const target = result.path || dirPath;
        const sorted = sortEntries(result.entries);
        setChildrenByDir((prev) => ({ ...prev, [target]: sorted }));
        if (isRoot) {
          setResolvedRoot(target);
          setExpanded((prev) => new Set(prev).add(target));
        }
        indexKnownFiles(sorted);
      } catch (err) {
        if (isRoot) {
          setError(err instanceof ApiError ? err.message : "Unable to load folder");
        }
      } finally {
        setLoadingDirs((prev) => {
          const next = new Set(prev);
          next.delete(dirPath);
          return next;
        });
      }
    },
    [indexKnownFiles, serverId],
  );

  // Reset and load root directory whenever server or rootPath changes.
  useEffect(() => {
    if (!serverId) return;
    let cancelled = false;
    const targetRoot = rootPath || "~";
    void fetchDir(serverId, targetRoot)
      .then((result) => {
        if (cancelled) return;
        const target = result.path || targetRoot;
        const sorted = sortEntries(result.entries);
        setChildrenByDir({ [target]: sorted });
        setExpanded(new Set([target]));
        setResolvedRoot(target);
        setPrompt(null);
        setMenu(null);
        setError(null);
        indexKnownFiles(sorted);
      })
      .catch((err) => {
        if (cancelled) return;
        setChildrenByDir({});
        setExpanded(new Set());
        setError(err instanceof ApiError ? err.message : "Unable to load folder");
      });
    return () => {
      cancelled = true;
    };
  }, [serverId, rootPath, indexKnownFiles]);

  useEffect(() => {
    if (!menu) return;
    function onDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setMenu(null);
      }
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [menu]);

  async function toggleDir(entry: FileEntry) {
    const dir = entry.path;
    const isOpen = expanded.has(dir);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (isOpen) next.delete(dir);
      else next.add(dir);
      return next;
    });
    if (!isOpen && !childrenByDir[dir]) {
      await loadDirectory(dir, false);
    }
  }

  async function submitPrompt() {
    if (!prompt || !serverId) return;
    const trimmed = prompt.value.trim();
    if (!trimmed) {
      setPrompt(null);
      return;
    }
    try {
      if (prompt.kind === "new-file") {
        const target = joinPath(prompt.parent, trimmed);
        if (isSampleServer(serverId)) createPreviewFile(serverId, target);
        else await createFile(serverId, target);
        await loadDirectory(prompt.parent, prompt.parent === resolvedRoot);
        onOpenFile(target, trimmed);
      } else if (prompt.kind === "new-dir") {
        const target = joinPath(prompt.parent, trimmed);
        if (isSampleServer(serverId)) createPreviewDirectory(serverId, target);
        else await createDirectory(serverId, target);
        await loadDirectory(prompt.parent, prompt.parent === resolvedRoot);
        setExpanded((prev) => new Set(prev).add(target));
      } else if (prompt.kind === "rename") {
        const parent = parentPath(prompt.entry.path);
        const target = joinPath(parent, trimmed);
        if (target !== prompt.entry.path) {
          if (isSampleServer(serverId)) renamePreviewFile(serverId, prompt.entry.path, target);
          else await renameFile(serverId, prompt.entry.path, target);
          await loadDirectory(parent, parent === resolvedRoot);
          onFileRenamed?.(prompt.entry.path, target, trimmed);
        }
      }
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Operation failed");
    } finally {
      setPrompt(null);
    }
  }

  async function removeEntry(entry: FileEntry) {
    if (!serverId) return;
    const ok = window.confirm(`Delete “${entry.name}”?`);
    if (!ok) return;
    try {
      if (isSampleServer(serverId)) deletePreviewFile(serverId, entry.path);
      else await deleteFile(serverId, entry.path);
      const parent = parentPath(entry.path);
      await loadDirectory(parent, parent === resolvedRoot);
      onFileDeleted?.(entry.path);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Delete failed");
    }
  }

  function openContextMenu(event: MouseEvent, entry: FileEntry | null) {
    event.preventDefault();
    event.stopPropagation();
    const x = Math.min(event.clientX, window.innerWidth - 220);
    const y = Math.min(event.clientY, window.innerHeight - 240);
    setMenu({ x: Math.max(8, x), y: Math.max(8, y), entry });
  }

  function buildMenuActions(entry: FileEntry | null): MenuEntry[] {
    if (!entry) {
      return [
        {
          label: "New File",
          run: () => setPrompt({ kind: "new-file", parent: resolvedRoot, value: "" }),
        },
        {
          label: "New Folder",
          run: () => setPrompt({ kind: "new-dir", parent: resolvedRoot, value: "" }),
        },
        {
          label: "Refresh",
          run: () => void loadDirectory(resolvedRoot, true),
        },
        ...(onOpenTerminalAt
          ? [{ label: "Open in Terminal", run: () => onOpenTerminalAt(resolvedRoot) }]
          : []),
      ];
    }
    const dir = entry.type === "dir";
    return [
      {
        label: dir ? "Open Folder as Root" : "Open",
        run: () => (dir ? onChangeRoot(entry.path) : onOpenFile(entry.path, entry.name)),
      },
      ...(dir
        ? [
            {
              label: "New File",
              run: () => {
                setExpanded((prev) => new Set(prev).add(entry.path));
                setPrompt({ kind: "new-file", parent: entry.path, value: "" });
              },
            },
            {
              label: "New Folder",
              run: () => {
                setExpanded((prev) => new Set(prev).add(entry.path));
                setPrompt({ kind: "new-dir", parent: entry.path, value: "" });
              },
            },
          ]
        : []),
      {
        label: "Copy Path",
        run: () => void navigator.clipboard?.writeText(entry.path),
      },
      ...(dir && onOpenTerminalAt
        ? [{ label: "Open in Terminal", run: () => onOpenTerminalAt(entry.path) }]
        : []),
      "separator",
      {
        label: "Rename",
        run: () => setPrompt({ kind: "rename", entry, value: entry.name }),
      },
      {
        label: "Delete",
        destructive: true,
        run: () => void removeEntry(entry),
      },
    ];
  }

  const normalizedFilter = filter.trim().toLowerCase();

  function renderEntries(dirPath: string, depth: number): React.ReactNode {
    const entries = childrenByDir[dirPath] ?? [];
    const visible = normalizedFilter
      ? entries.filter(
          (item) => item.type === "dir" || item.name.toLowerCase().includes(normalizedFilter),
        )
      : entries;

    return (
      <>
        {prompt &&
        (prompt.kind === "new-file" || prompt.kind === "new-dir") &&
        prompt.parent === dirPath ? (
          <div
            className="flex items-center gap-1.5 py-0.5 pr-2"
            style={{ paddingLeft: 10 + depth * 12 }}
          >
            <input
              autoFocus
              aria-label={prompt.kind === "new-file" ? "New file name" : "New folder name"}
              placeholder={prompt.kind === "new-file" ? "filename.ts" : "folder-name"}
              value={prompt.value}
              onChange={(event) => setPrompt({ ...prompt, value: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  setPrompt(null);
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  void submitPrompt();
                }
              }}
              onBlur={() => void submitPrompt()}
              className="w-full rounded border border-sky-400/60 bg-black/40 px-1.5 py-0.5 text-[12px] text-white outline-none"
            />
          </div>
        ) : null}
        {visible.map((entry) => {
          const isDir = entry.type === "dir";
          const isOpen = isDir && expanded.has(entry.path);
          const isActive = !isDir && entry.path === activeFilePath;
          const isRenaming = prompt?.kind === "rename" && prompt.entry.path === entry.path;

          return (
            <div key={entry.path}>
              {isRenaming ? (
                <div
                  className="flex items-center gap-1.5 py-0.5 pr-2"
                  style={{ paddingLeft: 10 + depth * 12 }}
                >
                  <input
                    autoFocus
                    aria-label="Rename item"
                    value={prompt.value}
                    onChange={(event) => setPrompt({ ...prompt, value: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        setPrompt(null);
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        void submitPrompt();
                      }
                    }}
                    onBlur={() => void submitPrompt()}
                    className="w-full rounded border border-sky-400/60 bg-black/40 px-1.5 py-0.5 text-[12px] text-white outline-none"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  title={entry.path}
                  aria-current={isActive ? "page" : undefined}
                  aria-expanded={isDir ? isOpen : undefined}
                  className={`flex w-full items-center gap-1.5 rounded-[5px] py-[3px] pr-2 text-left text-[12.5px] outline-none focus-visible:ring-1 focus-visible:ring-sky-400 ${
                    isActive
                      ? "bg-[var(--finder-accent)] text-white"
                      : "text-white/80 hover:bg-white/8 hover:text-white"
                  }`}
                  style={{ paddingLeft: 6 + depth * 12 }}
                  onClick={() =>
                    isDir ? void toggleDir(entry) : onOpenFile(entry.path, entry.name)
                  }
                  onContextMenu={(event) => openContextMenu(event, entry)}
                >
                  {isDir ? (
                    isOpen ? (
                      <ChevronDown aria-hidden className="size-3.5 shrink-0 text-white/50" />
                    ) : (
                      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-white/50" />
                    )
                  ) : (
                    <span className="size-3.5 shrink-0" />
                  )}
                  <FinderIcon entry={entry} size={15} />
                  <span className="truncate">{entry.name}</span>
                </button>
              )}
              {isDir && isOpen ? renderEntries(entry.path, depth + 1) : null}
            </div>
          );
        })}
        {loadingDirs.has(dirPath) ? (
          <p className="py-1 text-[11px] text-white/40" style={{ paddingLeft: 24 + depth * 12 }}>
            Loading…
          </p>
        ) : null}
      </>
    );
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col select-none"
      onContextMenu={(event) => openContextMenu(event, null)}
    >
      <div className="flex items-center justify-between gap-1 border-b sui-hairline px-2 py-1.5">
        <button
          type="button"
          title={resolvedRoot}
          className="flex min-w-0 flex-1 items-center gap-1 truncate rounded px-1 py-0.5 text-left font-mono text-[11px] text-white/70 hover:bg-white/10 hover:text-white"
          onClick={() => {
            setRootDraft(resolvedRoot);
            setRootDialogOpen((prev) => !prev);
          }}
        >
          <FolderOpen aria-hidden className="size-3.5 shrink-0 text-sky-400" />
          <span className="truncate">{resolvedRoot}</span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            aria-label="New file"
            title="New file"
            className="flex size-5 items-center justify-center rounded text-white/60 hover:bg-white/10 hover:text-white"
            onClick={() => setPrompt({ kind: "new-file", parent: resolvedRoot, value: "" })}
          >
            <FilePlus2 aria-hidden className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="New folder"
            title="New folder"
            className="flex size-5 items-center justify-center rounded text-white/60 hover:bg-white/10 hover:text-white"
            onClick={() => setPrompt({ kind: "new-dir", parent: resolvedRoot, value: "" })}
          >
            <FolderPlus aria-hidden className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Refresh explorer"
            title="Refresh explorer"
            className="flex size-5 items-center justify-center rounded text-white/60 hover:bg-white/10 hover:text-white"
            onClick={() => void loadDirectory(resolvedRoot, true)}
          >
            <RefreshCw aria-hidden className="size-3" />
          </button>
        </div>
      </div>

      {rootDialogOpen ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const target = rootDraft.trim();
            if (target) onChangeRoot(target);
            setRootDialogOpen(false);
          }}
          className="flex items-center gap-1 border-b sui-hairline bg-black/20 px-2 py-1.5"
        >
          <input
            autoFocus
            aria-label="Folder path"
            value={rootDraft}
            onChange={(event) => setRootDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setRootDialogOpen(false);
              }
            }}
            placeholder="/path/to/project"
            className="min-w-0 flex-1 rounded border sui-hairline bg-white/8 px-1.5 py-0.5 font-mono text-[11px] text-white outline-none"
          />
          <button
            type="submit"
            className="rounded bg-white/15 px-2 py-0.5 text-[11px] text-white hover:bg-white/25"
          >
            Open
          </button>
        </form>
      ) : null}

      <div className="border-b sui-hairline px-2 py-1">
        <label className="flex items-center gap-1.5 rounded bg-white/6 px-2 py-0.5">
          <Search aria-hidden className="size-3 shrink-0 text-white/40" />
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && filter) {
                event.preventDefault();
                event.stopPropagation();
                setFilter("");
              }
            }}
            placeholder="Filter files…"
            aria-label="Filter explorer files"
            className="min-w-0 flex-1 bg-transparent text-[11.5px] text-white outline-none placeholder:text-white/35"
          />
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1">
        {error ? (
          <div className="rounded bg-red-500/15 px-2 py-1.5 text-[11.5px] text-red-200">
            {error}
          </div>
        ) : (
          renderEntries(resolvedRoot, 0)
        )}
      </div>

      {menu ? (
        <PageLayer>
          <div ref={menuRef} className="fixed z-[85]" style={{ left: menu.x, top: menu.y }}>
            <MenuList
              label="Explorer actions"
              actions={buildMenuActions(menu.entry)}
              onClose={() => setMenu(null)}
            />
          </div>
        </PageLayer>
      ) : null}
    </div>
  );
}
