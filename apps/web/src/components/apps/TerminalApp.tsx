"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import type { WindowPayload } from "@/src/components/window/window-context";
import { ServerIcon } from "@/src/components/servers/ServerIcon";
import {
  TerminalSession,
  openableServers,
} from "@/src/components/apps/terminal/TerminalSessionPane";
import { useSession } from "@/src/lib/session";

type Tab = {
  id: string;
  serverId: string;
  cwd?: string;
};

function makeTab(serverId: string, cwd?: string): Tab {
  return { id: `${serverId}:${crypto.randomUUID()}`, serverId, cwd };
}

export function TerminalApp({ payload }: { payload?: WindowPayload }) {
  const { servers, connectServer } = useSession();
  const connected = openableServers(servers);
  const payloadKey = `${payload?.serverId ?? ""}:${payload?.cwd ?? ""}`;
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [openedKey, setOpenedKey] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  if (openedKey === null && connected.length > 0) {
    const preferred = connected.find((server) => server.id === payload?.serverId) ?? connected[0];
    const tab = makeTab(
      preferred.id,
      preferred.id === payload?.serverId ? payload?.cwd : undefined,
    );
    setTabs([tab]);
    setActiveId(tab.id);
    setOpenedKey(payloadKey);
  } else if (openedKey !== null && payloadKey !== openedKey && payload?.serverId) {
    if (connected.some((server) => server.id === payload.serverId)) {
      const tab = makeTab(payload.serverId, payload.cwd);
      setTabs((current) => [...current, tab]);
      setActiveId(tab.id);
    }
    setOpenedKey(payloadKey);
  }

  useEffect(() => {
    if (!pickerOpen) return;
    function onDown(event: MouseEvent) {
      if (!pickerRef.current?.contains(event.target as Node)) setPickerOpen(false);
    }
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [pickerOpen]);

  function addTab(serverId: string) {
    const tab = makeTab(serverId);
    setTabs((current) => [...current, tab]);
    setActiveId(tab.id);
    setPickerOpen(false);
  }

  function closeTab(id: string) {
    setTabs((current) => current.filter((tab) => tab.id !== id));
    setActiveId((active) => {
      if (active !== id) return active;
      const index = tabs.findIndex((tab) => tab.id === id);
      const next = tabs.filter((tab) => tab.id === id);
      return next[Math.min(index, next.length - 1)]?.id ?? null;
    });
  }

  return (
    <div className="sui-terminal flex h-full min-h-0 flex-col text-[#d7ffd9]">
      <div className="relative z-20 flex h-10 shrink-0 items-end gap-1 overflow-visible border-b border-white/10 bg-black/30 px-2">
        <div className="flex min-w-0 items-end gap-0.5 overflow-x-auto">
          {tabs.map((tab) => {
            const server = servers.find((item) => item.id === tab.serverId);
            const active = tab.id === activeId;
            const name = server?.name || "Server";
            return (
              <div
                key={tab.id}
                className={`group flex h-8 max-w-[180px] min-w-[108px] items-center gap-1 rounded-t-[8px] px-2 ${
                  active
                    ? "bg-white/10 text-white"
                    : "text-white/55 hover:bg-white/6 hover:text-white/80"
                }`}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left outline-none"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setActiveId(tab.id)}
                >
                  {server ? (
                    <ServerIcon
                      iconId={server.iconId}
                      customIcon={server.customIcon}
                      serverId={server.id}
                      updatedAt={server.updatedAt}
                      size={14}
                    />
                  ) : null}
                  <span className="truncate text-[12px]">{name}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Close ${name}`}
                  className="flex size-4 shrink-0 items-center justify-center rounded-full text-white/50 outline-none hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-400"
                  onClick={() => closeTab(tab.id)}
                >
                  <X className="size-3" />
                </button>
              </div>
            );
          })}
        </div>
        <div ref={pickerRef} className="relative z-30 mb-1 shrink-0">
          <button
            type="button"
            aria-label="New tab"
            aria-expanded={pickerOpen}
            disabled={connected.length === 0}
            className="flex size-6 items-center justify-center rounded-md text-white/70 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-40"
            onClick={() => setPickerOpen((open) => !open)}
          >
            <Plus className="size-3.5" />
          </button>
          {pickerOpen ? (
            <div
              role="menu"
              aria-label="Connected servers"
              className="absolute left-0 top-[calc(100%+6px)] z-30 w-56 overflow-hidden rounded-xl border border-white/10 bg-zinc-950/95 py-1 shadow-[0_18px_50px_rgba(0,0,0,0.45)]"
            >
              {connected.map((server) => (
                <button
                  key={server.id}
                  type="button"
                  role="menuitem"
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-white/90 outline-none hover:bg-white/8 focus-visible:bg-white/8"
                  onClick={() => addTab(server.id)}
                >
                  <ServerIcon
                    iconId={server.iconId}
                    customIcon={server.customIcon}
                    serverId={server.id}
                    updatedAt={server.updatedAt}
                    size={16}
                  />
                  <span className="truncate">{server.name}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        {tabs.map((tab) => {
          const server = servers.find((item) => item.id === tab.serverId);
          if (!server) return null;
          return (
            <TerminalSession
              key={tab.id}
              server={server}
              cwd={tab.cwd}
              active={tab.id === activeId}
              onConnect={() => void connectServer(server.id).catch(() => {})}
            />
          );
        })}
        {tabs.length === 0 ? (
          <div className="flex h-full items-center justify-center px-8 text-center text-[13px] leading-5 text-white/60">
            {connected.length === 0
              ? "Connect a server to open a terminal."
              : "No open sessions. Use + to open a connected server."}
          </div>
        ) : null}
      </div>
    </div>
  );
}
