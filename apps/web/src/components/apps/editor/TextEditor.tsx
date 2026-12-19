"use client";

import { Settings } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/src/lib/api/client";
import { readFile, writeFile } from "@/src/lib/api/files";
import { looksLikeText } from "@/src/lib/files/file-type";
import { readPreviewFile, writePreviewFile } from "@/src/lib/preview-files";
import { isSampleServer } from "@/src/lib/sample-servers";
import { useSelectedServer } from "@/src/lib/session";
import { useTheme } from "@/src/lib/theme";
import { useAppearance } from "@/src/lib/appearance";
import { setCloseGuard, useWindowManager } from "@/src/components/window/window-context";
import {
  ViewerMessage,
  darkViewerButtonClass,
} from "@/src/components/apps/files/viewers/viewer-ui";
import { CodeMirrorView } from "@/src/components/apps/editor/CodeMirrorView";
import { EditorSettingsPanel } from "@/src/components/apps/editor/EditorSettingsPanel";
import { EditorStatusBar } from "@/src/components/apps/editor/EditorStatusBar";
import { getLanguageLabel } from "@/src/components/apps/editor/editor-languages";
import { fromDisk, toDisk, type CursorPosition } from "@/src/components/apps/editor/editor-state";
import {
  animationStyleVars,
  buildEditorBackgroundStyle,
  getAnimationTier,
  resolveEffectiveFps,
  useDisplayRefreshRate,
  useEditorPrefs,
} from "@/src/lib/editor-prefs";

export { fromDisk, toDisk };

type Loaded = { text: string; crlf: boolean; writable: boolean };

export function TextEditor({
  filePath,
  fileName,
  windowId,
  onClose,
}: {
  filePath: string;
  fileName: string;
  windowId: string;
  onClose: () => void;
}) {
  const server = useSelectedServer();
  const serverId = server?.id || "";
  const { openWindow } = useWindowManager();
  const { theme } = useTheme();
  const { appearance } = useAppearance();
  const { prefs, updatePrefs, resetPrefs } = useEditorPrefs();
  const { detectedHz, detecting: detectingHz, redetect: redetectHz } = useDisplayRefreshRate();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [refused, setRefused] = useState<{ title: string; detail: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [cursor, setCursor] = useState<CursorPosition>({
    line: 1,
    col: 1,
    selectionLength: 0,
  });
  const [nonce, setNonce] = useState(0);

  const dirty = loaded !== null && value !== loaded.text;
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  useEffect(() => {
    if (!serverId) return;
    let cancelled = false;
    const loader = isSampleServer(serverId)
      ? Promise.resolve().then(() => readPreviewFile(serverId, filePath))
      : readFile(serverId, filePath);

    loader
      .then((result) => {
        if (cancelled) return;
        if (result.binary || !looksLikeText(result.content)) {
          setRefused({
            title: "This file can't be edited as text",
            detail: "It looks binary. Download it to work on it locally.",
          });
          return;
        }
        if (result.truncated) {
          // Saving a truncated preview would cut the file, so large files are never editable here.
          setRefused({
            title: "This file is too large to edit here",
            detail: "Only the first 2 MB can be loaded. Use the Terminal or download it instead.",
          });
          return;
        }
        const { text, crlf } = fromDisk(result.content);
        setLoaded({ text, crlf, writable: result.writable !== false });
        setValue(text);
        setLoadError(null);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof ApiError ? err.message : "unable to read file");
      });
    return () => {
      cancelled = true;
    };
  }, [filePath, serverId, nonce]);

  useEffect(() => {
    setCloseGuard(
      windowId,
      () => !dirtyRef.current || window.confirm(`Discard unsaved changes to “${fileName}”?`),
    );
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      setCloseGuard(windowId, null);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [windowId, fileName]);

  const save = useCallback(async () => {
    if (!loaded || !dirty || saving || !loaded.writable) return;
    setSaving(true);
    setStatus(null);
    const snapshot = value;
    const diskContent = toDisk(snapshot, loaded.crlf);
    try {
      if (isSampleServer(serverId)) {
        writePreviewFile(serverId, filePath, diskContent);
      } else {
        await writeFile(serverId, filePath, diskContent);
      }
      setLoaded({ ...loaded, text: snapshot });
      setStatus({ ok: true, message: "Saved" });
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "save failed";
      setStatus({ ok: false, message: `Not saved: ${message}` });
    } finally {
      setSaving(false);
    }
  }, [dirty, filePath, loaded, saving, serverId, value]);

  useEffect(() => {
    if (prefs.autoSave !== "delay" || !loaded || !dirty || saving || !loaded.writable) return;
    const id = window.setTimeout(() => {
      void save();
    }, prefs.autoSaveDelayMs);
    return () => window.clearTimeout(id);
  }, [prefs.autoSave, prefs.autoSaveDelayMs, loaded, dirty, saving, save]);

  if (loadError) {
    return (
      <ViewerMessage
        tone="danger"
        title={loadError}
        onRetry={() => {
          setLoadError(null);
          setNonce((n) => n + 1);
        }}
        onClose={onClose}
      />
    );
  }
  if (refused) {
    return <ViewerMessage title={refused.title} detail={refused.detail} onClose={onClose} />;
  }
  if (!loaded) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-white/50">
        Loading file…
      </div>
    );
  }

  const languageLabel = getLanguageLabel(fileName);
  const bg = buildEditorBackgroundStyle(prefs);
  const animVars = animationStyleVars(prefs.animationLevel, detectedHz);
  const animTier = getAnimationTier(prefs.animationLevel);
  const effectiveFps = resolveEffectiveFps(prefs.animationLevel, detectedHz);

  return (
    <div
      data-editor-anim={prefs.animationLevel === "off" ? "off" : "on"}
      className="sui-editor-surface relative flex h-full flex-col text-[#d7d7d7]"
      style={{ ...animVars, ...bg.layerStyle }}
    >
      {bg.translucentEditor ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-0"
          style={bg.overlayStyle}
        />
      ) : null}
      <div className="relative z-10 flex h-full min-h-0 flex-col">
        <div className="sui-toolbar flex items-center gap-2 border-b sui-hairline px-3 py-2 text-[12px]">
          <span className="min-w-0 flex-1 truncate font-mono text-white/60" title={filePath}>
            {filePath}
            {dirty ? (
              <span aria-label="Unsaved changes" className="ml-2 text-amber-300">
                ●
              </span>
            ) : null}
          </span>
          {status ? (
            <span role="status" className={status.ok ? "text-emerald-300" : "text-red-300"}>
              {status.message}
            </span>
          ) : null}
          <button
            type="button"
            aria-label="Editor Settings"
            title="Editor Settings"
            className="flex size-7 items-center justify-center rounded-md bg-white/10 text-white/80 outline-none hover:bg-white/15 hover:text-white"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings aria-hidden className="size-3.5" />
          </button>
          <button
            type="button"
            className={darkViewerButtonClass}
            onClick={() =>
              openWindow("editor", {
                serverId: serverId || undefined,
                serverName: server?.name,
                cwd: filePath.slice(0, Math.max(1, filePath.lastIndexOf("/"))) || "/",
              })
            }
          >
            Open in IDE
          </button>
          <button
            type="button"
            className={darkViewerButtonClass}
            disabled={!dirty || saving || !loaded.writable}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
        {!loaded.writable ? (
          <p
            role="alert"
            className="border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-200"
          >
            Read-only: {server?.username ? `“${server.username}”` : "the SSH user"} can’t write this
            file. Saving with elevated permissions (sudo) isn’t supported; use the Terminal for this
            file.
          </p>
        ) : null}
        <div className="min-h-0 flex-1">
          <CodeMirrorView
            value={value}
            fileName={fileName}
            readOnly={!loaded.writable}
            wordWrap={prefs.wordWrap}
            tabSize={prefs.tabSize}
            insertSpaces={prefs.insertSpaces}
            showLineNumbers={prefs.lineNumbers}
            showFoldGutter={prefs.foldGutter}
            showActiveLine={prefs.highlightActiveLine}
            showBracketMatching={prefs.bracketMatching}
            enableAutoCloseBrackets={prefs.autoCloseBrackets}
            showWhitespace={prefs.showWhitespace}
            cursorBlink={prefs.cursorBlink}
            noAnimation={prefs.animationLevel === "off"}
            targetFps={effectiveFps}
            animDurationMs={animTier.durationMs}
            fontSize={prefs.fontSize}
            lineHeight={prefs.lineHeight}
            fontFamily={prefs.fontFamily}
            themePreset={prefs.themePreset}
            customColors={prefs.customColors}
            translucent={bg.translucentEditor}
            themeMode={theme === "light" ? "light" : "dark"}
            appearance={appearance === "aura" ? "aura" : "macos"}
            ariaLabel={`Contents of ${fileName}`}
            onChange={(next) => {
              setValue(next);
              setStatus(null);
            }}
            onSave={() => void save()}
            onCursorChange={setCursor}
          />
        </div>
        <EditorStatusBar
          cursor={cursor}
          languageLabel={languageLabel}
          crlf={loaded.crlf}
          tabSize={prefs.tabSize}
          writable={loaded.writable}
          status={status}
          serverName={server?.name}
          wordWrap={prefs.wordWrap}
          onToggleWordWrap={() => updatePrefs({ wordWrap: !prefs.wordWrap })}
        />
      </div>
      <EditorSettingsPanel
        open={settingsOpen}
        prefs={prefs}
        detectedHz={detectedHz}
        detectingHz={detectingHz}
        themeMode={theme === "light" ? "light" : "dark"}
        appearance={appearance === "aura" ? "aura" : "macos"}
        onRedetectHz={redetectHz}
        onUpdate={updatePrefs}
        onReset={resetPrefs}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
