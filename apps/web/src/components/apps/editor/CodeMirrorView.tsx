"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  toggleComment,
} from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
} from "@codemirror/language";
import {
  closeSearchPanel,
  gotoLine,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
  searchPanelOpen,
} from "@codemirror/search";
import { Annotation, Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightWhitespace,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { loadEditorLanguage } from "@/src/components/apps/editor/editor-languages";
import {
  createTabStateCache,
  type CursorPosition,
  type TabStateCache,
} from "@/src/components/apps/editor/editor-state";
import {
  createEditorTheme,
  type EditorAppearance,
  type EditorThemeMode,
} from "@/src/components/apps/editor/editor-theme";
import type { CustomThemeColors, EditorFontFamily, EditorThemePreset } from "@/src/lib/editor-prefs";

const externalSync = Annotation.define<boolean>();

export type CodeMirrorViewProps = {
  tabKey?: string;
  tabCache?: TabStateCache;
  value: string;
  fileName: string;
  readOnly?: boolean;
  wordWrap?: boolean;
  tabSize?: number;
  insertSpaces?: boolean;
  showLineNumbers?: boolean;
  showFoldGutter?: boolean;
  showActiveLine?: boolean;
  showBracketMatching?: boolean;
  enableAutoCloseBrackets?: boolean;
  showWhitespace?: boolean;
  cursorBlink?: boolean;
  noAnimation?: boolean;
  targetFps?: number | null;
  animDurationMs?: number;
  fontSize?: number;
  lineHeight?: number;
  fontFamily?: EditorFontFamily;
  themePreset?: EditorThemePreset;
  customColors?: CustomThemeColors;
  translucent?: boolean;
  themeMode?: EditorThemeMode;
  appearance?: EditorAppearance;
  scrollToLine?: { line: number; seq: number } | null;
  ariaLabel?: string;
  onChange?: (value: string) => void;
  onSave?: () => void;
  onCloseTab?: () => void;
  onCursorChange?: (cursor: CursorPosition) => void;
  className?: string;
};

function readCursor(state: EditorState): CursorPosition {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  return {
    line: line.number,
    col: main.head - line.from + 1,
    selectionLength: Math.abs(main.to - main.from),
  };
}

function contentAttributesExtension(ariaLabel: string, readOnly: boolean): Extension {
  const attrs: Record<string, string> = {
    "aria-label": ariaLabel,
  };
  if (readOnly) {
    attrs["aria-readonly"] = "true";
  }
  return EditorView.contentAttributes.of(attrs);
}

export function CodeMirrorView({
  tabKey,
  tabCache,
  value,
  fileName,
  readOnly = false,
  wordWrap = false,
  tabSize = 4,
  insertSpaces = true,
  showLineNumbers = true,
  showFoldGutter = true,
  showActiveLine = true,
  showBracketMatching = true,
  enableAutoCloseBrackets = true,
  showWhitespace = false,
  cursorBlink = true,
  noAnimation = false,
  targetFps = 60,
  animDurationMs = 140,
  fontSize = 13,
  lineHeight = 1.6,
  fontFamily = "system",
  themePreset = "auto",
  customColors,
  translucent = false,
  themeMode = "dark",
  appearance = "macos",
  scrollToLine,
  ariaLabel,
  onChange,
  onSave,
  onCloseTab,
  onCursorChange,
  className,
}: CodeMirrorViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const internalTabCacheRef = useRef<TabStateCache | null>(null);
  const tabCachePropRef = useRef<TabStateCache | undefined>(tabCache);
  useEffect(() => {
    tabCachePropRef.current = tabCache;
  }, [tabCache]);
  const activeTabKeyRef = useRef<string | undefined>(tabKey);

  function getTabCache(): TabStateCache {
    if (tabCachePropRef.current) return tabCachePropRef.current;
    if (internalTabCacheRef.current === null) {
      internalTabCacheRef.current = createTabStateCache();
    }
    return internalTabCacheRef.current;
  }

  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onCloseTabRef = useRef(onCloseTab);
  const onCursorChangeRef = useRef(onCursorChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);
  useEffect(() => {
    onCloseTabRef.current = onCloseTab;
  }, [onCloseTab]);
  useEffect(() => {
    onCursorChangeRef.current = onCursorChange;
  }, [onCursorChange]);

  const [compartments] = useState(() => ({
    language: new Compartment(),
    theme: new Compartment(),
    readOnly: new Compartment(),
    wrap: new Compartment(),
    tabSize: new Compartment(),
    indent: new Compartment(),
    lineNumbers: new Compartment(),
    foldGutter: new Compartment(),
    activeLine: new Compartment(),
    bracketMatching: new Compartment(),
    closeBrackets: new Compartment(),
    whitespace: new Compartment(),
    selection: new Compartment(),
    contentAttrs: new Compartment(),
  }));

  const effectiveLabel = ariaLabel || `Contents of ${fileName}`;
  const effectiveBlinkRate = noAnimation || !cursorBlink ? 0 : 1200;

  function themeExtension() {
    return createEditorTheme(themeMode, appearance, {
      preset: themePreset,
      customColors,
      translucent,
      fontSize,
      lineHeight,
      fontFamily,
      noAnimation,
      cursorBlink,
      targetFps,
      animDurationMs,
    });
  }

  function indentExtension() {
    return indentUnit.of(insertSpaces ? " ".repeat(tabSize) : "\t");
  }

  function selectionExtension() {
    return drawSelection({ cursorBlinkRate: effectiveBlinkRate });
  }

  function buildExtensions(languageExtension: Extension = []): Extension[] {
    return [
      compartments.lineNumbers.of(showLineNumbers ? lineNumbers() : []),
      compartments.activeLine.of(
        showActiveLine ? [highlightActiveLine(), highlightActiveLineGutter()] : [],
      ),
      compartments.foldGutter.of(showFoldGutter ? foldGutter() : []),
      compartments.selection.of(selectionExtension()),
      EditorState.allowMultipleSelections.of(true),
      rectangularSelection(),
      crosshairCursor(),
      indentOnInput(),
      compartments.bracketMatching.of(showBracketMatching ? bracketMatching() : []),
      compartments.closeBrackets.of(enableAutoCloseBrackets ? closeBrackets() : []),
      compartments.whitespace.of(showWhitespace ? highlightWhitespace() : []),
      highlightSelectionMatches(),
      search({ top: true }),
      history(),
      keymap.of([
        {
          key: "Mod-s",
          preventDefault: true,
          run: () => {
            onSaveRef.current?.();
            return true;
          },
        },
        {
          key: "Mod-w",
          preventDefault: true,
          run: () => {
            if (onCloseTabRef.current) {
              onCloseTabRef.current();
              return true;
            }
            return false;
          },
        },
        {
          key: "Mod-f",
          preventDefault: true,
          run: openSearchPanel,
        },
        {
          key: "Mod-h",
          preventDefault: true,
          run: openSearchPanel,
        },
        {
          key: "Mod-g",
          preventDefault: true,
          run: gotoLine,
        },
        {
          key: "Mod-/",
          preventDefault: true,
          run: toggleComment,
        },
        ...closeBracketsKeymap,
        ...searchKeymap,
        ...foldKeymap,
        ...historyKeymap,
        ...defaultKeymap,
        indentWithTab,
      ]),
      compartments.language.of(languageExtension),
      compartments.theme.of(themeExtension()),
      compartments.readOnly.of(EditorState.readOnly.of(readOnly)),
      compartments.wrap.of(wordWrap ? EditorView.lineWrapping : []),
      compartments.tabSize.of(EditorState.tabSize.of(tabSize)),
      compartments.indent.of(indentExtension()),
      compartments.contentAttrs.of(contentAttributesExtension(effectiveLabel, readOnly)),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          const allExternal =
            update.transactions.length > 0 &&
            update.transactions.every((tr) => tr.annotation(externalSync));
          if (!allExternal) {
            onChangeRef.current?.(update.state.doc.toString());
          }
        }
        if (update.docChanged || update.selectionSet) {
          onCursorChangeRef.current?.(readCursor(update.state));
        }
      }),
    ];
  }

  function reconfigureAll(view: EditorView) {
    view.dispatch({
      effects: [
        compartments.theme.reconfigure(themeExtension()),
        compartments.readOnly.reconfigure(EditorState.readOnly.of(readOnly)),
        compartments.wrap.reconfigure(wordWrap ? EditorView.lineWrapping : []),
        compartments.tabSize.reconfigure(EditorState.tabSize.of(tabSize)),
        compartments.indent.reconfigure(indentExtension()),
        compartments.lineNumbers.reconfigure(showLineNumbers ? lineNumbers() : []),
        compartments.foldGutter.reconfigure(showFoldGutter ? foldGutter() : []),
        compartments.activeLine.reconfigure(
          showActiveLine ? [highlightActiveLine(), highlightActiveLineGutter()] : [],
        ),
        compartments.bracketMatching.reconfigure(showBracketMatching ? bracketMatching() : []),
        compartments.closeBrackets.reconfigure(enableAutoCloseBrackets ? closeBrackets() : []),
        compartments.whitespace.reconfigure(showWhitespace ? highlightWhitespace() : []),
        compartments.selection.reconfigure(selectionExtension()),
        compartments.contentAttrs.reconfigure(contentAttributesExtension(effectiveLabel, readOnly)),
      ],
    });
  }

  // Mount EditorView once and clean up on unmount.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const state = EditorState.create({
      doc: value,
      extensions: buildExtensions(),
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    activeTabKeyRef.current = tabKey;
    onCursorChangeRef.current?.(readCursor(view.state));

    return () => {
      if (activeTabKeyRef.current !== undefined) {
        getTabCache().set(activeTabKeyRef.current, {
          state: view.state,
          scrollTop: view.scrollDOM.scrollTop,
        });
      }
      view.destroy();
      viewRef.current = null;
    };
    // Intentionally mount/unmount once per component instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch per-tab EditorState cleanly when tabKey changes, isolating undo/redo & scroll per tab.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (activeTabKeyRef.current === tabKey) return;

    const cache = getTabCache();
    const previousKey = activeTabKeyRef.current;
    if (previousKey !== undefined) {
      cache.set(previousKey, {
        state: view.state,
        scrollTop: view.scrollDOM.scrollTop,
      });
    }
    activeTabKeyRef.current = tabKey;

    const cached = tabKey !== undefined ? cache.get(tabKey) : undefined;
    if (cached && cached.state.doc.toString() === value) {
      view.setState(cached.state);
      reconfigureAll(view);
      view.scrollDOM.scrollTop = cached.scrollTop;
    } else {
      const nextState = EditorState.create({
        doc: value,
        extensions: buildExtensions(),
      });
      view.setState(nextState);
      view.scrollDOM.scrollTop = 0;
    }
    onCursorChangeRef.current?.(readCursor(view.state));
    // Re-run only when tabKey changes; compartment effect below handles prop updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabKey]);

  // Sync external document updates without touching undo unless content changed externally.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
        annotations: externalSync.of(true),
      });
    }
  }, [value]);

  // Dynamically load language grammar for the active fileName.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    let cancelled = false;
    void loadEditorLanguage(fileName).then((langExt) => {
      if (cancelled || viewRef.current !== view) return;
      view.dispatch({
        effects: compartments.language.reconfigure(langExt),
      });
    });

    return () => {
      cancelled = true;
    };
  }, [compartments, fileName, tabKey]);

  // Reconfigure all preference compartments whenever visual or editing settings change.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    reconfigureAll(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    themeMode,
    appearance,
    themePreset,
    customColors,
    translucent,
    fontSize,
    lineHeight,
    fontFamily,
    noAnimation,
    targetFps,
    animDurationMs,
    cursorBlink,
    readOnly,
    wordWrap,
    tabSize,
    insertSpaces,
    showLineNumbers,
    showFoldGutter,
    showActiveLine,
    showBracketMatching,
    enableAutoCloseBrackets,
    showWhitespace,
    effectiveLabel,
  ]);

  // Scroll and place cursor on requested line (e.g., from Project Search).
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !scrollToLine || scrollToLine.line < 1) return;
    const lineNum = Math.min(Math.max(1, scrollToLine.line), view.state.doc.lines);
    const line = view.state.doc.line(lineNum);
    view.dispatch({
      selection: { anchor: line.from },
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    view.focus();
  }, [scrollToLine]);

  function handleKeyDownCapture(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape") return;
    const view = viewRef.current;
    if (view && searchPanelOpen(view.state)) {
      closeSearchPanel(view);
      event.preventDefault();
      event.stopPropagation();
      view.focus();
    }
  }

  return (
    <div
      ref={hostRef}
      onKeyDownCapture={handleKeyDownCapture}
      className={className ? `h-full min-h-0 w-full ${className}` : "h-full min-h-0 w-full"}
    />
  );
}
