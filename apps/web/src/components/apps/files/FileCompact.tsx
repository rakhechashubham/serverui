"use client";

import { memo, useRef, type MouseEvent } from "react";
import type { FileEntry } from "@/src/lib/api/files";
import { formatSize } from "@/src/lib/files/format";
import { FinderIcon } from "@/src/components/apps/files/file-icons";
import { FILE_DROP_ATTR, useFileMoveDrag } from "@/src/components/apps/files/use-file-move-drag";
import { useMarqueeSelection } from "@/src/components/apps/files/use-marquee-selection";
import { FileViewOverlays } from "@/src/components/apps/files/FileList";

/** Dense multi-column compact view for quickly scanning large directories. */
export function FileCompact({
  path,
  entries,
  selectedPaths,
  onSelect,
  onToggleSelect,
  onSelectRange,
  onSelectionChange,
  onClearSelection,
  onOpen,
  onContextMenu,
  onMove,
}: {
  path: string;
  entries: FileEntry[];
  selectedPaths: Set<string>;
  onSelect: (path: string, event?: MouseEvent) => void;
  onToggleSelect?: (path: string) => void;
  onSelectRange?: (path: string) => void;
  onSelectionChange?: (paths: Set<string>) => void;
  onClearSelection?: () => void;
  onOpen: (entry: FileEntry) => void;
  onContextMenu: (event: MouseEvent, entry: FileEntry | null) => void;
  onMove?: (sourcePath: string, destDir: string, sourceType: "file" | "dir") => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { ghost, startPress, consumeClick } = useFileMoveDrag(onMove ?? (() => {}), path);
  const { marquee, handleMouseDown } = useMarqueeSelection({
    containerRef,
    itemSelector: "[data-path]",
    selectedPaths,
    onSelect,
    onToggleSelect,
    onSelectRange,
    onSelectionChange,
    onClearSelection,
  });

  return (
    <div
      ref={containerRef}
      className="relative flex min-h-0 flex-1 flex-col select-none"
      onMouseDown={handleMouseDown}
      onContextMenu={(event) => onContextMenu(event, null)}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ul
          role="listbox"
          aria-label="Files"
          aria-multiselectable="true"
          className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] content-start gap-1 px-3 py-2 pb-24"
        >
          {entries.map((entry) => (
            <CompactItem
              key={entry.path}
              entry={entry}
              selected={selectedPaths.has(entry.path)}
              dropActive={ghost?.dest === entry.path}
              onOpen={() => {
                if (consumeClick()) return;
                onOpen(entry);
              }}
              onPointerDown={(event) => {
                if (event.ctrlKey || event.metaKey || event.shiftKey) return;
                startPress(event, entry.path, entry.name, entry.type);
              }}
              onContextMenu={(event) => onContextMenu(event, entry)}
            />
          ))}
        </ul>
      </div>
      <FileViewOverlays marquee={marquee} ghost={ghost} />
    </div>
  );
}

const CompactItem = memo(function CompactItem({
  entry,
  selected,
  dropActive,
  onOpen,
  onPointerDown,
  onContextMenu,
}: {
  entry: FileEntry;
  selected: boolean;
  dropActive: boolean;
  onOpen: () => void;
  onPointerDown: (event: React.PointerEvent) => void;
  onContextMenu: (event: MouseEvent) => void;
}) {
  return (
    <li
      role="option"
      aria-selected={selected}
      data-path={entry.path}
      data-entry-name={entry.name}
      data-drop={dropActive}
      {...(entry.type === "dir" ? { [FILE_DROP_ATTR]: entry.path } : {})}
      className={`flex cursor-default items-center gap-1.5 rounded-[5px] px-2 py-[3px] text-[12px] [content-visibility:auto] [contain-intrinsic-size:auto_24px] ${
        selected
          ? "bg-[var(--finder-accent)] text-white"
          : dropActive
            ? "bg-[var(--finder-tile-selected)]"
            : "hover:bg-[var(--finder-nav-hover)]"
      }`}
      onPointerDown={onPointerDown}
      onDragStart={(event) => event.preventDefault()}
      onDoubleClick={onOpen}
      onContextMenu={onContextMenu}
    >
      <FinderIcon entry={entry} size={16} />
      <span className="min-w-0 flex-1 truncate" title={entry.name}>
        {entry.name}
      </span>
      {entry.type === "file" ? (
        <span
          className={`shrink-0 text-[10.5px] ${selected ? "text-white/80" : "sui-finder-muted"}`}
        >
          {formatSize(entry.size)}
        </span>
      ) : null}
    </li>
  );
});
