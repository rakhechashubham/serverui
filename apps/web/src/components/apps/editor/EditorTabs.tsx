"use client";

import {
  PanelLeft,
  Save,
  SaveAll,
  Search,
  Settings,
  TerminalSquare,
  WrapText,
  X,
} from "lucide-react";
import { FinderIcon } from "@/src/components/apps/files/file-icons";
import { isTabDirty, type EditorTab } from "@/src/components/apps/editor/editor-state";

export function EditorTabs({
  tabs,
  activePath,
  sidebarOpen,
  terminalOpen,
  wordWrap,
  onSelectTab,
  onCloseTab,
  onSave,
  onSaveAll,
  onToggleWordWrap,
  onToggleSidebar,
  onToggleTerminal,
  onQuickOpen,
  onOpenSettings,
}: {
  tabs: EditorTab[];
  activePath: string | null;
  sidebarOpen: boolean;
  terminalOpen: boolean;
  wordWrap: boolean;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onSave: () => void;
  onSaveAll: () => void;
  onToggleWordWrap: () => void;
  onToggleSidebar: () => void;
  onToggleTerminal: () => void;
  onQuickOpen: () => void;
  onOpenSettings?: () => void;
}) {
  const activeTab = tabs.find((tab) => tab.path === activePath) ?? null;
  const activeDirty = activeTab ? isTabDirty(activeTab) : false;
  const anyDirty = tabs.some(isTabDirty);
  const anySaving = tabs.some((tab) => tab.saving);

  return (
    <div className="sui-toolbar flex h-9 shrink-0 items-center justify-between border-b sui-hairline">
      <div
        role="tablist"
        aria-label="Open files"
        className="flex h-full min-w-0 flex-1 items-end overflow-x-auto px-1"
      >
        {tabs.map((tab) => {
          const active = tab.path === activePath;
          const dirty = isTabDirty(tab);
          return (
            <div
              key={tab.path}
              className={`group flex h-8 max-w-[200px] min-w-[100px] shrink-0 items-center gap-1.5 rounded-t-[7px] border-t border-r border-l px-2 text-[12px] transition-colors ${
                active
                  ? "border-white/15 bg-white/10 text-white"
                  : "border-transparent text-white/60 hover:bg-white/6 hover:text-white/85"
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                title={tab.path}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-sky-400"
                onClick={() => onSelectTab(tab.path)}
              >
                <FinderIcon entry={{ name: tab.name, type: "file" }} size={14} />
                <span className="truncate">{tab.name}</span>
                {dirty ? (
                  <span
                    aria-label={`Unsaved changes in ${tab.name}`}
                    className="shrink-0 text-[10px] text-amber-300"
                  >
                    ●
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                aria-label={`Close ${tab.name}`}
                className="flex size-4 shrink-0 items-center justify-center rounded text-white/45 outline-none hover:bg-white/15 hover:text-white focus-visible:ring-1 focus-visible:ring-sky-400"
                onClick={(event) => {
                  event.stopPropagation();
                  onCloseTab(tab.path);
                }}
              >
                <X aria-hidden className="size-3" />
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-0.5 border-l sui-hairline px-1.5">
        <IconBtn label="Quick Open (Ctrl/Cmd+P)" onClick={onQuickOpen} active={false}>
          <Search aria-hidden className="size-3.5" />
        </IconBtn>
        <IconBtn
          label={activeTab?.saving ? "Saving…" : "Save (Ctrl/Cmd+S)"}
          onClick={onSave}
          disabled={!activeTab || !activeDirty || activeTab.saving || !activeTab.writable}
          active={false}
        >
          <Save aria-hidden className="size-3.5" />
        </IconBtn>
        <IconBtn
          label="Save All"
          onClick={onSaveAll}
          disabled={!anyDirty || anySaving}
          active={false}
        >
          <SaveAll aria-hidden className="size-3.5" />
        </IconBtn>
        <IconBtn label="Toggle Word Wrap" onClick={onToggleWordWrap} active={wordWrap}>
          <WrapText aria-hidden className="size-3.5" />
        </IconBtn>
        <IconBtn label="Toggle Sidebar" onClick={onToggleSidebar} active={sidebarOpen}>
          <PanelLeft aria-hidden className="size-3.5" />
        </IconBtn>
        <IconBtn label="Toggle Terminal (Ctrl+`)" onClick={onToggleTerminal} active={terminalOpen}>
          <TerminalSquare aria-hidden className="size-3.5" />
        </IconBtn>
        {onOpenSettings ? (
          <IconBtn label="Editor Settings" onClick={onOpenSettings} active={false}>
            <Settings aria-hidden className="size-3.5" />
          </IconBtn>
        ) : null}
      </div>
    </div>
  );
}

function IconBtn({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active || undefined}
      disabled={disabled}
      onClick={onClick}
      className={`flex size-6 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-1 focus-visible:ring-sky-400 disabled:opacity-35 ${
        active ? "bg-white/15 text-white" : "text-white/65 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}
