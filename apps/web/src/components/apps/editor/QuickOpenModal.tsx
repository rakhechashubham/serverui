"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";
import { FinderIcon } from "@/src/components/apps/files/file-icons";

export type QuickOpenItem = {
  path: string;
  name: string;
  detail?: string;
};

function fuzzyScore(item: QuickOpenItem, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const name = item.name.toLowerCase();
  const path = item.path.toLowerCase();
  if (name === q) return 1000;
  if (name.startsWith(q)) return 500;
  if (name.includes(q)) return 250;
  if (path.includes(q)) return 120;

  // Subsequence fuzzy match against file path.
  let qi = 0;
  let score = 0;
  for (let i = 0; i < path.length && qi < q.length; i += 1) {
    if (path[i] === q[qi]) {
      score += i === 0 || path[i - 1] === "/" ? 12 : 4;
      qi += 1;
    }
  }
  return qi === q.length ? score : 0;
}

export function QuickOpenModal({
  open,
  items,
  onSelect,
  onClose,
}: {
  open: boolean;
  items: QuickOpenItem[];
  onSelect: (path: string, name: string) => void;
  onClose: () => void;
}) {
  if (!open) return null;
  return <QuickOpenDialog items={items} onSelect={onSelect} onClose={onClose} />;
}

function QuickOpenDialog({
  items,
  onSelect,
  onClose,
}: {
  items: QuickOpenItem[];
  onSelect: (path: string, name: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, []);

  const matches = useMemo(() => {
    const scored = items
      .map((item) => ({ item, score: fuzzyScore(item, query) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
    return scored.slice(0, 60).map((entry) => entry.item);
  }, [items, query]);

  const clampedIndex = Math.min(activeIndex, Math.max(matches.length - 1, 0));

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((idx) => (matches.length ? (idx + 1) % matches.length : 0));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((idx) => (matches.length ? (idx - 1 + matches.length) % matches.length : 0));
      return;
    }
    if (event.key === "Enter" && matches[clampedIndex]) {
      event.preventDefault();
      const target = matches[clampedIndex];
      onSelect(target.path, target.name);
      onClose();
    }
  }

  return (
    <div
      className="absolute inset-0 z-50 flex items-start justify-center bg-black/35 pt-14 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick Open"
        className="sui-menu flex w-full max-w-[520px] flex-col overflow-hidden rounded-xl border sui-hairline shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b sui-hairline px-3 py-2.5">
          <Search aria-hidden className="size-4 shrink-0 text-white/50" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            placeholder="Open file by name or path…"
            aria-label="Filter files"
            className="w-full bg-transparent text-[13px] text-white outline-none placeholder:text-white/40"
          />
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white/55">
            ESC
          </kbd>
        </div>
        <ul
          role="listbox"
          aria-label="Matching files"
          className="max-h-[300px] overflow-y-auto p-1"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-6 text-center text-[12px] text-white/45">
              No matching files found. Expand folders in the Explorer to index more files.
            </li>
          ) : (
            matches.map((item, index) => {
              const selected = index === clampedIndex;
              return (
                <li key={item.path} role="option" aria-selected={selected}>
                  <button
                    type="button"
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left outline-none ${
                      selected
                        ? "bg-[var(--finder-accent)] text-white"
                        : "text-white/85 hover:bg-white/10"
                    }`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => {
                      onSelect(item.path, item.name);
                      onClose();
                    }}
                  >
                    <FinderIcon entry={{ name: item.name, type: "file" }} size={16} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium">{item.name}</span>
                      <span
                        className={`block truncate font-mono text-[10.5px] ${
                          selected ? "text-white/80" : "text-white/45"
                        }`}
                      >
                        {item.detail || item.path}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
