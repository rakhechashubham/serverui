"use client";

import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ChevronRight } from "lucide-react";
import { ApiError } from "@/src/lib/api/client";
import type { FileEntry } from "@/src/lib/api/files";
import { formatModified, formatSize } from "@/src/lib/files/format";
import { FinderIcon, kindLabel } from "@/src/components/apps/files/file-icons";

function ancestorPaths(currentPath: string): string[] {
  const normalized = currentPath.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
  if (normalized === "/") return ["/"];
  const parts = normalized.split("/").filter(Boolean);
  const chain: string[] = ["/"];
  let acc = "";
  for (const part of parts) {
    acc += `/${part}`;
    chain.push(acc);
  }
  return chain;
}

type ColumnData = {
  entries: FileEntry[];
  error: string | null;
  loading: boolean;
};

/** Miller columns view: ancestor path columns, active folder column, and file details preview. */
export function FileColumns({
  path,
  entries,
  selectedPaths,
  query,
  fetchColumn,
  getCachedColumn,
  onSelect,
  onOpen,
  onNavigate,
  onEdit,
  onDownload,
  onContextMenu,
}: {
  path: string;
  entries: FileEntry[];
  selectedPaths: Set<string>;
  query: string;
  fetchColumn: (dirPath: string) => Promise<FileEntry[]>;
  getCachedColumn: (dirPath: string) => FileEntry[] | undefined;
  onSelect: (entryPath: string, event?: MouseEvent) => void;
  onOpen: (entry: FileEntry) => void;
  onNavigate: (dirPath: string) => void;
  onEdit?: (entry: FileEntry) => void;
  onDownload?: (entry: FileEntry) => void;
  onContextMenu: (event: MouseEvent, entry: FileEntry | null) => void;
}) {
  const chain = useMemo(() => ancestorPaths(path), [path]);
  const [columns, setColumns] = useState<Record<string, ColumnData>>({});

  useEffect(() => {
    const ancestors = chain.slice(0, -1);
    if (ancestors.length === 0) return;

    let cancelled = false;
    for (const dir of ancestors) {
      if (getCachedColumn(dir)) continue;
      void fetchColumn(dir)
        .then((items) => {
          if (cancelled) return;
          setColumns((prev) => ({
            ...prev,
            [dir]: { entries: items, error: null, loading: false },
          }));
        })
        .catch((err) => {
          if (cancelled) return;
          setColumns((prev) => ({
            ...prev,
            [dir]: {
              entries: [],
              error: err instanceof ApiError ? err.message : "Unable to load folder",
              loading: false,
            },
          }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [chain, fetchColumn, getCachedColumn]);

  const activeSelectedEntry = useMemo(() => {
    if (selectedPaths.size !== 1) return null;
    const only = [...selectedPaths][0];
    return entries.find((item) => item.path === only) ?? null;
  }, [entries, selectedPaths]);

  function handleLeafKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (entries.length === 0) return;
    const currentIndex = activeSelectedEntry
      ? entries.findIndex((item) => item.path === activeSelectedEntry.path)
      : -1;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = entries[Math.min(entries.length - 1, currentIndex + 1)];
      if (next) onSelect(next.path);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = entries[Math.max(0, currentIndex <= 0 ? 0 : currentIndex - 1)];
      if (prev) onSelect(prev.path);
    } else if (event.key === "ArrowRight" && activeSelectedEntry?.type === "dir") {
      event.preventDefault();
      onNavigate(activeSelectedEntry.path);
    } else if (event.key === "ArrowLeft" && chain.length > 1) {
      event.preventDefault();
      onNavigate(chain[chain.length - 2]);
    } else if (event.key === "Enter" && activeSelectedEntry) {
      event.preventDefault();
      onOpen(activeSelectedEntry);
    }
  }

  return (
    <div
      className="flex min-h-0 flex-1 overflow-x-auto overflow-y-hidden select-none"
      onKeyDown={handleLeafKeyDown}
      tabIndex={0}
    >
      {chain.map((colPath, index) => {
        const isLeaf = index === chain.length - 1;
        const nextPath = !isLeaf ? chain[index + 1] : null;
        const cached = !isLeaf ? getCachedColumn(colPath) : undefined;
        const colData: ColumnData = isLeaf
          ? { entries, error: null, loading: false }
          : cached
            ? { entries: cached, error: null, loading: false }
            : (columns[colPath] ?? { entries: [], error: null, loading: true });

        return (
          <div
            key={colPath}
            role="listbox"
            aria-label={colPath}
            className="flex w-[220px] shrink-0 flex-col border-r border-[var(--finder-hairline)] overflow-y-auto overscroll-contain p-1"
            onContextMenu={isLeaf ? (event) => onContextMenu(event, null) : undefined}
          >
            {colData.loading ? (
              <p className="sui-finder-muted px-2.5 py-2 text-[12px]">Loading…</p>
            ) : colData.error ? (
              <div className="px-2.5 py-2 text-[12px] text-red-400">
                <p>{colData.error}</p>
                <button
                  type="button"
                  className="mt-1 underline hover:opacity-80"
                  onClick={() => {
                    setColumns((prev) => ({
                      ...prev,
                      [colPath]: { entries: [], error: null, loading: true },
                    }));
                    void fetchColumn(colPath)
                      .then((items) =>
                        setColumns((prev) => ({
                          ...prev,
                          [colPath]: { entries: items, error: null, loading: false },
                        })),
                      )
                      .catch((err) =>
                        setColumns((prev) => ({
                          ...prev,
                          [colPath]: {
                            entries: [],
                            error: err instanceof ApiError ? err.message : "Unable to load folder",
                            loading: false,
                          },
                        })),
                      );
                  }}
                >
                  Retry
                </button>
              </div>
            ) : colData.entries.length === 0 ? (
              <p className="sui-finder-muted px-2.5 py-2 text-[12px]">
                {isLeaf && query.trim() ? `No matches for “${query.trim()}”` : "Empty"}
              </p>
            ) : (
              colData.entries.map((entry) => {
                const selected = isLeaf ? selectedPaths.has(entry.path) : entry.path === nextPath;
                return (
                  <button
                    key={entry.path}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-path={entry.path}
                    className={`flex w-full items-center gap-2 rounded-[6px] px-2 py-[4px] text-left text-[12.5px] outline-none [content-visibility:auto] [contain-intrinsic-size:auto_26px] ${
                      selected
                        ? isLeaf
                          ? "bg-[var(--finder-accent)] text-white"
                          : "bg-[var(--finder-nav-hover)]"
                        : "hover:bg-[var(--finder-nav-hover)]"
                    }`}
                    onClick={(event) => {
                      if (!isLeaf) {
                        onNavigate(entry.type === "dir" ? entry.path : colPath);
                        return;
                      }
                      onSelect(entry.path, event);
                      if (entry.type === "dir") {
                        onNavigate(entry.path);
                      }
                    }}
                    onDoubleClick={() => onOpen(entry)}
                    onContextMenu={isLeaf ? (event) => onContextMenu(event, entry) : undefined}
                  >
                    <FinderIcon entry={entry} size={16} />
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    {entry.type === "dir" ? (
                      <ChevronRight
                        aria-hidden
                        className={`size-3.5 shrink-0 ${selected && isLeaf ? "text-white/80" : "sui-finder-muted"}`}
                      />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        );
      })}

      {/* Trailing file details / preview column */}
      {activeSelectedEntry && activeSelectedEntry.type === "file" ? (
        <div className="flex w-[260px] shrink-0 flex-col items-center gap-3 overflow-y-auto px-5 py-6 text-center">
          <FinderIcon entry={activeSelectedEntry} size={64} />
          <div className="w-full">
            <p className="break-words text-[13.5px] font-semibold">{activeSelectedEntry.name}</p>
            <p className="sui-finder-muted mt-0.5 text-[11.5px]">
              {kindLabel(activeSelectedEntry)} — {formatSize(activeSelectedEntry.size)}
            </p>
          </div>
          <dl className="w-full space-y-1.5 border-t border-[var(--finder-hairline)] pt-3 text-left text-[11.5px]">
            <div className="flex justify-between gap-2">
              <dt className="sui-finder-muted">Modified</dt>
              <dd className="truncate">{formatModified(activeSelectedEntry.modified)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="sui-finder-muted">Permissions</dt>
              <dd className="font-mono">{activeSelectedEntry.mode}</dd>
            </div>
          </dl>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              className="sui-finder-control rounded-md px-3 py-1 text-[12px]"
              onClick={() => onOpen(activeSelectedEntry)}
            >
              Open
            </button>
            {onEdit ? (
              <button
                type="button"
                className="sui-finder-control rounded-md px-3 py-1 text-[12px]"
                onClick={() => onEdit(activeSelectedEntry)}
              >
                Edit
              </button>
            ) : null}
            {onDownload ? (
              <button
                type="button"
                className="sui-finder-control rounded-md px-3 py-1 text-[12px]"
                onClick={() => onDownload(activeSelectedEntry)}
              >
                Download
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
