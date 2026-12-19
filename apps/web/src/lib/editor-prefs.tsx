"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

export type EditorThemePreset =
  | "auto"
  | "vscode-dark"
  | "one-dark"
  | "dracula"
  | "nord"
  | "github-dark"
  | "github-light"
  | "solarized-light"
  | "tokyo-night"
  | "tokyo-night-storm"
  | "catppuccin-mocha"
  | "catppuccin-macchiato"
  | "catppuccin-latte"
  | "gruvbox-dark"
  | "gruvbox-light"
  | "monokai"
  | "solarized-dark"
  | "palenight"
  | "ayu-dark"
  | "ayu-mirage"
  | "ayu-light"
  | "night-owl"
  | "synthwave-84"
  | "rose-pine"
  | "rose-pine-moon"
  | "rose-pine-dawn"
  | "kanagawa"
  | "everforest-dark"
  | "everforest-light"
  | "horizon"
  | "cobalt2"
  | "one-light"
  | "custom";

export type CustomThemeColors = {
  dark: boolean;
  bg: string;
  gutterBg: string;
  gutterFg: string;
  fg: string;
  caret: string;
  selection: string;
  activeLine: string;
  keyword: string;
  control: string;
  string: string;
  number: string;
  comment: string;
  fn: string;
  type: string;
  variable: string;
  property: string;
  tag: string;
  operator: string;
  regexp: string;
  link: string;
  invalid: string;
};

export const DEFAULT_CUSTOM_THEME_COLORS: CustomThemeColors = {
  dark: true,
  bg: "#161822",
  gutterBg: "#13151e",
  gutterFg: "#5c6378",
  fg: "#dde2f0",
  caret: "#7aa2f7",
  selection: "#33467c",
  activeLine: "#232738",
  keyword: "#bb9af7",
  control: "#f7768e",
  string: "#9ece6a",
  number: "#ff9e64",
  comment: "#636d83",
  fn: "#7aa2f7",
  type: "#2ac3de",
  variable: "#dde2f0",
  property: "#73daca",
  tag: "#f7768e",
  operator: "#89ddff",
  regexp: "#e0af68",
  link: "#7dcfff",
  invalid: "#ff5370",
};

export const CUSTOM_COLOR_KEYS: ReadonlyArray<Exclude<keyof CustomThemeColors, "dark">> = [
  "bg",
  "gutterBg",
  "gutterFg",
  "fg",
  "caret",
  "selection",
  "activeLine",
  "keyword",
  "control",
  "string",
  "number",
  "comment",
  "fn",
  "type",
  "variable",
  "property",
  "tag",
  "operator",
  "regexp",
  "link",
  "invalid",
];

export type EditorBackgroundMode = "theme" | "glass" | "solid" | "gradient" | "image";

export type EditorGradientPreset = "midnight" | "aurora" | "ocean" | "sunset" | "forest";

export type EditorAnimationLevel =
  "off" | "smooth-fast" | "medium" | "high" | "ultra" | "unlimited";

export type EditorFontFamily = "system" | "jetbrains" | "fira" | "cascadia" | "consolas";

export type EditorAutoSaveMode = "off" | "delay";

export type EditorPrefs = {
  themePreset: EditorThemePreset;
  customColors: CustomThemeColors;
  backgroundMode: EditorBackgroundMode;
  backgroundColor: string;
  backgroundGradient: EditorGradientPreset;
  backgroundImage: string;
  backgroundOpacity: number;
  backgroundBlur: number;
  animationLevel: EditorAnimationLevel;
  fontSize: number;
  lineHeight: number;
  fontFamily: EditorFontFamily;
  tabSize: 2 | 4 | 8;
  insertSpaces: boolean;
  wordWrap: boolean;
  lineNumbers: boolean;
  foldGutter: boolean;
  highlightActiveLine: boolean;
  bracketMatching: boolean;
  autoCloseBrackets: boolean;
  showWhitespace: boolean;
  cursorBlink: boolean;
  autoSave: EditorAutoSaveMode;
  autoSaveDelayMs: number;
};

export const EDITOR_PREFS_KEY = "serverui-editor-prefs";
const EVENT = "serverui-editor-prefs";
const MAX_BG_IMAGE_CHARS = 2 * 1024 * 1024;

export const EDITOR_PREF_DEFAULTS: EditorPrefs = {
  themePreset: "auto",
  customColors: { ...DEFAULT_CUSTOM_THEME_COLORS },
  backgroundMode: "theme",
  backgroundColor: "#14161b",
  backgroundGradient: "midnight",
  backgroundImage: "",
  backgroundOpacity: 94,
  backgroundBlur: 12,
  animationLevel: "medium",
  fontSize: 13,
  lineHeight: 1.6,
  fontFamily: "system",
  tabSize: 4,
  insertSpaces: true,
  wordWrap: false,
  lineNumbers: true,
  foldGutter: true,
  highlightActiveLine: true,
  bracketMatching: true,
  autoCloseBrackets: true,
  showWhitespace: false,
  cursorBlink: true,
  autoSave: "off",
  autoSaveDelayMs: 1500,
};

export const EDITOR_THEME_PRESETS: ReadonlyArray<{
  id: EditorThemePreset;
  label: string;
  mode: "auto" | "dark" | "light";
  swatch: [string, string, string];
}> = [
  {
    id: "auto",
    label: "Auto (Follow App)",
    mode: "auto",
    swatch: ["#1e1e1e", "#0a84ff", "#e8e8ed"],
  },
  { id: "vscode-dark", label: "Dark+", mode: "dark", swatch: ["#1e1e1e", "#569cd6", "#ce9178"] },
  { id: "one-dark", label: "One Dark", mode: "dark", swatch: ["#282c34", "#61afef", "#98c379"] },
  { id: "dracula", label: "Dracula", mode: "dark", swatch: ["#282a36", "#bd93f9", "#50fa7b"] },
  { id: "nord", label: "Nord", mode: "dark", swatch: ["#2e3440", "#88c0d0", "#a3be8c"] },
  {
    id: "github-dark",
    label: "GitHub Dark",
    mode: "dark",
    swatch: ["#0d1117", "#79c0ff", "#a5d6ff"],
  },
  {
    id: "tokyo-night",
    label: "Tokyo Night",
    mode: "dark",
    swatch: ["#1a1b26", "#7aa2f7", "#9ece6a"],
  },
  {
    id: "tokyo-night-storm",
    label: "Tokyo Night Storm",
    mode: "dark",
    swatch: ["#24283b", "#7dcfff", "#bb9af7"],
  },
  {
    id: "catppuccin-mocha",
    label: "Catppuccin Mocha",
    mode: "dark",
    swatch: ["#1e1e2e", "#cba6f7", "#a6e3a1"],
  },
  {
    id: "catppuccin-macchiato",
    label: "Catppuccin Macchiato",
    mode: "dark",
    swatch: ["#24273a", "#8aadf4", "#f5a97f"],
  },
  {
    id: "gruvbox-dark",
    label: "Gruvbox Dark",
    mode: "dark",
    swatch: ["#282828", "#fb4934", "#b8bb26"],
  },
  { id: "monokai", label: "Monokai Pro", mode: "dark", swatch: ["#2d2a2e", "#ff6188", "#ffd866"] },
  {
    id: "solarized-dark",
    label: "Solarized Dark",
    mode: "dark",
    swatch: ["#002b36", "#268bd2", "#2aa198"],
  },
  {
    id: "palenight",
    label: "Material Palenight",
    mode: "dark",
    swatch: ["#292d3e", "#c792ea", "#c3e88d"],
  },
  { id: "ayu-dark", label: "Ayu Dark", mode: "dark", swatch: ["#0d1017", "#ffb454", "#aad94c"] },
  { id: "ayu-mirage", label: "Ayu Mirage", mode: "dark", swatch: ["#1f2430", "#ffcc66", "#5ccfe6"] },
  { id: "night-owl", label: "Night Owl", mode: "dark", swatch: ["#011627", "#c792ea", "#ecc48d"] },
  {
    id: "synthwave-84",
    label: "SynthWave '84",
    mode: "dark",
    swatch: ["#262335", "#ff7edb", "#36f9f6"],
  },
  { id: "rose-pine", label: "Rosé Pine", mode: "dark", swatch: ["#191724", "#eb6f92", "#9ccfd8"] },
  {
    id: "rose-pine-moon",
    label: "Rosé Pine Moon",
    mode: "dark",
    swatch: ["#232136", "#ea9a97", "#c4a7e7"],
  },
  {
    id: "kanagawa",
    label: "Kanagawa Wave",
    mode: "dark",
    swatch: ["#1f1f28", "#957fb8", "#98bb6c"],
  },
  {
    id: "everforest-dark",
    label: "Everforest Dark",
    mode: "dark",
    swatch: ["#2d353b", "#e67e80", "#a7c080"],
  },
  { id: "horizon", label: "Horizon Dark", mode: "dark", swatch: ["#1c1e26", "#e95678", "#25b0bc"] },
  { id: "cobalt2", label: "Cobalt2", mode: "dark", swatch: ["#193549", "#ffc600", "#3ad900"] },
  {
    id: "github-light",
    label: "GitHub Light",
    mode: "light",
    swatch: ["#ffffff", "#0550ae", "#0a3069"],
  },
  {
    id: "solarized-light",
    label: "Solarized Light",
    mode: "light",
    swatch: ["#fdf6e3", "#268bd2", "#2aa198"],
  },
  {
    id: "catppuccin-latte",
    label: "Catppuccin Latte",
    mode: "light",
    swatch: ["#eff1f5", "#8839ef", "#40a02b"],
  },
  {
    id: "gruvbox-light",
    label: "Gruvbox Light",
    mode: "light",
    swatch: ["#fbf1c7", "#9d0006", "#79740e"],
  },
  {
    id: "ayu-light",
    label: "Ayu Light",
    mode: "light",
    swatch: ["#fcfcfc", "#fa8d3e", "#86b300"],
  },
  {
    id: "rose-pine-dawn",
    label: "Rosé Pine Dawn",
    mode: "light",
    swatch: ["#faf4ed", "#b4637a", "#56949f"],
  },
  {
    id: "everforest-light",
    label: "Everforest Light",
    mode: "light",
    swatch: ["#fdf6e3", "#f85552", "#8da101"],
  },
  {
    id: "one-light",
    label: "One Light",
    mode: "light",
    swatch: ["#fafafa", "#a626a4", "#50a14f"],
  },
  {
    id: "custom",
    label: "Custom Colors",
    mode: "auto",
    swatch: ["#161822", "#7aa2f7", "#9ece6a"],
  },
];

export const EDITOR_GRADIENTS: Record<EditorGradientPreset, { label: string; css: string }> = {
  midnight: {
    label: "Midnight",
    css: "radial-gradient(circle at 18% 12%, rgba(99, 102, 241, 0.34), transparent 46%), radial-gradient(circle at 86% 84%, rgba(14, 165, 233, 0.28), transparent 44%), linear-gradient(145deg, #0d111a 0%, #161b28 55%, #0e131f 100%)",
  },
  aurora: {
    label: "Aurora",
    css: "radial-gradient(circle at 15% 20%, rgba(168, 85, 247, 0.34), transparent 45%), radial-gradient(circle at 82% 24%, rgba(45, 212, 191, 0.24), transparent 42%), linear-gradient(155deg, #110d1f 0%, #17162b 60%, #0d1a24 100%)",
  },
  ocean: {
    label: "Ocean",
    css: "radial-gradient(circle at 20% 80%, rgba(14, 116, 144, 0.35), transparent 50%), radial-gradient(circle at 80% 18%, rgba(56, 189, 248, 0.24), transparent 44%), linear-gradient(160deg, #08131d 0%, #0e2030 58%, #0a1724 100%)",
  },
  sunset: {
    label: "Sunset",
    css: "radial-gradient(circle at 22% 18%, rgba(251, 146, 60, 0.28), transparent 46%), radial-gradient(circle at 80% 78%, rgba(244, 63, 94, 0.26), transparent 44%), linear-gradient(150deg, #1c1218 0%, #241521 55%, #16121b 100%)",
  },
  forest: {
    label: "Forest",
    css: "radial-gradient(circle at 16% 24%, rgba(16, 185, 129, 0.25), transparent 48%), radial-gradient(circle at 84% 80%, rgba(34, 197, 94, 0.16), transparent 46%), linear-gradient(155deg, #0b1613 0%, #10201a 56%, #0b1412 100%)",
  },
};

export const EDITOR_FONT_STACKS: Record<EditorFontFamily, { label: string; css: string }> = {
  system: {
    label: "System Mono",
    css: "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)",
  },
  jetbrains: {
    label: "JetBrains Mono",
    css: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  },
  fira: {
    label: "Fira Code",
    css: '"Fira Code", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  },
  cascadia: {
    label: "Cascadia Code",
    css: '"Cascadia Code", "Cascadia Mono", ui-monospace, Consolas, monospace',
  },
  consolas: {
    label: "Consolas / Menlo",
    css: "Consolas, Menlo, Monaco, ui-monospace, monospace",
  },
};

export type AnimationTierSpec = {
  id: EditorAnimationLevel;
  label: string;
  targetFps: number | null; // null = unlimited (native display Hz)
  durationMs: number;
  fastMs: number;
  description: string;
};

export const ANIMATION_TIERS: ReadonlyArray<AnimationTierSpec> = [
  {
    id: "off",
    label: "No Animation",
    targetFps: 0,
    durationMs: 0,
    fastMs: 0,
    description: "Zero transitions, instant response",
  },
  {
    id: "smooth-fast",
    label: "Smooth Fast",
    targetFps: 30,
    durationMs: 120,
    fastMs: 80,
    description: "30 fps cap, crisp & battery-friendly",
  },
  {
    id: "medium",
    label: "Medium",
    targetFps: 60,
    durationMs: 160,
    fastMs: 110,
    description: "60 fps cap, balanced smoothness",
  },
  {
    id: "high",
    label: "High",
    targetFps: 90,
    durationMs: 190,
    fastMs: 130,
    description: "90 fps cap, fluid UI & panels",
  },
  {
    id: "ultra",
    label: "Ultra",
    targetFps: 144,
    durationMs: 210,
    fastMs: 140,
    description: "144 fps cap, high-refresh monitors",
  },
  {
    id: "unlimited",
    label: "Unlimited",
    targetFps: null,
    durationMs: 220,
    fastMs: 145,
    description: "Dynamic — matches display max Hz",
  },
];

export function getAnimationTier(level: EditorAnimationLevel): AnimationTierSpec {
  return ANIMATION_TIERS.find((tier) => tier.id === level) ?? ANIMATION_TIERS[2];
}

export function resolveEffectiveFps(level: EditorAnimationLevel, detectedHz: number): number {
  const tier = getAnimationTier(level);
  if (tier.targetFps === 0) return 0;
  const maxHz = Math.max(30, Math.round(detectedHz || 60));
  if (tier.targetFps === null) return maxHz;
  return Math.min(tier.targetFps, maxHz);
}

/**
 * Throttles a JS animation callback to the target FPS (0 = run immediately once, null = native rAF).
 */
export function createFramePacer(targetFps: number | null) {
  let lastRun = 0;
  const minInterval = targetFps && targetFps > 0 ? 1000 / targetFps : 0;
  return {
    shouldRender(now: number): boolean {
      if (targetFps === 0) return true;
      if (minInterval === 0 || now - lastRun >= minInterval - 0.5) {
        lastRun = now;
        return true;
      }
      return false;
    },
    reset() {
      lastRun = 0;
    },
  };
}

/** CSS variables applied to the editor root so panels, tabs, and overlays follow the selected tier. */
export function animationStyleVars(
  level: EditorAnimationLevel,
  detectedHz: number,
): React.CSSProperties {
  const tier = getAnimationTier(level);
  const fps = resolveEffectiveFps(level, detectedHz);
  return {
    ["--editor-anim-duration" as string]: `${tier.durationMs}ms`,
    ["--editor-anim-fast" as string]: `${tier.fastMs}ms`,
    ["--editor-anim-enabled" as string]: tier.id === "off" ? "0" : "1",
    ["--editor-target-fps" as string]: `${fps}`,
  };
}

const STANDARD_REFRESH_RATES = [30, 50, 60, 75, 90, 100, 120, 144, 165, 180, 240, 360];

export function snapRefreshRate(rawHz: number): number {
  if (!Number.isFinite(rawHz) || rawHz <= 0) return 60;
  let closest = 60;
  let bestDiff = Infinity;
  for (const rate of STANDARD_REFRESH_RATES) {
    const diff = Math.abs(rawHz - rate);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = rate;
    }
  }
  return bestDiff <= 10 ? closest : Math.round(rawHz);
}

/** Dynamically samples the active display's refresh rate via requestAnimationFrame frame deltas. */
export function probeDisplayRefreshRate(samples = 24): Promise<number> {
  if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
    return Promise.resolve(60);
  }
  return new Promise((resolve) => {
    const deltas: number[] = [];
    let last = 0;
    let rafId = 0;
    const timeout = window.setTimeout(() => {
      if (rafId) window.cancelAnimationFrame(rafId);
      resolve(60);
    }, 1200);

    function step(now: number) {
      if (last > 0) {
        const dt = now - last;
        if (dt > 1 && dt < 100) deltas.push(dt);
      }
      last = now;
      if (deltas.length >= samples) {
        window.clearTimeout(timeout);
        deltas.sort((a, b) => a - b);
        const median = deltas[Math.floor(deltas.length / 2)] || 16.67;
        resolve(snapRefreshRate(1000 / median));
        return;
      }
      rafId = window.requestAnimationFrame(step);
    }

    rafId = window.requestAnimationFrame(step);
  });
}

export function useDisplayRefreshRate() {
  const [detectedHz, setDetectedHz] = useState(60);
  const [detecting, setDetecting] = useState(false);

  const detect = useCallback(() => {
    setDetecting(true);
    void probeDisplayRefreshRate().then((hz) => {
      setDetectedHz(hz);
      setDetecting(false);
    });
  }, []);

  useEffect(() => {
    let active = true;
    void probeDisplayRefreshRate().then((hz) => {
      if (active) setDetectedHz(hz);
    });

    const onChange = () => {
      if (document.visibilityState === "hidden") return;
      void probeDisplayRefreshRate(16).then((hz) => {
        if (active) setDetectedHz(hz);
      });
    };

    window.addEventListener("resize", onChange);
    document.addEventListener("visibilitychange", onChange);
    return () => {
      active = false;
      window.removeEventListener("resize", onChange);
      document.removeEventListener("visibilitychange", onChange);
    };
  }, []);

  return { detectedHz, detecting, redetect: detect };
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

const VALID_THEME_PRESETS = new Set<EditorThemePreset>(EDITOR_THEME_PRESETS.map((p) => p.id));
const VALID_BG_MODES = new Set<EditorBackgroundMode>([
  "theme",
  "glass",
  "solid",
  "gradient",
  "image",
]);
const VALID_GRADIENTS = new Set<EditorGradientPreset>(
  Object.keys(EDITOR_GRADIENTS) as EditorGradientPreset[],
);
const VALID_ANIMATION = new Set<EditorAnimationLevel>(ANIMATION_TIERS.map((t) => t.id));
const VALID_FONTS = new Set<EditorFontFamily>(
  Object.keys(EDITOR_FONT_STACKS) as EditorFontFamily[],
);

const HEX_COLOR_RE = /^#[\da-f]{6}$/i;

export function parseCustomThemeColors(value: unknown): CustomThemeColors {
  const next: CustomThemeColors = { ...DEFAULT_CUSTOM_THEME_COLORS };
  if (!value || typeof value !== "object") return next;
  const input = value as Record<string, unknown>;
  if (typeof input.dark === "boolean") {
    next.dark = input.dark;
  }
  for (const key of CUSTOM_COLOR_KEYS) {
    const rawColor = input[key];
    if (typeof rawColor === "string" && HEX_COLOR_RE.test(rawColor)) {
      next[key] = rawColor.toLowerCase();
    }
  }
  return next;
}

export function parseEditorPrefs(raw: string): EditorPrefs {
  const next: EditorPrefs = {
    ...EDITOR_PREF_DEFAULTS,
    customColors: { ...DEFAULT_CUSTOM_THEME_COLORS },
  };
  if (!raw) return next;
  try {
    const parsed = JSON.parse(raw) as Partial<EditorPrefs>;
    if (parsed.themePreset && VALID_THEME_PRESETS.has(parsed.themePreset)) {
      next.themePreset = parsed.themePreset;
    }
    if (parsed.customColors) {
      next.customColors = parseCustomThemeColors(parsed.customColors);
    }
    if (parsed.backgroundMode && VALID_BG_MODES.has(parsed.backgroundMode)) {
      next.backgroundMode = parsed.backgroundMode;
    }
    if (
      typeof parsed.backgroundColor === "string" &&
      HEX_COLOR_RE.test(parsed.backgroundColor)
    ) {
      next.backgroundColor = parsed.backgroundColor;
    }
    if (parsed.backgroundGradient && VALID_GRADIENTS.has(parsed.backgroundGradient)) {
      next.backgroundGradient = parsed.backgroundGradient;
    }
    if (
      typeof parsed.backgroundImage === "string" &&
      parsed.backgroundImage.length <= MAX_BG_IMAGE_CHARS &&
      (parsed.backgroundImage === "" || parsed.backgroundImage.startsWith("data:image/"))
    ) {
      next.backgroundImage = parsed.backgroundImage;
    }
    next.backgroundOpacity = clamp(
      parsed.backgroundOpacity,
      25,
      100,
      EDITOR_PREF_DEFAULTS.backgroundOpacity,
    );
    next.backgroundBlur = clamp(parsed.backgroundBlur, 0, 32, EDITOR_PREF_DEFAULTS.backgroundBlur);
    if (parsed.animationLevel && VALID_ANIMATION.has(parsed.animationLevel)) {
      next.animationLevel = parsed.animationLevel;
    }
    next.fontSize = clamp(parsed.fontSize, 11, 24, EDITOR_PREF_DEFAULTS.fontSize);
    next.lineHeight = clamp(parsed.lineHeight, 1.2, 2.0, EDITOR_PREF_DEFAULTS.lineHeight);
    if (parsed.fontFamily && VALID_FONTS.has(parsed.fontFamily)) {
      next.fontFamily = parsed.fontFamily;
    }
    if (parsed.tabSize === 2 || parsed.tabSize === 4 || parsed.tabSize === 8) {
      next.tabSize = parsed.tabSize;
    }
    for (const key of [
      "insertSpaces",
      "wordWrap",
      "lineNumbers",
      "foldGutter",
      "highlightActiveLine",
      "bracketMatching",
      "autoCloseBrackets",
      "showWhitespace",
      "cursorBlink",
    ] as const) {
      if (typeof parsed[key] === "boolean") next[key] = parsed[key];
    }
    if (parsed.autoSave === "off" || parsed.autoSave === "delay") {
      next.autoSave = parsed.autoSave;
    }
    next.autoSaveDelayMs = clamp(
      parsed.autoSaveDelayMs,
      500,
      5000,
      EDITOR_PREF_DEFAULTS.autoSaveDelayMs,
    );
  } catch {
    return EDITOR_PREF_DEFAULTS;
  }
  return next;
}

function readRaw(): string {
  try {
    return localStorage.getItem(EDITOR_PREFS_KEY) || "";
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

export function saveEditorPrefs(next: EditorPrefs): void {
  try {
    localStorage.setItem(EDITOR_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode failures.
  }
  emit();
}

export function useEditorPrefs() {
  const raw = useSyncExternalStore(subscribe, readRaw, () => "");
  const prefs = useMemo(() => parseEditorPrefs(raw), [raw]);

  const updatePrefs = useCallback((patch: Partial<EditorPrefs>) => {
    const current = parseEditorPrefs(readRaw());
    saveEditorPrefs({ ...current, ...patch });
  }, []);

  const resetPrefs = useCallback(() => {
    saveEditorPrefs(EDITOR_PREF_DEFAULTS);
  }, []);

  return { prefs, updatePrefs, resetPrefs };
}

/** Computes background layer CSS for the editor container (supports glass, solid, gradient, local image + blur). */
export function buildEditorBackgroundStyle(prefs: EditorPrefs): {
  layerStyle: React.CSSProperties;
  overlayStyle: React.CSSProperties;
  translucentEditor: boolean;
} {
  const blurPx = prefs.backgroundBlur;
  const opacity = Math.max(0.25, Math.min(1, prefs.backgroundOpacity / 100));
  const hex = prefs.backgroundColor;
  const r = parseInt(hex.slice(1, 3), 16) || 20;
  const g = parseInt(hex.slice(3, 5), 16) || 22;
  const b = parseInt(hex.slice(5, 7), 16) || 27;

  if (prefs.backgroundMode === "theme") {
    return {
      layerStyle: {},
      overlayStyle: {},
      translucentEditor: false,
    };
  }

  if (prefs.backgroundMode === "glass") {
    return {
      layerStyle: {
        backgroundColor: `rgba(${r}, ${g}, ${b}, ${opacity * 0.72})`,
        backdropFilter: blurPx > 0 ? `blur(${blurPx}px) saturate(140%)` : undefined,
        WebkitBackdropFilter: blurPx > 0 ? `blur(${blurPx}px) saturate(140%)` : undefined,
      },
      overlayStyle: {},
      translucentEditor: true,
    };
  }

  if (prefs.backgroundMode === "solid") {
    return {
      layerStyle: {
        backgroundColor: `rgba(${r}, ${g}, ${b}, ${opacity})`,
        backdropFilter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
        WebkitBackdropFilter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
      },
      overlayStyle: {},
      translucentEditor: true,
    };
  }

  if (prefs.backgroundMode === "gradient") {
    const grad = EDITOR_GRADIENTS[prefs.backgroundGradient] ?? EDITOR_GRADIENTS.midnight;
    return {
      layerStyle: {
        backgroundImage: grad.css,
      },
      overlayStyle: {
        backgroundColor: `rgba(8, 10, 14, ${Math.max(0, 1 - opacity) * 0.45})`,
        backdropFilter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
        WebkitBackdropFilter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
      },
      translucentEditor: true,
    };
  }

  // Image mode (local data URL).
  return {
    layerStyle: prefs.backgroundImage
      ? {
          backgroundImage: `url("${prefs.backgroundImage}")`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }
      : {
          backgroundImage: EDITOR_GRADIENTS.midnight.css,
        },
    overlayStyle: {
      backgroundColor: `rgba(${r}, ${g}, ${b}, ${opacity})`,
      backdropFilter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
      WebkitBackdropFilter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
    },
    translucentEditor: true,
  };
}
