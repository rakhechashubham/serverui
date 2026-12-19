"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

export type BackendTerminalPrefs = {
  visible: boolean;
  height: number;
};

export const BACKEND_TERMINAL_PREFS_KEY = "serverui-backend-terminal-prefs";
const EVENT = "serverui-backend-terminal-prefs";

export const BACKEND_TERMINAL_DEFAULTS: BackendTerminalPrefs = {
  visible: false,
  height: 240,
};

function clampHeight(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return BACKEND_TERMINAL_DEFAULTS.height;
  }
  return Math.min(600, Math.max(140, Math.round(value)));
}

export function parseBackendTerminalPrefs(raw: string): BackendTerminalPrefs {
  if (!raw) return { ...BACKEND_TERMINAL_DEFAULTS };
  try {
    const parsed = JSON.parse(raw) as Partial<BackendTerminalPrefs>;
    return {
      visible: typeof parsed.visible === "boolean" ? parsed.visible : false,
      height: clampHeight(parsed.height),
    };
  } catch {
    return { ...BACKEND_TERMINAL_DEFAULTS };
  }
}

function readRaw(): string {
  try {
    return localStorage.getItem(BACKEND_TERMINAL_PREFS_KEY) || "";
  } catch {
    return "";
  }
}

function emit() {
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onStoreChange: () => void) {
  window.addEventListener(EVENT, onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener(EVENT, onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

export function saveBackendTerminalPrefs(next: BackendTerminalPrefs): void {
  try {
    localStorage.setItem(BACKEND_TERMINAL_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
  emit();
}

export function useBackendTerminalPrefs() {
  const raw = useSyncExternalStore(subscribe, readRaw, () => "");
  const prefs = useMemo(() => parseBackendTerminalPrefs(raw), [raw]);

  const setVisible = useCallback((visible: boolean) => {
    const current = parseBackendTerminalPrefs(readRaw());
    saveBackendTerminalPrefs({ ...current, visible });
  }, []);

  const toggleVisible = useCallback(() => {
    const current = parseBackendTerminalPrefs(readRaw());
    saveBackendTerminalPrefs({ ...current, visible: !current.visible });
  }, []);

  const setHeight = useCallback((height: number) => {
    const current = parseBackendTerminalPrefs(readRaw());
    saveBackendTerminalPrefs({ ...current, height: clampHeight(height) });
  }, []);

  return {
    prefs,
    showBackendTerminal: prefs.visible,
    setShowBackendTerminal: setVisible,
    toggleBackendTerminal: toggleVisible,
    setBackendTerminalHeight: setHeight,
  };
}
