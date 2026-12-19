import { describe, expect, it } from "vitest";
import {
  DEFAULT_CUSTOM_THEME_COLORS,
  EDITOR_PREF_DEFAULTS,
  EDITOR_THEME_PRESETS,
  buildEditorBackgroundStyle,
  createFramePacer,
  parseCustomThemeColors,
  parseEditorPrefs,
  resolveEffectiveFps,
  snapRefreshRate,
} from "@/src/lib/editor-prefs";
import {
  THEME_PALETTES,
  paletteToHexColors,
  resolveEditorPalette,
} from "@/src/components/apps/editor/editor-theme";

describe("editor-prefs", () => {
  it("falls back safely to defaults on malformed JSON and clamps out-of-range values", () => {
    expect(parseEditorPrefs("{bad")).toEqual(EDITOR_PREF_DEFAULTS);

    const parsed = parseEditorPrefs(
      JSON.stringify({
        themePreset: "dracula",
        backgroundMode: "gradient",
        backgroundGradient: "aurora",
        backgroundBlur: 99,
        backgroundOpacity: 5,
        fontSize: 40,
        lineHeight: 0.5,
        tabSize: 2,
        animationLevel: "ultra",
        autoSave: "delay",
        autoSaveDelayMs: 100,
      }),
    );

    expect(parsed.themePreset).toBe("dracula");
    expect(parsed.backgroundMode).toBe("gradient");
    expect(parsed.backgroundGradient).toBe("aurora");
    expect(parsed.backgroundBlur).toBe(32);
    expect(parsed.backgroundOpacity).toBe(25);
    expect(parsed.fontSize).toBe(24);
    expect(parsed.lineHeight).toBe(1.2);
    expect(parsed.tabSize).toBe(2);
    expect(parsed.animationLevel).toBe("ultra");
    expect(parsed.autoSave).toBe("delay");
    expect(parsed.autoSaveDelayMs).toBe(500);
  });

  it("rejects non-data-URI background images", () => {
    const parsed = parseEditorPrefs(
      JSON.stringify({
        backgroundMode: "image",
        backgroundImage: "https://evil.example/bg.png",
      }),
    );
    expect(parsed.backgroundImage).toBe("");
  });

  it("resolves dynamic effective FPS caps across all animation tiers", () => {
    expect(resolveEffectiveFps("off", 144)).toBe(0);
    expect(resolveEffectiveFps("smooth-fast", 144)).toBe(30);
    expect(resolveEffectiveFps("medium", 144)).toBe(60);
    expect(resolveEffectiveFps("high", 144)).toBe(90);
    expect(resolveEffectiveFps("ultra", 144)).toBe(144);
    expect(resolveEffectiveFps("ultra", 60)).toBe(60);
    expect(resolveEffectiveFps("unlimited", 165)).toBe(165);
    expect(resolveEffectiveFps("unlimited", 240)).toBe(240);
  });

  it("snaps measured display refresh rates to standard monitor values", () => {
    expect(snapRefreshRate(59.94)).toBe(60);
    expect(snapRefreshRate(143.8)).toBe(144);
    expect(snapRefreshRate(119.5)).toBe(120);
    expect(snapRefreshRate(238.9)).toBe(240);
  });

  it("throttles frame pacer according to target FPS", () => {
    const pacer = createFramePacer(30);
    expect(pacer.shouldRender(100)).toBe(true);
    expect(pacer.shouldRender(110)).toBe(false);
    expect(pacer.shouldRender(135)).toBe(true);

    const unlimited = createFramePacer(null);
    expect(unlimited.shouldRender(1)).toBe(true);
    expect(unlimited.shouldRender(2)).toBe(true);
  });

  it("builds translucent blur styles for glass and gradient modes", () => {
    const glass = buildEditorBackgroundStyle({
      ...EDITOR_PREF_DEFAULTS,
      backgroundMode: "glass",
      backgroundBlur: 18,
      backgroundOpacity: 80,
    });
    expect(glass.translucentEditor).toBe(true);
    expect(glass.layerStyle.backdropFilter).toContain("blur(18px)");

    const gradient = buildEditorBackgroundStyle({
      ...EDITOR_PREF_DEFAULTS,
      backgroundMode: "gradient",
      backgroundGradient: "ocean",
      backgroundBlur: 8,
    });
    expect(gradient.translucentEditor).toBe(true);
    expect(gradient.layerStyle.backgroundImage).toContain("linear-gradient");
    expect(gradient.overlayStyle.backdropFilter).toBe("blur(8px)");
  });

  it("provides more than 20 built-in syntax themes plus custom theme support", () => {
    const builtIn = EDITOR_THEME_PRESETS.filter((p) => p.id !== "auto" && p.id !== "custom");
    expect(builtIn.length).toBeGreaterThanOrEqual(28);
    expect(Object.keys(THEME_PALETTES).length).toBe(builtIn.length);

    for (const preset of builtIn) {
      const palette = resolveEditorPalette("dark", false, preset.id);
      expect(palette.bg).toBeTruthy();
      expect(palette.fg).toBeTruthy();
      expect(palette.keyword).toBeTruthy();
    }
  });

  it("sanitizes and resolves custom theme, background, and syntax colors", () => {
    const sanitized = parseCustomThemeColors({
      dark: false,
      bg: "#fefefe",
      keyword: "not-a-color",
      string: "#00aa55",
      caret: "#112233",
    });
    expect(sanitized.dark).toBe(false);
    expect(sanitized.bg).toBe("#fefefe");
    expect(sanitized.keyword).toBe(DEFAULT_CUSTOM_THEME_COLORS.keyword);
    expect(sanitized.string).toBe("#00aa55");
    expect(sanitized.caret).toBe("#112233");

    const parsed = parseEditorPrefs(
      JSON.stringify({
        themePreset: "custom",
        customColors: sanitized,
      }),
    );
    expect(parsed.themePreset).toBe("custom");
    const resolved = resolveEditorPalette("dark", false, "custom", parsed.customColors);
    expect(resolved.dark).toBe(false);
    expect(resolved.bg).toBe("#fefefe");
    expect(resolved.string).toBe("#00aa55");
    expect(resolved.selection).toContain("rgba(");

    const cloned = paletteToHexColors("tokyo-night");
    expect(cloned.bg).toMatch(/^#[\da-f]{6}$/i);
    expect(cloned.selection).toMatch(/^#[\da-f]{6}$/i);
  });
});
