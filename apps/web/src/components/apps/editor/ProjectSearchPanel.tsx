"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CaseSensitive, Loader2, Search, X } from "lucide-react";
import { ApiError } from "@/src/lib/api/client";
import { baseName, searchFiles, type SearchMatch } from "@/src/lib/api/files";
import { searchPreviewFiles } from "@/src/lib/preview-files";
import { isSampleServer } from "@/src/lib/sample-servers";
import { FinderIcon } from "@/src/components/apps/files/file-icons";

export function ProjectSearchPanel({
  serverId,
  rootPath,
  onOpenMatch,
}: {
  serverId: string;
  rootPath: string;
  onOpenMatch: (path: string, name: string, line: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedQuery, setSearchedQuery] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  async function runSearch(event?: FormEvent) {
    event?.preventDefault();
    const q = query.trim();
    if (!serverId || !q) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setSearchedQuery(q);
    try {
      const result = isSampleServer(serverId)
        ? searchPreviewFiles(serverId, rootPath || "/", q, 100)
        : await searchFiles(serverId, rootPath || "/", q, {
            limit: 100,
            caseSensitive,
            signal: controller.signal,
          });
      if (controller.signal.aborted) return;
      setMatches(result.matches || []);
      setTruncated(Boolean(result.truncated));
    } catch (err) {
      if (controller.signal.aborted) return;
      setMatches([]);
      setTruncated(false);
      setError(err instanceof ApiError ? err.message : "Search failed");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }

  const grouped = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const match of matches) {
      const list = map.get(match.path);
      if (list) list.push(match);
      else map.set(match.path, [match]);
    }
    return [...map.entries()];
  }, [matches]);

  return (
    <div className="flex min-h-0 flex-1 flex-col text-[12px]">
      <form onSubmit={(event) => void runSearch(event)} className="border-b sui-hairline p-2">
        <div className="flex items-center gap-1 rounded-md border sui-hairline bg-white/6 px-2 py-1">
          <Search aria-hidden className="size-3.5 shrink-0 text-white/45" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault();
                event.stopPropagation();
                setQuery("");
              }
            }}
            placeholder="Search in project…"
            aria-label="Search in project"
            className="min-w-0 flex-1 bg-transparent text-[12px] text-white outline-none placeholder:text-white/40"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              className="text-white/45 hover:text-white"
              onClick={() => {
                setQuery("");
                setMatches([]);
                setSearchedQuery("");
                setError(null);
              }}
            >
              <X aria-hidden className="size-3" />
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Match case"
            aria-pressed={caseSensitive}
            title="Match case"
            className={`rounded p-0.5 outline-none focus-visible:ring-1 focus-visible:ring-sky-400 ${
              caseSensitive ? "bg-sky-500/30 text-sky-200" : "text-white/45 hover:text-white"
            }`}
            onClick={() => setCaseSensitive((prev) => !prev)}
          >
            <CaseSensitive aria-hidden className="size-3.5" />
          </button>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10.5px] text-white/45">
          <span className="truncate font-mono" title={rootPath}>
            in {rootPath || "/"}
          </span>
          <button
            type="submit"
            disabled={!serverId || !query.trim() || loading}
            className="shrink-0 rounded bg-white/10 px-2 py-0.5 text-white/85 hover:bg-white/15 disabled:opacity-40"
          >
            {loading ? "Searching…" : "Search"}
          </button>
        </div>
      </form>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-white/50">
            <Loader2 aria-hidden className="size-3.5 animate-spin" />
            Searching…
          </div>
        ) : error ? (
          <div role="alert" className="rounded-md bg-red-500/15 px-2.5 py-2 text-red-200">
            {error}
          </div>
        ) : searchedQuery && matches.length === 0 ? (
          <p className="px-2 py-6 text-center text-white/45">No results for “{searchedQuery}”.</p>
        ) : matches.length === 0 ? (
          <p className="px-2 py-6 text-center text-white/40">Type a search term and press Enter.</p>
        ) : (
          <div className="space-y-2">
            <p className="px-1.5 text-[10.5px] text-white/45">
              {matches.length} result{matches.length === 1 ? "" : "s"} in {grouped.length} file
              {grouped.length === 1 ? "" : "s"}
              {truncated ? " (truncated)" : ""}
            </p>
            {grouped.map(([filePath, items]) => {
              const name = baseName(filePath);
              const relative = filePath.startsWith(rootPath + "/")
                ? filePath.slice(rootPath.length + 1)
                : filePath;
              return (
                <div key={filePath} className="space-y-0.5">
                  <div
                    className="flex items-center gap-1.5 px-1.5 py-0.5 font-medium text-white/80"
                    title={filePath}
                  >
                    <FinderIcon entry={{ name, type: "file" }} size={13} />
                    <span className="truncate">{name}</span>
                    <span className="truncate text-[10.5px] font-normal text-white/40">
                      {relative !== name ? relative : ""}
                    </span>
                  </div>
                  {items.map((match, idx) => (
                    <button
                      key={`${match.path}:${match.line}:${idx}`}
                      type="button"
                      className="flex w-full items-start gap-2 rounded px-2 py-1 text-left font-mono text-[11px] text-white/70 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-1 focus-visible:ring-sky-400"
                      onClick={() => onOpenMatch(match.path, name, match.line)}
                    >
                      <span className="shrink-0 text-amber-300/80">{match.line}</span>
                      <span className="min-w-0 flex-1 truncate">{match.text}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
