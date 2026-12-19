"use client";

import { useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { wsUrl } from "@/src/lib/api/origin";
import { getInjectedDesktopConfig, localAuthWSProtocols } from "@/src/lib/runtime/config";
import { ServerIcon } from "@/src/components/servers/ServerIcon";
import { isSampleServer } from "@/src/lib/sample-servers";
import type { Server } from "@/src/lib/servers";

export function quotePath(value: string) {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/** Formats a safe shell cd command, expanding `~` / `~/` instead of single-quoting it. */
export function formatCdCommand(cwd: string): string | null {
  const trimmed = cwd.trim();
  if (!trimmed || trimmed === "~" || trimmed === "~/") {
    return null;
  }
  if (trimmed.startsWith("~/")) {
    return `cd -- ~/${quotePath(trimmed.slice(2))}\n`;
  }
  return `cd -- ${quotePath(trimmed)}\n`;
}

/** Live SSH sessions first, then preview hosts that the app marks connected. */
export function openableServers(servers: Server[]) {
  const live = servers.filter((server) => server.connected === true && !isSampleServer(server.id));
  const preview = servers.filter(
    (server) => server.connected === true && isSampleServer(server.id),
  );
  return [...live, ...preview];
}

export type TerminalSessionProps = {
  server: Server;
  cwd?: string;
  active: boolean;
  onConnect: () => void;
};

export function TerminalSession({ server, cwd, active, onConnect }: TerminalSessionProps) {
  const host = useRef<HTMLDivElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const fitRef = useRef<{ fit: () => void } | null>(null);
  const termRef = useRef<{ cols: number; rows: number } | null>(null);
  const initialCdSentRef = useRef(false);
  const cwdRef = useRef(cwd);
  const [status, setStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const serverId = server.id;
  const serverName = server.name;

  useEffect(() => {
    if (!initialCdSentRef.current) {
      cwdRef.current = cwd;
    }
  }, [cwd]);

  useEffect(() => {
    if (!active) return;
    const fit = fitRef.current;
    const terminal = termRef.current;
    const socket = socketRef.current;
    if (!fit || !terminal || socket?.readyState !== WebSocket.OPEN) return;
    fit.fit();
    socket.send(JSON.stringify({ type: "resize", cols: terminal.cols, rows: terminal.rows }));
  }, [active]);

  useEffect(() => {
    if (isSampleServer(serverId) || server.connected === false) return;
    const container = host.current;
    if (!container) return;

    let disposed = false;
    let socket: WebSocket | null = null;
    let terminal: import("@xterm/xterm").Terminal | null = null;
    let observer: ResizeObserver | null = null;

    async function connect() {
      try {
        const [{ Terminal }, { FitAddon }] = await Promise.all([
          import("@xterm/xterm"),
          import("@xterm/addon-fit"),
        ]);
        if (disposed || !host.current) return;

        terminal = new Terminal({
          cursorBlink: true,
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
          fontSize: 13,
          theme: {
            background: "#00000000",
            foreground: "#d7ffd9",
            cursor: "#5fff6a",
          },
        });
        const fitAddon = new FitAddon();
        fitRef.current = fitAddon;
        termRef.current = terminal;
        terminal.loadAddon(fitAddon);
        terminal.open(host.current);
        fitAddon.fit();

        socket = new WebSocket(
          wsUrl(`/ws/terminal?serverId=${encodeURIComponent(serverId)}`),
          localAuthWSProtocols(getInjectedDesktopConfig()?.localAuthToken),
        );
        socket.binaryType = "arraybuffer";
        socketRef.current = socket;

        const timeout = window.setTimeout(() => {
          if (disposed || socket?.readyState === WebSocket.OPEN) return;
          setError(
            "ServerUI could not open a terminal session. Check the server connection and retry.",
          );
          setStatus("disconnected");
          socket?.close();
        }, 12000);

        socket.onopen = () => {
          window.clearTimeout(timeout);
          if (!terminal) return;
          setStatus("connected");
          setError(null);
          fitAddon.fit();
          socket?.send(
            JSON.stringify({ type: "resize", cols: terminal.cols, rows: terminal.rows }),
          );
        };

        socket.onmessage = (event) => {
          if (!terminal) return;
          if (typeof event.data === "string") {
            try {
              const message = JSON.parse(event.data) as { type?: string; message?: string };
              if (message.type === "error") {
                setError(
                  message.message
                    ? "Terminal session ended. Reconnect to continue."
                    : "Terminal disconnected",
                );
                setStatus("disconnected");
                return;
              }
            } catch {
              terminal.write(event.data);
            }
            return;
          }
          terminal.write(new Uint8Array(event.data as ArrayBuffer));
        };

        socket.onerror = () => {
          window.clearTimeout(timeout);
          if (disposed) return;
          setError("Terminal disconnected. Reconnect when the server is available.");
          setStatus("disconnected");
        };
        socket.onclose = () => {
          window.clearTimeout(timeout);
          if (disposed) return;
          setStatus("disconnected");
        };

        terminal.onData((data) => {
          if (socket?.readyState === WebSocket.OPEN) socket.send(new TextEncoder().encode(data));
        });

        observer = new ResizeObserver(() => {
          if (!terminal || socket?.readyState !== WebSocket.OPEN) return;
          fitAddon.fit();
          socket.send(JSON.stringify({ type: "resize", cols: terminal.cols, rows: terminal.rows }));
        });
        observer.observe(host.current);
      } catch {
        if (!disposed) {
          setError("Unable to start the terminal. Retry or reopen the window.");
          setStatus("disconnected");
        }
      }
    }

    void connect();

    return () => {
      disposed = true;
      observer?.disconnect();
      socket?.close();
      socketRef.current = null;
      fitRef.current = null;
      termRef.current = null;
      terminal?.dispose();
    };
  }, [nonce, server.connected, serverId]);

  useEffect(() => {
    if (
      status !== "connected" ||
      initialCdSentRef.current ||
      !cwdRef.current ||
      !socketRef.current
    ) {
      return;
    }
    initialCdSentRef.current = true;
    const command = formatCdCommand(cwdRef.current);
    if (command) {
      socketRef.current.send(new TextEncoder().encode(command));
    }
  }, [status]);

  if (isSampleServer(serverId)) {
    return (
      <div className={active ? "absolute inset-0 flex items-center justify-center p-8" : "hidden"}>
        <p className="max-w-sm text-center text-[13px] leading-5 text-white/60">
          {serverName} is preview data and has no shell. Open a tab on a server with a live SSH
          session.
        </p>
      </div>
    );
  }

  if (server.connected === false) {
    return (
      <div
        className={
          active ? "absolute inset-0 flex flex-col items-start justify-center gap-3 p-8" : "hidden"
        }
      >
        <h2 className="flex items-center gap-2 text-[18px] font-semibold tracking-tight text-white">
          <ServerIcon
            iconId={server.iconId}
            customIcon={server.customIcon}
            serverId={server.id}
            updatedAt={server.updatedAt}
            size={20}
          />
          {serverName} is disconnected
        </h2>
        <button
          type="button"
          onClick={onConnect}
          className="rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-zinc-900"
        >
          Connect
        </button>
      </div>
    );
  }

  return (
    <div className={active ? "absolute inset-0 flex flex-col text-[#5fff6a]" : "hidden"}>
      <div className="flex items-center justify-between gap-3 px-3 py-2 text-[11px] text-white/70">
        <span>
          {status === "connecting"
            ? `Connecting to ${serverName}…`
            : status === "connected"
              ? `Connected to ${serverName}`
              : error || "Terminal disconnected"}
        </span>
        {status !== "connected" ? (
          <button
            type="button"
            className="rounded-md bg-white/10 px-2 py-1 text-white outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-emerald-400"
            onClick={() => {
              setStatus("connecting");
              setError(null);
              setNonce((value) => value + 1);
            }}
          >
            Reconnect
          </button>
        ) : null}
      </div>
      <div ref={host} className="min-h-0 flex-1 px-2 pb-2" />
    </div>
  );
}

export const TerminalSessionPane = TerminalSession;
