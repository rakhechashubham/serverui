"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  Gauge,
  ImagePlus,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  X,
} from "lucide-react";
import {
  ANIMATION_TIERS,
  DEFAULT_CUSTOM_THEME_COLORS,
  EDITOR_FONT_STACKS,
  EDITOR_GRADIENTS,
  EDITOR_THEME_PRESETS,
  resolveEffectiveFps,
  type CustomThemeColors,
  type EditorBackgroundMode,
  type EditorFontFamily,
  type EditorGradientPreset,
  type EditorPrefs,
} from "@/src/lib/editor-prefs";
import {
  paletteToHexColors,
  resolveEditorPalette,
  type EditorAppearance,
  type EditorThemeMode,
} from "@/src/components/apps/editor/editor-theme";

type Section = "theme" | "colors" | "motion" | "editor" | "autosave";
type ThemeFilter = "all" | "dark" | "light";

type ColorField = {
  key: Exclude<keyof CustomThemeColors, "dark">;
  label: string;
};

const SURFACE_COLOR_FIELDS: ReadonlyArray<ColorField> = [
  { key: "bg", label: "Background" },
  { key: "gutterBg", label: "Gutter BG" },
  { key: "gutterFg", label: "Line Numbers" },
  { key: "fg", label: "Text" },
  { key: "caret", label: "Cursor / Caret" },
  { key: "selection", label: "Selection" },
  { key: "activeLine", label: "Active Line" },
];

const SYNTAX_COLOR_FIELDS: ReadonlyArray<ColorField> = [
  { key: "keyword", label: "Keywords" },
  { key: "control", label: "Control Flow" },
  { key: "string", label: "Strings" },
  { key: "number", label: "Numbers & Bool" },
  { key: "comment", label: "Comments" },
  { key: "fn", label: "Functions" },
  { key: "type", label: "Types & Classes" },
  { key: "variable", label: "Variables" },
  { key: "property", label: "Properties" },
  { key: "tag", label: "HTML / JSX Tags" },
  { key: "operator", label: "Operators" },
  { key: "regexp", label: "Regex / Escape" },
  { key: "link", label: "Links & URLs" },
  { key: "invalid", label: "Errors / Invalid" },
];

export function EditorSettingsPanel({
  open,
  prefs,
  detectedHz,
  detectingHz,
  themeMode = "dark",
  appearance = "macos",
  onRedetectHz,
  onUpdate,
  onReset,
  onClose,
}: {
  open: boolean;
  prefs: EditorPrefs;
  detectedHz: number;
  detectingHz: boolean;
  themeMode?: EditorThemeMode;
  appearance?: EditorAppearance;
  onRedetectHz: () => void;
  onUpdate: (patch: Partial<EditorPrefs>) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const [section, setSection] = useState<Section>("theme");
  const [themeFilter, setThemeFilter] = useState<ThemeFilter>("all");
  const [themeQuery, setThemeQuery] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredPresets = useMemo(() => {
    const q = themeQuery.trim().toLowerCase();
    return EDITOR_THEME_PRESETS.filter((preset) => {
      if (themeFilter !== "all" && preset.mode !== themeFilter && preset.mode !== "auto") {
        return false;
      }
      if (q && !preset.label.toLowerCase().includes(q) && !preset.id.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [themeFilter, themeQuery]);

  if (!open) return null;

  const effectiveFps = resolveEffectiveFps(prefs.animationLevel, detectedHz);
  const previewPalette = resolveEditorPalette(
    themeMode,
    appearance === "aura",
    prefs.themePreset,
    prefs.customColors,
  );
  const builtInCount = EDITOR_THEME_PRESETS.filter(
    (p) => p.id !== "auto" && p.id !== "custom",
  ).length;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }

  function updateCustomColor(key: Exclude<keyof CustomThemeColors, "dark">, value: string) {
    const base =
      prefs.themePreset === "custom"
        ? prefs.customColors
        : paletteToHexColors(prefs.themePreset, prefs.customColors);
    onUpdate({
      themePreset: "custom",
      customColors: { ...base, [key]: value },
    });
  }

  function handleLoadFromCurrentTheme() {
    onUpdate({
      themePreset: "custom",
      customColors: paletteToHexColors(prefs.themePreset, prefs.customColors),
    });
  }

  function handleImageUpload(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setUploadError("Please choose an image file.");
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      setUploadError("Image must be under 1.5 MB for local storage.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setUploadError(null);
        onUpdate({ backgroundMode: "image", backgroundImage: reader.result });
      }
    };
    reader.onerror = () => setUploadError("Could not read image file.");
    reader.readAsDataURL(file);
  }

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Editor Settings"
        className="sui-menu flex h-[min(600px,92%)] w-full max-w-[720px] flex-col overflow-hidden rounded-2xl border sui-hairline shadow-2xl"
      >
        {/* Header */}
        <div className="flex h-12 shrink-0 items-center justify-between border-b sui-hairline px-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal aria-hidden className="size-4 text-sky-400" />
            <h3 className="text-[14px] font-semibold text-white">Editor Settings</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md bg-white/8 px-2.5 py-1 text-[11.5px] text-white/75 hover:bg-white/14 hover:text-white"
              onClick={onReset}
            >
              <RotateCcw aria-hidden className="size-3" />
              Reset
            </button>
            <button
              type="button"
              aria-label="Close editor settings"
              className="flex size-7 items-center justify-center rounded-md text-white/60 hover:bg-white/12 hover:text-white"
              onClick={onClose}
            >
              <X aria-hidden className="size-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* Left Navigation */}
          <nav
            aria-label="Editor setting categories"
            className="flex w-[164px] shrink-0 flex-col gap-1 border-r sui-hairline bg-black/15 p-2 text-[12.5px]"
          >
            <NavTab
              active={section === "theme"}
              icon={<Palette aria-hidden className="size-3.5" />}
              label="Theme & BG"
              onClick={() => setSection("theme")}
            />
            <NavTab
              active={section === "colors"}
              icon={<Sparkles aria-hidden className="size-3.5" />}
              label="Custom Colors"
              onClick={() => setSection("colors")}
            />
            <NavTab
              active={section === "motion"}
              icon={<Gauge aria-hidden className="size-3.5" />}
              label="Motion & FPS"
              onClick={() => setSection("motion")}
            />
            <NavTab
              active={section === "editor"}
              icon={<Type aria-hidden className="size-3.5" />}
              label="Typography"
              onClick={() => setSection("editor")}
            />
            <NavTab
              active={section === "autosave"}
              icon={<SlidersHorizontal aria-hidden className="size-3.5" />}
              label="Auto-Save"
              onClick={() => setSection("autosave")}
            />
          </nav>

          {/* Content */}
          <div className="min-h-0 flex-1 overflow-y-auto p-4 text-[12.5px] text-white/85">
            {section === "theme" ? (
              <div className="space-y-5">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-[12px] font-semibold uppercase tracking-wide text-white/50">
                      Syntax Theme ({builtInCount} presets + Custom)
                    </h4>
                    <button
                      type="button"
                      onClick={() => setSection("colors")}
                      className="inline-flex items-center gap-1 rounded-md border border-sky-400/30 bg-sky-500/12 px-2 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20"
                    >
                      <Sparkles aria-hidden className="size-3" />
                      Customize Colors
                    </button>
                  </div>

                  {/* Filter & Search */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search
                        aria-hidden
                        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-white/40"
                      />
                      <input
                        type="search"
                        aria-label="Search themes"
                        placeholder="Search themes…"
                        value={themeQuery}
                        onChange={(event) => setThemeQuery(event.target.value)}
                        className="w-full rounded-md border border-white/12 bg-black/25 py-1.5 pr-2.5 pl-8 text-[12px] text-white placeholder:text-white/35 outline-none focus:border-sky-400"
                      />
                    </div>
                    <div className="flex shrink-0 rounded-md border border-white/10 bg-black/25 p-0.5 text-[11px]">
                      {(["all", "dark", "light"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={themeFilter === mode}
                          onClick={() => setThemeFilter(mode)}
                          className={`rounded px-2 py-1 capitalize ${
                            themeFilter === mode
                              ? "bg-white/15 font-medium text-white"
                              : "text-white/55 hover:text-white/85"
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid max-h-[260px] grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                    {filteredPresets.map((preset) => {
                      const active = prefs.themePreset === preset.id;
                      const swatch =
                        preset.id === "custom"
                          ? [
                              prefs.customColors.bg,
                              prefs.customColors.keyword,
                              prefs.customColors.string,
                            ]
                          : preset.swatch;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => onUpdate({ themePreset: preset.id })}
                          className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                            active
                              ? "border-sky-400 bg-sky-500/15 text-white"
                              : "border-white/10 bg-white/4 text-white/75 hover:bg-white/10"
                          }`}
                        >
                          <span className="flex shrink-0 overflow-hidden rounded border border-white/15">
                            {swatch.map((color, idx) => (
                              <span
                                key={idx}
                                className="h-4 w-2.5"
                                style={{ backgroundColor: color }}
                              />
                            ))}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-medium">
                            {preset.label}
                          </span>
                          {preset.mode !== "auto" ? (
                            <span className="shrink-0 rounded bg-white/8 px-1 py-0.5 text-[9.5px] uppercase text-white/45">
                              {preset.mode}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                    {filteredPresets.length === 0 ? (
                      <p className="col-span-2 py-4 text-center text-[12px] text-white/45">
                        No themes match “{themeQuery}”.
                      </p>
                    ) : null}
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-white/50">
                    Background Mode
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: "theme", label: "Theme Default" },
                        { id: "glass", label: "Glass" },
                        { id: "solid", label: "Solid Tint" },
                        { id: "gradient", label: "Gradient" },
                        { id: "image", label: "Custom Image" },
                      ] as ReadonlyArray<{ id: EditorBackgroundMode; label: string }>
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        aria-pressed={prefs.backgroundMode === mode.id}
                        onClick={() => onUpdate({ backgroundMode: mode.id })}
                        className={`rounded-md border px-2.5 py-1 text-[12px] ${
                          prefs.backgroundMode === mode.id
                            ? "border-sky-400 bg-sky-500/20 text-white"
                            : "border-white/10 bg-white/4 text-white/70 hover:bg-white/10"
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {prefs.backgroundMode === "gradient" ? (
                  <div>
                    <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-white/50">
                      Gradient Preset
                    </h4>
                    <div className="grid grid-cols-5 gap-2">
                      {(Object.keys(EDITOR_GRADIENTS) as EditorGradientPreset[]).map((key) => {
                        const grad = EDITOR_GRADIENTS[key];
                        const active = prefs.backgroundGradient === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            aria-label={grad.label}
                            aria-pressed={active}
                            onClick={() => onUpdate({ backgroundGradient: key })}
                            className={`flex flex-col items-center gap-1 rounded-lg border p-1 ${
                              active ? "border-sky-400" : "border-white/10 hover:border-white/30"
                            }`}
                          >
                            <span
                              className="h-7 w-full rounded"
                              style={{ backgroundImage: grad.css }}
                            />
                            <span className="text-[10px] text-white/70">{grad.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {prefs.backgroundMode === "solid" ||
                prefs.backgroundMode === "glass" ||
                prefs.backgroundMode === "image" ? (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-white/75">Tint color</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label="Background tint color"
                        value={prefs.backgroundColor}
                        onChange={(event) => onUpdate({ backgroundColor: event.target.value })}
                        className="h-7 w-10 cursor-pointer rounded border border-white/15 bg-transparent"
                      />
                      <span className="font-mono text-[11px] text-white/60">
                        {prefs.backgroundColor}
                      </span>
                    </div>
                  </div>
                ) : null}

                {prefs.backgroundMode === "image" ? (
                  <div className="space-y-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(event) => {
                        handleImageUpload(event.target.files?.[0]);
                        event.target.value = "";
                      }}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-3 py-1.5 text-[12px] text-white hover:bg-white/16"
                      >
                        <ImagePlus aria-hidden className="size-3.5" />
                        Upload local image
                      </button>
                      {prefs.backgroundImage ? (
                        <button
                          type="button"
                          onClick={() => onUpdate({ backgroundImage: "" })}
                          className="inline-flex items-center gap-1 rounded-md bg-red-500/15 px-2.5 py-1.5 text-[12px] text-red-200 hover:bg-red-500/25"
                        >
                          <Trash2 aria-hidden className="size-3.5" />
                          Clear
                        </button>
                      ) : null}
                    </div>
                    {uploadError ? (
                      <p role="alert" className="text-[11.5px] text-red-300">
                        {uploadError}
                      </p>
                    ) : (
                      <p className="text-[11px] text-white/45">
                        Stored locally in browser/desktop storage (max 1.5 MB). Works offline.
                      </p>
                    )}
                  </div>
                ) : null}

                {prefs.backgroundMode !== "theme" ? (
                  <div className="space-y-3 border-t sui-hairline pt-3">
                    <SliderRow
                      label="Background opacity"
                      value={prefs.backgroundOpacity}
                      min={25}
                      max={100}
                      unit="%"
                      onChange={(value) => onUpdate({ backgroundOpacity: value })}
                    />
                    <SliderRow
                      label="Blur strength"
                      value={prefs.backgroundBlur}
                      min={0}
                      max={32}
                      unit="px"
                      onChange={(value) => onUpdate({ backgroundBlur: value })}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            {section === "colors" ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-[12.5px] font-semibold text-white">
                      Custom Theme, Background & Syntax
                    </h4>
                    <p className="text-[11px] text-white/50">
                      Editing any color switches the active theme to{" "}
                      <span className="font-medium text-sky-300">Custom Colors</span>.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleLoadFromCurrentTheme}
                      className="rounded-md bg-white/10 px-2.5 py-1 text-[11px] text-white/85 hover:bg-white/16"
                    >
                      Copy current preset
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdate({
                          themePreset: "custom",
                          customColors: { ...DEFAULT_CUSTOM_THEME_COLORS },
                        })
                      }
                      className="rounded-md bg-white/8 px-2.5 py-1 text-[11px] text-white/65 hover:bg-white/14 hover:text-white"
                    >
                      Reset custom
                    </button>
                  </div>
                </div>

                {/* Live syntax preview */}
                <div
                  className="overflow-hidden rounded-xl border border-white/12 font-mono text-[11.5px] leading-relaxed"
                  style={{
                    backgroundColor: previewPalette.bg,
                    color: previewPalette.fg,
                  }}
                >
                  <div className="flex">
                    <div
                      className="select-none border-r border-white/10 px-2.5 py-2 text-right"
                      style={{
                        backgroundColor: previewPalette.gutterBg,
                        color: previewPalette.gutterFg,
                      }}
                    >
                      <div>1</div>
                      <div>2</div>
                      <div>3</div>
                      <div>4</div>
                    </div>
                    <div className="min-w-0 flex-1 py-2">
                      <div className="px-3">
                        <span style={{ color: previewPalette.comment, fontStyle: "italic" }}>
                          {"// Live theme preview"}
                        </span>
                      </div>
                      <div
                        className="px-3"
                        style={{ backgroundColor: previewPalette.activeLine }}
                      >
                        <span style={{ color: previewPalette.keyword }}>export async function</span>{" "}
                        <span style={{ color: previewPalette.fn }}>deploy</span>
                        <span style={{ color: previewPalette.operator }}>(</span>
                        <span style={{ color: previewPalette.variable }}>cfg</span>
                        <span style={{ color: previewPalette.operator }}>:</span>{" "}
                        <span style={{ color: previewPalette.type }}>Config</span>
                        <span style={{ color: previewPalette.operator }}>)</span>{" "}
                        <span style={{ color: previewPalette.operator }}>{"{"}</span>
                      </div>
                      <div className="px-3">
                        {"  "}
                        <span style={{ color: previewPalette.control }}>return</span>{" "}
                        <span style={{ color: previewPalette.operator }}>{"<"}</span>
                        <span style={{ color: previewPalette.tag }}>Banner</span>{" "}
                        <span style={{ color: previewPalette.property }}>label</span>
                        <span style={{ color: previewPalette.operator }}>=</span>
                        <span style={{ color: previewPalette.string }}>&quot;ok&quot;</span>{" "}
                        <span style={{ color: previewPalette.property }}>retry</span>
                        <span style={{ color: previewPalette.operator }}>={"{"}</span>
                        <span style={{ color: previewPalette.number }}>3</span>
                        <span style={{ color: previewPalette.operator }}>{"}"}</span>{" "}
                        <span style={{ color: previewPalette.operator }}>{"/>"}</span>
                        <span
                          className="ml-0.5 inline-block h-3.5 w-[2px] align-middle"
                          style={{ backgroundColor: previewPalette.caret }}
                        />
                      </div>
                      <div className="px-3">
                        <span
                          className="rounded px-1"
                          style={{ backgroundColor: previewPalette.selection }}
                        >
                          <span style={{ color: previewPalette.regexp }}>/^prod$/</span>
                        </span>{" "}
                        <span
                          style={{
                            color: previewPalette.link,
                            textDecoration: "underline",
                          }}
                        >
                          https://example.dev
                        </span>{" "}
                        <span
                          style={{
                            color: previewPalette.invalid,
                            textDecoration: "underline wavy",
                          }}
                        >
                          err
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Base Mode */}
                <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/4 px-3 py-2">
                  <span className="text-white/80">Base tone</span>
                  <div className="flex gap-1.5">
                    {(
                      [
                        { label: "Dark", dark: true },
                        { label: "Light", dark: false },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        aria-pressed={prefs.customColors.dark === opt.dark}
                        onClick={() =>
                          onUpdate({
                            themePreset: "custom",
                            customColors: { ...prefs.customColors, dark: opt.dark },
                          })
                        }
                        className={`rounded-md border px-2.5 py-1 text-[11.5px] ${
                          prefs.customColors.dark === opt.dark
                            ? "border-sky-400 bg-sky-500/20 text-white"
                            : "border-white/10 bg-white/4 text-white/70 hover:bg-white/10"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <h5 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-white/50">
                    Background & UI Colors
                  </h5>
                  <div className="grid grid-cols-2 gap-2">
                    {SURFACE_COLOR_FIELDS.map((field) => (
                      <ColorPickerRow
                        key={field.key}
                        label={field.label}
                        value={
                          prefs.themePreset === "custom"
                            ? prefs.customColors[field.key]
                            : paletteToHexColors(prefs.themePreset, prefs.customColors)[field.key]
                        }
                        onChange={(val) => updateCustomColor(field.key, val)}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <h5 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-white/50">
                    Syntax Colors
                  </h5>
                  <div className="grid grid-cols-2 gap-2">
                    {SYNTAX_COLOR_FIELDS.map((field) => (
                      <ColorPickerRow
                        key={field.key}
                        label={field.label}
                        value={
                          prefs.themePreset === "custom"
                            ? prefs.customColors[field.key]
                            : paletteToHexColors(prefs.themePreset, prefs.customColors)[field.key]
                        }
                        onChange={(val) => updateCustomColor(field.key, val)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {section === "motion" ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2.5">
                  <div>
                    <p className="text-[12px] font-medium text-white">
                      Display refresh rate:{" "}
                      <span className="font-mono text-sky-300">{detectedHz} Hz</span>
                    </p>
                    <p className="text-[11px] text-white/60">
                      Effective target:{" "}
                      <span className="font-mono text-white/85">
                        {effectiveFps === 0 ? "Disabled (0 fps)" : `${effectiveFps} fps`}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={detectingHz}
                    onClick={onRedetectHz}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white/12 px-2.5 py-1 text-[11.5px] text-white hover:bg-white/20 disabled:opacity-50"
                  >
                    <RefreshCw
                      aria-hidden
                      className={`size-3 ${detectingHz ? "animate-spin" : ""}`}
                    />
                    {detectingHz ? "Detecting…" : "Re-detect"}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {ANIMATION_TIERS.map((tier) => {
                    const active = prefs.animationLevel === tier.id;
                    const badge =
                      tier.targetFps === 0
                        ? "Off"
                        : tier.targetFps === null
                          ? `Max (${detectedHz} Hz)`
                          : `${tier.targetFps} fps`;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdate({ animationLevel: tier.id })}
                        className={`flex flex-col gap-1 rounded-xl border p-3 text-left transition-colors ${
                          active
                            ? "border-sky-400 bg-sky-500/15 text-white"
                            : "border-white/10 bg-white/4 text-white/75 hover:bg-white/10"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="font-semibold">{tier.label}</span>
                          <span className="rounded bg-white/12 px-1.5 py-0.5 font-mono text-[10px] text-white/80">
                            {badge}
                          </span>
                        </div>
                        <span className="text-[11px] text-white/50">{tier.description}</span>
                      </button>
                    );
                  })}
                </div>

                <p className="rounded-lg bg-white/5 px-3 py-2 text-[11px] leading-relaxed text-white/55">
                  <strong>Smooth caret & blink:</strong> When any tier above{" "}
                  <em>No Animation</em> is active, the editor renders a smooth gliding caret with
                  typing feedback and smooth fade blinking paced to your chosen FPS cap — even if
                  OS reduced-motion is enabled.
                </p>
              </div>
            ) : null}

            {section === "editor" ? (
              <div className="space-y-4">
                <SliderRow
                  label="Font size"
                  value={prefs.fontSize}
                  min={11}
                  max={24}
                  unit="px"
                  onChange={(value) => onUpdate({ fontSize: value })}
                />
                <SliderRow
                  label="Line height"
                  value={Math.round(prefs.lineHeight * 10)}
                  min={12}
                  max={20}
                  unit=""
                  format={(v) => (v / 10).toFixed(1)}
                  onChange={(value) => onUpdate({ lineHeight: value / 10 })}
                />

                <div className="flex items-center justify-between gap-3">
                  <span className="text-white/75">Font family</span>
                  <select
                    aria-label="Font family"
                    value={prefs.fontFamily}
                    onChange={(event) =>
                      onUpdate({ fontFamily: event.target.value as EditorFontFamily })
                    }
                    className="rounded-md border border-white/15 bg-black/35 px-2.5 py-1 text-[12px] text-white outline-none"
                  >
                    {(Object.keys(EDITOR_FONT_STACKS) as EditorFontFamily[]).map((key) => (
                      <option key={key} value={key} className="bg-zinc-900">
                        {EDITOR_FONT_STACKS[key].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-white/75">Tab size</span>
                  <div className="flex gap-1.5">
                    {([2, 4, 8] as const).map((size) => (
                      <button
                        key={size}
                        type="button"
                        aria-pressed={prefs.tabSize === size}
                        onClick={() => onUpdate({ tabSize: size })}
                        className={`rounded-md border px-2.5 py-1 font-mono text-[11.5px] ${
                          prefs.tabSize === size
                            ? "border-sky-400 bg-sky-500/20 text-white"
                            : "border-white/10 bg-white/4 text-white/70 hover:bg-white/10"
                        }`}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 border-t sui-hairline pt-3">
                  <ToggleRow
                    label="Insert spaces"
                    checked={prefs.insertSpaces}
                    onChange={(checked) => onUpdate({ insertSpaces: checked })}
                  />
                  <ToggleRow
                    label="Word wrap"
                    checked={prefs.wordWrap}
                    onChange={(checked) => onUpdate({ wordWrap: checked })}
                  />
                  <ToggleRow
                    label="Line numbers"
                    checked={prefs.lineNumbers}
                    onChange={(checked) => onUpdate({ lineNumbers: checked })}
                  />
                  <ToggleRow
                    label="Code folding"
                    checked={prefs.foldGutter}
                    onChange={(checked) => onUpdate({ foldGutter: checked })}
                  />
                  <ToggleRow
                    label="Active line highlight"
                    checked={prefs.highlightActiveLine}
                    onChange={(checked) => onUpdate({ highlightActiveLine: checked })}
                  />
                  <ToggleRow
                    label="Bracket matching"
                    checked={prefs.bracketMatching}
                    onChange={(checked) => onUpdate({ bracketMatching: checked })}
                  />
                  <ToggleRow
                    label="Auto-close brackets"
                    checked={prefs.autoCloseBrackets}
                    onChange={(checked) => onUpdate({ autoCloseBrackets: checked })}
                  />
                  <ToggleRow
                    label="Show whitespace"
                    checked={prefs.showWhitespace}
                    onChange={(checked) => onUpdate({ showWhitespace: checked })}
                  />
                  <ToggleRow
                    label="Cursor blink"
                    checked={prefs.cursorBlink && prefs.animationLevel !== "off"}
                    disabled={prefs.animationLevel === "off"}
                    onChange={(checked) => onUpdate({ cursorBlink: checked })}
                  />
                </div>
              </div>
            ) : null}

            {section === "autosave" ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <h4 className="text-[12px] font-semibold uppercase tracking-wide text-white/50">
                    Auto-Save Mode
                  </h4>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      aria-pressed={prefs.autoSave === "off"}
                      onClick={() => onUpdate({ autoSave: "off" })}
                      className={`rounded-md border px-3 py-1.5 ${
                        prefs.autoSave === "off"
                          ? "border-sky-400 bg-sky-500/20 text-white"
                          : "border-white/10 bg-white/4 text-white/70 hover:bg-white/10"
                      }`}
                    >
                      Manual (Ctrl/Cmd+S)
                    </button>
                    <button
                      type="button"
                      aria-pressed={prefs.autoSave === "delay"}
                      onClick={() => onUpdate({ autoSave: "delay" })}
                      className={`rounded-md border px-3 py-1.5 ${
                        prefs.autoSave === "delay"
                          ? "border-sky-400 bg-sky-500/20 text-white"
                          : "border-white/10 bg-white/4 text-white/70 hover:bg-white/10"
                      }`}
                    >
                      After delay
                    </button>
                  </div>
                </div>

                {prefs.autoSave === "delay" ? (
                  <SliderRow
                    label="Save delay"
                    value={prefs.autoSaveDelayMs}
                    min={500}
                    max={5000}
                    step={250}
                    unit="s"
                    format={(v) => (v / 1000).toFixed(2)}
                    onChange={(value) => onUpdate({ autoSaveDelayMs: value })}
                  />
                ) : null}

                <p className="text-[11.5px] text-white/50">
                  Read-only, binary, and oversized files are never auto-saved.
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function ColorPickerRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/4 px-2.5 py-1.5 hover:bg-white/8">
      <span className="truncate text-[11.5px] text-white/80">{label}</span>
      <span className="flex shrink-0 items-center gap-1.5">
        <span className="font-mono text-[10.5px] uppercase text-white/50">{value}</span>
        <input
          type="color"
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent"
        />
      </span>
    </label>
  );
}

function NavTab({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
        active
          ? "bg-white/12 font-medium text-white"
          : "text-white/60 hover:bg-white/6 hover:text-white/90"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  format?: (val: number) => string;
  onChange: (val: number) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="flex items-center justify-between text-[12px]">
        <span className="text-white/75">{label}</span>
        <span className="font-mono text-white/85">
          {format ? format(value) : value}
          {unit}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full accent-sky-400"
      />
    </label>
  );
}

function ToggleRow({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/4 px-2.5 py-2 ${
        disabled ? "opacity-50" : "hover:bg-white/8"
      }`}
    >
      <span className="text-[12px] text-white/80">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="size-3.5 accent-sky-400"
      />
    </label>
  );
}
