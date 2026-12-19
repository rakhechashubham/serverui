"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowDownToLine, Check, Copy, Terminal, Trash2, X } from "lucide-react";
import {
  clearBackendLogs,
  getBackendLogs,
  getInjectedDesktopConfig,
  isDesktopRuntime,
  type BackendLogEntry,
  type BackendLogStream,
  type DesktopRuntimeStatus,
} from "@/src/lib/runtime";
import { useBackendTerminalPrefs } from "@/src/lib/backend-terminal-prefs";

type StreamFilter = "all" | BackendLogStream;

function formatTime(ms: number): string {
  if (!ms) return "--:--:--";
  const d = new Date(ms);
  return d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function statusMeta(status: DesktopRuntimeStatus | null, desktop: boolean) {
  if (!desktop) {
    return { dot: "bg-zinc-400", label: "Web mode" };
  }
  switch (status) {
    case "ready":
      return { dot: "bg-emerald-400", label: "Running" };
    case "starting":
      return { dot: "bg-amber-400 animate-pulse", label: "Starting" };
    case "failed":
      return { dot: "bg-red-400", label: "Failed" };
    case "stopped":
      return { dot: "bg-zinc-400", label: "Stopped" };
    default:
      return { dot: "bg-zinc-400", label: "Connecting" };
  }
}

function streamBadge(stream: BackendLogStream) {
  switch (stream) {
    case "stderr":
      return { label: "ERR", className: "bg-red-500/20 text-red-300" };
    case "system":
      return { label: "SYS", className: "bg-sky-500/20 text-sky-300" };
    default:
      return { label: "OUT", className: "bg-emerald-500/15 text-emerald-300" };
  }
}

export function BackendTerminalPanel() {
  const { prefs, showBackendTerminal, setShowBackendTerminal, setBackendTerminalHeight } =
    useBackendTerminalPrefs();
  const [entries, setEntries] = useState<BackendLogEntry[]>([]);
  const [filter, setFilter] = useState<StreamFilter>("all");
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<DesktopRuntimeStatus | null>(null);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const cursorRef = useRef<number | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);
  const desktop = isDesktopRuntime();

  useEffect(() => {
    if (!showBackendTerminal) return;
    let active = true;

    async function poll() {
      const cfg = getInjectedDesktopConfig();
      if (active) setStatus(cfg?.status ?? null);
      if (!desktop) return;
      const incoming = await getBackendLogs(cursorRef.current);
      if (!active || incoming.length === 0) return;
      cursorRef.current = incoming[incoming.length - 1].id;
      setEntries((prev) => {
        const merged = [...prev, ...incoming];
        return merged.length > 1000 ? merged.slice(merged.length - 1000) : merged;
      });
    }

    void poll();
    const id = window.setInterval(() => {
      void poll();
    }, 600);

    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [desktop, showBackendTerminal]);

  const visibleEntries = useMemo(() => {
    if (filter === "all") return entries;
    return entries.filter((entry) => entry.stream === filter);
  }, [entries, filter]);

  useEffect(() => {
    if (!showBackendTerminal || !autoScroll) return;
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [autoScroll, showBackendTerminal, visibleEntries.length]);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (!showBackendTerminal) return null;

  const height = dragHeight ?? prefs.height;
  const meta = statusMeta(status, desktop);

  function handleResizeStart(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = height;

    const onMove = (moveEvent: PointerEvent) => {
      const delta = startY - moveEvent.clientY;
      const next = Math.min(600, Math.max(140, Math.round(startHeight + delta)));
      setDragHeight(next);
    };

    const onUp = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const delta = startY - upEvent.clientY;
      const finalHeight = Math.min(600, Math.max(140, Math.round(startHeight + delta)));
      setDragHeight(null);
      setBackendTerminalHeight(finalHeight);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  async function handleClear() {
    setEntries([]);
    cursorRef.current = undefined;
    if (desktop) {
      await clearBackendLogs();
    }
  }

  async function handleCopy() {
    const text = visibleEntries
      .map((e) => `[${formatTime(e.timestampMs)}] [${e.stream.toUpperCase()}] ${e.line}`)
      .join("\n");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Clipboard API unavailable; ignore gracefully.
    }
  }

  return (
    <section
      role="region"
      aria-label="Backend Terminal"
      style={{ height: `${height}px` }}
      className="fixed inset-x-3 bottom-3 z-40 flex flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0e13]/92 text-[#d7e2ec] shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-xl"
    >
      {/* Drag resize handle */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize backend terminal"
        onPointerDown={handleResizeStart}
        className="h-1.5 shrink-0 cursor-ns-resize bg-transparent hover:bg-sky-400/35"
      />

      {/* Toolbar */}
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-white/4 px-3 text-[11.5px]">
        <div className="flex min-w-0 items-center gap-2">
          <Terminal aria-hidden className="size-3.5 shrink-0 text-emerald-400" />
          <span className="truncate font-semibold text-white">Backend Terminal</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-2 py-0.5 text-[10.5px] text-white/75">
            <span className={`size-1.5 rounded-full ${meta.dot}`} />
            {meta.label}
          </span>
          <div className="ml-2 hidden items-center gap-0.5 rounded-md border border-white/10 bg-black/30 p-0.5 sm:flex">
            {(["all", "stdout", "stderr", "system"] as const).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={`rounded px-1.5 py-0.5 text-[10.5px] capitalize ${
                  filter === key ? "bg-white/15 text-white" : "text-white/50 hover:text-white/85"
                }`}
              >
                {key}
              </button>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="Toggle auto-scroll"
            aria-pressed={autoScroll}
            title="Auto-scroll"
            onClick={() => setAutoScroll((v) => !v)}
            className={`flex size-6 items-center justify-center rounded-md outline-none focus-visible:ring-1 focus-visible:ring-sky-400 ${
              autoScroll ? "bg-sky-500/25 text-sky-200" : "text-white/55 hover:bg-white/10"
            }`}
          >
            <ArrowDownToLine aria-hidden className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Copy backend logs"
            title="Copy logs"
            onClick={() => void handleCopy()}
            className="flex size-6 items-center justify-center rounded-md text-white/65 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-1 focus-visible:ring-sky-400"
          >
            {copied ? (
              <Check aria-hidden className="size-3.5 text-emerald-400" />
            ) : (
              <Copy aria-hidden className="size-3.5" />
            )}
          </button>
          <button
            type="button"
            aria-label="Clear backend logs"
            title="Clear logs"
            onClick={() => void handleClear()}
            className="flex size-6 items-center justify-center rounded-md text-white/65 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-1 focus-visible:ring-sky-400"
          >
            <Trash2 aria-hidden className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="Hide backend terminal"
            title="Hide backend terminal (Settings → Backend Terminal)"
            onClick={() => setShowBackendTerminal(false)}
            className="flex size-6 items-center justify-center rounded-md text-white/65 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-1 focus-visible:ring-sky-400"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </div>
      </div>

      {/* Log output */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-[11.5px] leading-5"
      >
        {!desktop ? (
          <p className="text-white/55">
            Running in browser mode — there is no embedded local backend console here. In the
            Windows/macOS/Linux desktop app, the Go backend runs silently inside the app and streams
            its logs to this panel.
          </p>
        ) : visibleEntries.length === 0 ? (
          <p className="text-white/45">
            {filter === "all"
              ? "Waiting for backend output… (no separate Windows console window is opened)"
              : `No ${filter} entries yet.`}
          </p>
        ) : (
          visibleEntries.map((entry) => {
            const badge = streamBadge(entry.stream);
            return (
              <div key={entry.id} className="flex items-start gap-2 whitespace-pre-wrap break-all">
                <span className="shrink-0 select-none text-[10.5px] text-white/35">
                  {formatTime(entry.timestampMs)}
                </span>
                <span
                  className={`mt-0.5 shrink-0 select-none rounded px-1 py-0 text-[9.5px] font-semibold leading-4 ${badge.className}`}
                >
                  {badge.label}
                </span>
                <span className={entry.stream === "stderr" ? "text-red-200" : "text-white/90"}>
                  {entry.line}
                </span>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
