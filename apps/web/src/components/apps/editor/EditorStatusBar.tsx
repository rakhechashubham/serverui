"use client";

import { Lock } from "lucide-react";
import type { CursorPosition } from "@/src/components/apps/editor/editor-state";

export function EditorStatusBar({
  cursor,
  languageLabel,
  crlf,
  tabSize = 4,
  writable = true,
  status,
  serverName,
  wordWrap,
  onToggleWordWrap,
}: {
  cursor: CursorPosition;
  languageLabel: string;
  crlf: boolean;
  tabSize?: number;
  writable?: boolean;
  status?: { ok: boolean; message: string } | null;
  serverName?: string;
  wordWrap?: boolean;
  onToggleWordWrap?: () => void;
}) {
  return (
    <div
      role="status"
      aria-label="Editor status bar"
      className="sui-toolbar flex h-6 shrink-0 items-center justify-between gap-3 border-t sui-hairline px-3 text-[11px] text-white/65 select-none"
    >
      <div className="flex min-w-0 items-center gap-3">
        {serverName ? (
          <span className="truncate font-medium text-white/75" title={serverName}>
            {serverName}
          </span>
        ) : null}
        {!writable ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/20 px-1.5 py-px font-medium text-amber-300">
            <Lock aria-hidden className="size-2.5" />
            Read-only
          </span>
        ) : null}
        {status ? (
          <span className={status.ok ? "truncate text-emerald-300" : "truncate text-red-300"}>
            {status.message}
          </span>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-3 font-mono text-[11px]">
        <span className="whitespace-nowrap">
          Ln {cursor.line}, Col {cursor.col}
          {cursor.selectionLength > 0 ? ` (${cursor.selectionLength} sel)` : ""}
        </span>
        <span className="whitespace-nowrap">Spaces: {tabSize}</span>
        <span className="whitespace-nowrap">UTF-8</span>
        <span className="whitespace-nowrap">{crlf ? "CRLF" : "LF"}</span>
        <span className="whitespace-nowrap font-sans">{languageLabel}</span>
        {onToggleWordWrap ? (
          <button
            type="button"
            className={`rounded px-1 font-sans outline-none hover:bg-white/10 focus-visible:ring-1 focus-visible:ring-sky-400 ${
              wordWrap ? "text-sky-300" : "text-white/55"
            }`}
            onClick={onToggleWordWrap}
            title="Toggle word wrap"
          >
            Wrap: {wordWrap ? "On" : "Off"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
