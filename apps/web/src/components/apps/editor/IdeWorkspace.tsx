"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  Clock,
  Folder,
  FolderTree,
  Search,
  Server as ServerIconLucide,
  X,
} from "lucide-react";
import { ApiError } from "@/src/lib/api/client";
import { baseName, readFile, writeFile } from "@/src/lib/api/files";
import { looksLikeText } from "@/src/lib/files/file-type";
import { readPreviewFile, writePreviewFile } from "@/src/lib/preview-files";
import { isSampleServer } from "@/src/lib/sample-servers";
import { useSession } from "@/src/lib/session";
import { useTheme } from "@/src/lib/theme";
import { useAppearance } from "@/src/lib/appearance";
import {
  setCloseGuard,
  useWindowManager,
  type WindowPayload,
} from "@/src/components/window/window-context";
import { ServerIcon } from "@/src/components/servers/ServerIcon";
import { ViewerMessage } from "@/src/components/apps/files/viewers/viewer-ui";
import {
  TerminalSession,
  openableServers,
} from "@/src/components/apps/terminal/TerminalSessionPane";
import { CodeMirrorView } from "@/src/components/apps/editor/CodeMirrorView";
import { EditorSettingsPanel } from "@/src/components/apps/editor/EditorSettingsPanel";
import { EditorStatusBar } from "@/src/components/apps/editor/EditorStatusBar";
import { EditorTabs } from "@/src/components/apps/editor/EditorTabs";
import {
  animationStyleVars,
  buildEditorBackgroundStyle,
  getAnimationTier,
  resolveEffectiveFps,
  useDisplayRefreshRate,
  useEditorPrefs,
} from "@/src/lib/editor-prefs";
import { FileExplorer } from "@/src/components/apps/editor/FileExplorer";
import { ProjectSearchPanel } from "@/src/components/apps/editor/ProjectSearchPanel";
import { QuickOpenModal, type QuickOpenItem } from "@/src/components/apps/editor/QuickOpenModal";
import { getLanguageLabel } from "@/src/components/apps/editor/editor-languages";
import {
  addRecentFile,
  clearTabStateCacheForServer,
  createTabStateCache,
  deleteCachedTabState,
  editorTabKey,
  fromDisk,
  getRecentFiles,
  isTabDirty,
  toDisk,
  type CursorPosition,
  type EditorTab,
  type RecentFileItem,
} from "@/src/components/apps/editor/editor-state";

type SidebarMode = "explorer" | "search";

const DEFAULT_ROOTS = ["~", "/", "/etc", "/var/www", "/var/log"];

export function IdeWorkspace({ payload, windowId }: { payload?: WindowPayload; windowId: string }) {
  const { servers, connectServer } = useSession();
  const { openWindow } = useWindowManager();
  const { theme } = useTheme();
  const { appearance } = useAppearance();
  const { prefs, updatePrefs, resetPrefs } = useEditorPrefs();
  const { detectedHz, detecting: detectingHz, redetect: redetectHz } = useDisplayRefreshRate();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const connected = useMemo(() => openableServers(servers), [servers]);
  const [selectedServerId, setSelectedServerId] = useState<string>(
    () => payload?.serverId || connected[0]?.id || "",
  );
  const activeServer = useMemo(() => {
    const picked = connected.find((s) => s.id === selectedServerId);
    return picked ?? connected[0] ?? null;
  }, [connected, selectedServerId]);
  const serverId = activeServer?.id || "";

  const [rootPath, setRootPath] = useState<string>(() => payload?.cwd || "~");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("explorer");
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalMounted, setTerminalMounted] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);

  const [tabsByServer, setTabsByServer] = useState<Record<string, EditorTab[]>>({});
  const [activePathByServer, setActivePathByServer] = useState<Record<string, string | null>>({});
  const [indexedFiles, setIndexedFiles] = useState<Map<string, QuickOpenItem>>(() => new Map());
  const [recentFiles, setRecentFiles] = useState<RecentFileItem[]>([]);
  const tabCacheRef = useRef(createTabStateCache());
  const scrollSeqRef = useRef(0);
  const lastOpenSeqRef = useRef<number | undefined>(undefined);

  const tabs = useMemo(() => tabsByServer[serverId] ?? [], [tabsByServer, serverId]);
  const activePath = activePathByServer[serverId] ?? null;
  const activeTab = useMemo(
    () => tabs.find((tab) => tab.path === activePath) ?? null,
    [tabs, activePath],
  );

  // Track all dirty tabs across all servers for close guard.
  const allDirtyTabsRef = useRef<EditorTab[]>([]);
  useEffect(() => {
    allDirtyTabsRef.current = Object.values(tabsByServer).flat().filter(isTabDirty);
  }, [tabsByServer]);

  // Sync recent files whenever active server changes.
  useEffect(() => {
    setRecentFiles(getRecentFiles(serverId));
    setIndexedFiles(new Map());
  }, [serverId]);

  // Respond when Dock/Files re-invokes openWindow("editor", { serverId, cwd }) on the open IDE window.
  useEffect(() => {
    if (!payload) return;
    if (payload.openSeq !== undefined && payload.openSeq === lastOpenSeqRef.current) {
      return;
    }
    lastOpenSeqRef.current = payload.openSeq;
    if (payload.serverId && connected.some((s) => s.id === payload.serverId)) {
      setSelectedServerId(payload.serverId);
    }
    if (payload.cwd) {
      setRootPath(payload.cwd);
    }
  }, [payload, connected]);

  // Register close guard across all open IDE tabs.
  useEffect(() => {
    setCloseGuard(windowId, () => {
      const dirty = allDirtyTabsRef.current;
      if (dirty.length === 0) return true;
      const names = dirty
        .slice(0, 5)
        .map((t) => `“${t.name}”`)
        .join(", ");
      const extra = dirty.length > 5 ? ` and ${dirty.length - 5} more` : "";
      return window.confirm(`Discard unsaved changes to ${names}${extra}?`);
    });
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (allDirtyTabsRef.current.length > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      setCloseGuard(windowId, null);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [windowId]);

  const updateTab = useCallback(
    (targetServerId: string, path: string, updater: (tab: EditorTab) => EditorTab) => {
      setTabsByServer((prev) => {
        const list = prev[targetServerId];
        if (!list) return prev;
        return {
          ...prev,
          [targetServerId]: list.map((tab) => (tab.path === path ? updater(tab) : tab)),
        };
      });
    },
    [],
  );

  const openFile = useCallback(
    async (filePath: string, fileName?: string, line?: number) => {
      if (!serverId) return;
      const name = fileName || baseName(filePath) || filePath;
      const seq = line ? ++scrollSeqRef.current : undefined;
      const targetServerId = serverId;

      setRecentFiles(addRecentFile(targetServerId, filePath, name));
      setActivePathByServer((prev) => ({ ...prev, [targetServerId]: filePath }));

      const existing = (tabsByServer[targetServerId] ?? []).find((t) => t.path === filePath);
      if (existing) {
        if (line && seq !== undefined) {
          updateTab(targetServerId, filePath, (t) => ({
            ...t,
            scrollToLine: { line, seq },
          }));
        }
        return;
      }

      const placeholder: EditorTab = {
        path: filePath,
        name,
        serverId: targetServerId,
        savedContent: "",
        content: "",
        crlf: false,
        writable: true,
        loading: true,
        saving: false,
        error: null,
        refused: null,
        status: null,
        cursor: { line: line || 1, col: 1, selectionLength: 0 },
        scrollToLine: line && seq !== undefined ? { line, seq } : undefined,
      };
      setTabsByServer((prev) => ({
        ...prev,
        [targetServerId]: [...(prev[targetServerId] ?? []), placeholder],
      }));

      try {
        const result = isSampleServer(targetServerId)
          ? readPreviewFile(targetServerId, filePath)
          : await readFile(targetServerId, filePath);

        if (result.binary || !looksLikeText(result.content)) {
          updateTab(targetServerId, filePath, (t) => ({
            ...t,
            loading: false,
            refused: {
              title: "This file can't be edited as text",
              detail: "It looks binary. Download it to work on it locally.",
            },
          }));
          return;
        }
        if (result.truncated) {
          updateTab(targetServerId, filePath, (t) => ({
            ...t,
            loading: false,
            refused: {
              title: "This file is too large to edit here",
              detail: "Only the first 2 MB can be loaded. Use the Terminal or download it instead.",
            },
          }));
          return;
        }

        const { text, crlf } = fromDisk(result.content);
        updateTab(targetServerId, filePath, (t) => ({
          ...t,
          loading: false,
          savedContent: text,
          content: text,
          crlf,
          writable: result.writable !== false,
          error: null,
          refused: null,
        }));
      } catch (err) {
        updateTab(targetServerId, filePath, (t) => ({
          ...t,
          loading: false,
          error: err instanceof ApiError ? err.message : "Unable to read file",
        }));
      }
    },
    [serverId, tabsByServer, updateTab],
  );

  const closeTab = useCallback(
    (path: string, force = false) => {
      const target = tabs.find((t) => t.path === path);
      if (!target) return;
      if (!force && isTabDirty(target)) {
        const ok = window.confirm(`Discard unsaved changes to “${target.name}”?`);
        if (!ok) return;
      }
      deleteCachedTabState(tabCacheRef.current, editorTabKey(serverId, path));
      const nextTabs = tabs.filter((t) => t.path !== path);
      setTabsByServer((prev) => ({ ...prev, [serverId]: nextTabs }));
      setActivePathByServer((prev) => {
        if (prev[serverId] !== path) return prev;
        const idx = tabs.findIndex((t) => t.path === path);
        const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)]?.path ?? null;
        return { ...prev, [serverId]: fallback };
      });
    },
    [tabs, serverId],
  );

  const saveTab = useCallback(
    async (tab: EditorTab) => {
      if (!isTabDirty(tab) || tab.saving || !tab.writable) return;
      updateTab(tab.serverId, tab.path, (t) => ({ ...t, saving: true, status: null }));
      const snapshot = tab.content;
      const diskContent = toDisk(snapshot, tab.crlf);
      try {
        if (isSampleServer(tab.serverId)) {
          writePreviewFile(tab.serverId, tab.path, diskContent);
        } else {
          await writeFile(tab.serverId, tab.path, diskContent);
        }
        updateTab(tab.serverId, tab.path, (t) => ({
          ...t,
          saving: false,
          savedContent: snapshot,
          status: { ok: true, message: "Saved" },
        }));
      } catch (err) {
        const message = err instanceof ApiError ? err.message : "save failed";
        updateTab(tab.serverId, tab.path, (t) => ({
          ...t,
          saving: false,
          status: { ok: false, message: `Not saved: ${message}` },
        }));
      }
    },
    [updateTab],
  );

  const saveAll = useCallback(() => {
    for (const tab of tabs) {
      if (isTabDirty(tab) && !tab.saving && tab.writable) {
        void saveTab(tab);
      }
    }
  }, [tabs, saveTab]);

  // Optional auto-save for the active dirty tab.
  useEffect(() => {
    if (
      prefs.autoSave !== "delay" ||
      !activeTab ||
      !isTabDirty(activeTab) ||
      activeTab.saving ||
      !activeTab.writable
    ) {
      return;
    }
    const id = window.setTimeout(() => {
      void saveTab(activeTab);
    }, prefs.autoSaveDelayMs);
    return () => window.clearTimeout(id);
  }, [prefs.autoSave, prefs.autoSaveDelayMs, activeTab, saveTab]);

  const toggleTerminal = useCallback(() => {
    setTerminalOpen((prev) => {
      const next = !prev;
      if (next) setTerminalMounted(true);
      return next;
    });
  }, []);

  // IDE-scoped keyboard shortcuts (Cmd/Ctrl+P Quick Open, Ctrl+` Toggle Terminal).
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === "p") {
        event.preventDefault();
        event.stopPropagation();
        setQuickOpen(true);
        return;
      }
      if (event.ctrlKey && event.key === "`") {
        event.preventDefault();
        event.stopPropagation();
        toggleTerminal();
        return;
      }
      if (meta && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        event.stopPropagation();
        setSidebarOpen(true);
        setSidebarMode("search");
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [toggleTerminal]);

  // Clean up CodeMirror state cache on unmount.
  useEffect(() => {
    const cache = tabCacheRef.current;
    return () => {
      cache.clear();
    };
  }, []);

  const handleIndexFiles = useCallback((files: Array<{ path: string; name: string }>) => {
    setIndexedFiles((prev) => {
      let changed = false;
      const next = new Map(prev);
      for (const file of files) {
        if (!next.has(file.path)) {
          next.set(file.path, { path: file.path, name: file.name });
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const quickOpenItems = useMemo(() => {
    const map = new Map<string, QuickOpenItem>();
    for (const tab of tabs) {
      map.set(tab.path, { path: tab.path, name: tab.name, detail: tab.path });
    }
    for (const item of recentFiles) {
      if (!map.has(item.path)) {
        map.set(item.path, { path: item.path, name: item.name, detail: item.path });
      }
    }
    for (const item of indexedFiles.values()) {
      if (!map.has(item.path)) {
        map.set(item.path, item);
      }
    }
    return [...map.values()];
  }, [tabs, recentFiles, indexedFiles]);

  const handleCursorChange = useCallback(
    (cursor: CursorPosition) => {
      if (!activePath || !serverId) return;
      updateTab(serverId, activePath, (t) =>
        t.cursor.line === cursor.line &&
          t.cursor.col === cursor.col &&
          t.cursor.selectionLength === cursor.selectionLength
          ? t
          : { ...t, cursor },
      );
    },
    [activePath, serverId, updateTab],
  );

  const handleServerSwitch = useCallback(
    (nextId: string) => {
      if (nextId === serverId) return;
      setSelectedServerId(nextId);
      setRootPath("~");
      setTerminalMounted(false);
      setTerminalOpen(false);
      clearTabStateCacheForServer(tabCacheRef.current, "");
    },
    [serverId],
  );

  if (!activeServer) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-8 text-center text-white/75">
        <ServerIconLucide aria-hidden className="size-10 text-white/35" strokeWidth={1.5} />
        <div>
          <h3 className="text-[16px] font-semibold text-white">No connected server</h3>
          <p className="mt-1 max-w-sm text-[13px] text-white/55">
            Connect to a server first to browse files, edit code, and run commands in the IDE.
          </p>
        </div>
        <button
          type="button"
          className="rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-zinc-900 hover:bg-white/90"
          onClick={() => openWindow("servers")}
        >
          Open Servers
        </button>
      </div>
    );
  }

  const bg = buildEditorBackgroundStyle(prefs);
  const animVars = animationStyleVars(prefs.animationLevel, detectedHz);
  const animTier = getAnimationTier(prefs.animationLevel);
  const effectiveFps = resolveEffectiveFps(prefs.animationLevel, detectedHz);

  return (
    <div
      data-editor-anim={prefs.animationLevel === "off" ? "off" : "on"}
      className="sui-editor-surface relative flex h-full min-h-0 flex-col bg-transparent text-[#e8e8ed]"
      style={{ ...animVars, ...bg.layerStyle }}
    >
      {bg.translucentEditor ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-0"
          style={bg.overlayStyle}
        />
      ) : null}
      <div className="relative z-10 flex min-h-0 flex-1">
        {/* Sidebar: Servers + Explorer / Search */}
        {sidebarOpen ? (
          <aside className="sui-finder-sidebar flex w-[250px] shrink-0 flex-col border-r sui-hairline">
            {/* Compact server list: name + IP underneath, 6–8px spacing */}
            <div className="border-b sui-hairline p-2">
              <p className="px-1.5 pb-1.5 text-[10px] font-semibold tracking-wider text-white/40 uppercase">
                Servers
              </p>
              <ul className="flex flex-col gap-[7px]">
                {connected.map((srv) => {
                  const active = srv.id === activeServer.id;
                  const addr = srv.address || srv.hostname;
                  return (
                    <li key={srv.id}>
                      <button
                        type="button"
                        aria-current={active ? "page" : undefined}
                        className={`flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-left outline-none transition-colors focus-visible:ring-1 focus-visible:ring-sky-400 ${active
                            ? "bg-[var(--finder-accent)] text-white"
                            : "bg-white/4 text-white/80 hover:bg-white/10"
                          }`}
                        onClick={() => handleServerSwitch(srv.id)}
                      >
                        <ServerIcon
                          iconId={srv.iconId}
                          customIcon={srv.customIcon}
                          serverId={srv.id}
                          updatedAt={srv.updatedAt}
                          size={16}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-medium leading-tight">
                            {srv.name}
                          </span>
                          {addr ? (
                            <span
                              className={`mt-0.5 block truncate font-mono text-[10.5px] leading-tight ${active ? "text-white/80" : "text-white/45"
                                }`}
                            >
                              {addr}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Sidebar Mode Switcher */}
            <div
              role="tablist"
              aria-label="Sidebar view"
              className="flex shrink-0 items-center border-b sui-hairline px-2 pt-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={sidebarMode === "explorer"}
                className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-1.5 text-[11.5px] font-medium outline-none ${sidebarMode === "explorer"
                    ? "border-[var(--finder-accent)] text-white"
                    : "border-transparent text-white/50 hover:text-white/80"
                  }`}
                onClick={() => setSidebarMode("explorer")}
              >
                <FolderTree aria-hidden className="size-3.5" />
                Explorer
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sidebarMode === "search"}
                className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-1.5 text-[11.5px] font-medium outline-none ${sidebarMode === "search"
                    ? "border-[var(--finder-accent)] text-white"
                    : "border-transparent text-white/50 hover:text-white/80"
                  }`}
                onClick={() => setSidebarMode("search")}
              >
                <Search aria-hidden className="size-3.5" />
                Search
              </button>
            </div>

            {sidebarMode === "explorer" ? (
              <FileExplorer
                serverId={activeServer.id}
                rootPath={rootPath}
                activeFilePath={activePath}
                onChangeRoot={(nextRoot) => setRootPath(nextRoot)}
                onOpenFile={(p, n) => void openFile(p, n)}
                onOpenTerminalAt={(dir) => {
                  setRootPath(dir);
                  setTerminalMounted(true);
                  setTerminalOpen(true);
                }}
                onIndexFiles={handleIndexFiles}
                onFileDeleted={(deletedPath) => closeTab(deletedPath, true)}
                onFileRenamed={(from, to, newName) => {
                  setTabsByServer((prev) => {
                    const list = prev[activeServer.id];
                    if (!list) return prev;
                    return {
                      ...prev,
                      [activeServer.id]: list.map((t) =>
                        t.path === from ? { ...t, path: to, name: newName } : t,
                      ),
                    };
                  });
                  setActivePathByServer((prev) =>
                    prev[activeServer.id] === from ? { ...prev, [activeServer.id]: to } : prev,
                  );
                }}
              />
            ) : (
              <ProjectSearchPanel
                serverId={activeServer.id}
                rootPath={rootPath}
                onOpenMatch={(p, n, line) => void openFile(p, n, line)}
              />
            )}
          </aside>
        ) : null}

        {/* Center Editor + Integrated Terminal */}
        <div className="flex min-w-0 flex-1 flex-col">
          <EditorTabs
            tabs={tabs}
            activePath={activePath}
            sidebarOpen={sidebarOpen}
            terminalOpen={terminalOpen}
            wordWrap={prefs.wordWrap}
            onSelectTab={(path) =>
              setActivePathByServer((prev) => ({ ...prev, [activeServer.id]: path }))
            }
            onCloseTab={(path) => closeTab(path)}
            onSave={() => {
              if (activeTab) void saveTab(activeTab);
            }}
            onSaveAll={saveAll}
            onToggleWordWrap={() => updatePrefs({ wordWrap: !prefs.wordWrap })}
            onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
            onToggleTerminal={toggleTerminal}
            onQuickOpen={() => setQuickOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
          />

          {/* Breadcrumb */}
          {activeTab ? (
            <div className="flex h-6 shrink-0 items-center gap-1 overflow-x-auto border-b sui-hairline bg-black/15 px-3 font-mono text-[11px] text-white/55">
              {activeTab.path
                .split("/")
                .filter(Boolean)
                .map((part, idx, arr) => (
                  <span key={`${part}-${idx}`} className="flex shrink-0 items-center gap-1">
                    {idx > 0 ? <ChevronRight aria-hidden className="size-3 text-white/30" /> : null}
                    <span className={idx === arr.length - 1 ? "text-white/90" : ""}>{part}</span>
                  </span>
                ))}
            </div>
          ) : null}

          {/* Editor surface */}
          <div className="flex min-h-0 flex-1 flex-col">
            {activeTab ? (
              activeTab.loading ? (
                <div className="flex h-full items-center justify-center text-[13px] text-white/50">
                  Loading {activeTab.name}…
                </div>
              ) : activeTab.error ? (
                <ViewerMessage
                  tone="danger"
                  title={activeTab.error}
                  onRetry={() => {
                    closeTab(activeTab.path, true);
                    void openFile(activeTab.path, activeTab.name);
                  }}
                  onClose={() => closeTab(activeTab.path, true)}
                />
              ) : activeTab.refused ? (
                <ViewerMessage
                  title={activeTab.refused.title}
                  detail={activeTab.refused.detail}
                  onClose={() => closeTab(activeTab.path, true)}
                />
              ) : (
                <>
                  {!activeTab.writable ? (
                    <p
                      role="alert"
                      className="border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11.5px] text-amber-200"
                    >
                      Read-only:{" "}
                      {activeServer.username ? `“${activeServer.username}”` : "the SSH user"} can’t
                      write this file.
                    </p>
                  ) : null}
                  <div className="min-h-0 flex-1">
                    <CodeMirrorView
                      tabKey={editorTabKey(activeTab.serverId, activeTab.path)}
                      tabCache={tabCacheRef.current}
                      value={activeTab.content}
                      fileName={activeTab.name}
                      readOnly={!activeTab.writable}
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
                      scrollToLine={activeTab.scrollToLine}
                      ariaLabel={`Contents of ${activeTab.name}`}
                      onChange={(nextValue) =>
                        updateTab(activeTab.serverId, activeTab.path, (t) => ({
                          ...t,
                          content: nextValue,
                          status: null,
                        }))
                      }
                      onSave={() => void saveTab(activeTab)}
                      onCloseTab={() => closeTab(activeTab.path)}
                      onCursorChange={handleCursorChange}
                    />
                  </div>
                </>
              )
            ) : (
              <IdeEmptyState
                serverName={activeServer.name}
                recentFiles={recentFiles}
                onSelectRoot={(dir) => {
                  setRootPath(dir);
                  setSidebarOpen(true);
                  setSidebarMode("explorer");
                }}
                onOpenRecent={(path, name) => void openFile(path, name)}
                onQuickOpen={() => setQuickOpen(true)}
                onToggleTerminal={toggleTerminal}
              />
            )}
          </div>

          {/* Integrated Terminal Drawer (lazy-mounted on first open) */}
          {terminalMounted ? (
            <div
              className={
                terminalOpen
                  ? "flex h-[220px] shrink-0 flex-col border-t sui-hairline bg-[#0b0d10]"
                  : "hidden"
              }
            >
              <div className="flex h-7 shrink-0 items-center justify-between border-b border-white/10 px-3 text-[11px] font-medium text-white/65">
                <span>Terminal — {activeServer.name}</span>
                <button
                  type="button"
                  aria-label="Hide terminal"
                  className="rounded p-0.5 text-white/50 hover:bg-white/10 hover:text-white"
                  onClick={() => setTerminalOpen(false)}
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </div>
              <div className="relative min-h-0 flex-1">
                <TerminalSession
                  key={activeServer.id}
                  server={activeServer}
                  cwd={rootPath}
                  active={terminalOpen}
                  onConnect={() => void connectServer(activeServer.id).catch(() => { })}
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Status Bar */}
      <div className="relative z-10">
        <EditorStatusBar
          cursor={activeTab?.cursor ?? { line: 1, col: 1, selectionLength: 0 }}
          languageLabel={activeTab ? getLanguageLabel(activeTab.name) : "Plain Text"}
          crlf={activeTab?.crlf ?? false}
          tabSize={prefs.tabSize}
          writable={activeTab?.writable ?? true}
          status={activeTab?.status}
          serverName={activeServer.name}
          wordWrap={prefs.wordWrap}
          onToggleWordWrap={() => updatePrefs({ wordWrap: !prefs.wordWrap })}
        />
      </div>

      <QuickOpenModal
        open={quickOpen}
        items={quickOpenItems}
        onSelect={(path, name) => void openFile(path, name)}
        onClose={() => setQuickOpen(false)}
      />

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

function IdeEmptyState({
  serverName,
  recentFiles,
  onSelectRoot,
  onOpenRecent,
  onQuickOpen,
  onToggleTerminal,
}: {
  serverName: string;
  recentFiles: RecentFileItem[];
  onSelectRoot: (dir: string) => void;
  onOpenRecent: (path: string, name: string) => void;
  onQuickOpen: () => void;
  onToggleTerminal: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center overflow-y-auto px-8 py-8 text-center">
      <h3 className="text-[20px] font-semibold tracking-tight text-white">ServerUI Code IDE</h3>
      <p className="mt-1 text-[12.5px] text-white/50">
        Connected to <span className="font-medium text-white/80">{serverName}</span>. Select a file
        from the explorer to start editing.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        {DEFAULT_ROOTS.map((dir) => (
          <button
            key={dir}
            type="button"
            className="inline-flex items-center gap-1.5 rounded-full border sui-hairline bg-white/6 px-3 py-1 font-mono text-[11.5px] text-white/80 hover:bg-white/12"
            onClick={() => onSelectRoot(dir)}
          >
            <Folder aria-hidden className="size-3.5 text-sky-400" />
            {dir}
          </button>
        ))}
      </div>

      {recentFiles.length > 0 ? (
        <div className="mt-6 w-full max-w-[420px] text-left">
          <p className="mb-1.5 flex items-center gap-1.5 px-2 text-[11px] font-semibold tracking-wide text-white/40 uppercase">
            <Clock aria-hidden className="size-3" />
            Recent files
          </p>
          <ul className="space-y-0.5 rounded-xl border sui-hairline bg-white/4 p-1.5">
            {recentFiles.slice(0, 6).map((item) => (
              <li key={item.path}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-white/80 hover:bg-white/10"
                  onClick={() => onOpenRecent(item.path, item.name)}
                >
                  <span className="truncate font-medium">{item.name}</span>
                  <span className="truncate font-mono text-[10.5px] text-white/40">
                    {item.path}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-6 grid w-full max-w-[420px] grid-cols-2 gap-2 text-[11.5px] text-white/55">
        <button
          type="button"
          className="flex items-center justify-between rounded-lg border sui-hairline bg-white/4 px-3 py-2 hover:bg-white/8"
          onClick={onQuickOpen}
        >
          <span>Quick Open</span>
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">⌘/Ctrl+P</kbd>
        </button>
        <div className="flex items-center justify-between rounded-lg border sui-hairline bg-white/4 px-3 py-2">
          <span>Find in File</span>
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">⌘/Ctrl+F</kbd>
        </div>
        <div className="flex items-center justify-between rounded-lg border sui-hairline bg-white/4 px-3 py-2">
          <span>Save File</span>
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">⌘/Ctrl+S</kbd>
        </div>
        <button
          type="button"
          className="flex items-center justify-between rounded-lg border sui-hairline bg-white/4 px-3 py-2 hover:bg-white/8"
          onClick={onToggleTerminal}
        >
          <span>Terminal</span>
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">Ctrl+`</kbd>
        </button>
      </div>
    </div>
  );
}
