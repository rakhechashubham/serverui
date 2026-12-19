import { EditorState, StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

type TypedMark = {
  id: number;
  from: number;
  to: number;
  expiresAt: number;
};

const addTypedMarks = StateEffect.define<TypedMark[]>();
const pruneTypedMarks = StateEffect.define<number>();

let nextTypedId = 1;

function buildDecorations(marks: TypedMark[]): DecorationSet {
  if (marks.length === 0) return Decoration.none;
  const sorted = [...marks].sort((a, b) => a.from - b.from || a.to - b.to);
  return Decoration.set(
    sorted
      .filter((m) => m.to > m.from)
      .map((m) =>
        Decoration.mark({
          class: "sui-typed-char",
          // Unique attribute prevents CodeMirror from merging adjacent spans so
          // every keystroke plays its own fresh entrance animation.
          attributes: { "data-typed-id": String(m.id) },
        }).range(m.from, m.to),
      ),
    true,
  );
}

/**
 * Animates newly typed characters with a smooth Word-style fade + gentle slide-in.
 * Uses a transactionExtender so marks land in the exact same frame as the keystroke
 * (zero 1-frame flash), and prunes expired marks automatically with a timer.
 */
export function createTypingAnimationExtension(enabled: boolean, durationMs: number): Extension {
  if (!enabled) return [];

  const ttlMs = Math.max(150, Math.min(450, (durationMs || 160) + 120));

  const typedField = StateField.define<{ marks: TypedMark[]; deco: DecorationSet }>({
    create() {
      return { marks: [], deco: Decoration.none };
    },
    update(value, tr) {
      let marks = value.marks;
      let changed = false;

      if (tr.docChanged && marks.length > 0) {
        marks = marks
          .map((m) => ({
            ...m,
            from: tr.changes.mapPos(m.from, 1),
            to: tr.changes.mapPos(m.to, -1),
          }))
          .filter((m) => m.to > m.from);
        changed = true;
      }

      for (const effect of tr.effects) {
        if (effect.is(addTypedMarks)) {
          marks = [...marks, ...effect.value].slice(-48);
          changed = true;
        } else if (effect.is(pruneTypedMarks)) {
          const filtered = marks.filter((m) => m.expiresAt > effect.value);
          if (filtered.length !== marks.length) {
            marks = filtered;
            changed = true;
          }
        }
      }

      if (!changed) return value;
      return { marks, deco: buildDecorations(marks) };
    },
    provide: (field) => EditorView.decorations.from(field, (s) => s.deco),
  });

  const typedExtender = EditorState.transactionExtender.of((tr) => {
    if (!tr.docChanged) return null;
    if (tr.isUserEvent("undo") || tr.isUserEvent("redo") || tr.isUserEvent("input.paste")) {
      return null;
    }
    const isTyping = tr.isUserEvent("input.type") || tr.isUserEvent("input.complete");
    if (!isTyping) return null;

    const expiresAt = performance.now() + ttlMs;
    const fresh: TypedMark[] = [];

    tr.changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
      const text = inserted.toString();
      if (!text || text.length > 24 || text.includes("\n")) return;
      let offset = 0;
      for (const ch of text) {
        const len = ch.length;
        if (!/\s/.test(ch)) {
          fresh.push({
            id: nextTypedId++,
            from: fromB + offset,
            to: fromB + offset + len,
            expiresAt,
          });
        }
        offset += len;
      }
    });

    if (fresh.length === 0) return null;
    return { effects: addTypedMarks.of(fresh) };
  });

  const cleanupPlugin = ViewPlugin.fromClass(
    class TypingCleanupPlugin {
      private timerId: number | null = null;
      private disposed = false;

      constructor(private readonly view: EditorView) {
        this.scheduleIfNeeded();
      }

      update(update: ViewUpdate) {
        if (update.transactions.some((tr) => tr.effects.some((e) => e.is(addTypedMarks)))) {
          this.scheduleIfNeeded();
        }
      }

      private scheduleIfNeeded() {
        if (this.timerId !== null || this.disposed) return;
        const marks = this.view.state.field(typedField, false)?.marks ?? [];
        if (marks.length === 0) return;

        this.timerId = window.setTimeout(() => {
          this.timerId = null;
          if (this.disposed) return;
          this.view.dispatch({ effects: pruneTypedMarks.of(performance.now()) });
          this.scheduleIfNeeded();
        }, ttlMs + 40);
      }

      destroy() {
        this.disposed = true;
        if (this.timerId !== null) {
          window.clearTimeout(this.timerId);
          this.timerId = null;
        }
      }
    },
  );

  return [typedField, typedExtender, cleanupPlugin];
}
