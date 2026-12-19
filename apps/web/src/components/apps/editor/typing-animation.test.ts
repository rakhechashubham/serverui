import { EditorState, Transaction } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { createTypingAnimationExtension } from "@/src/components/apps/editor/typing-animation";

describe("createTypingAnimationExtension", () => {
  it("returns no extensions when disabled", () => {
    expect(createTypingAnimationExtension(false, 160)).toEqual([]);
  });

  it("attaches per-character typed decorations on input.type and ignores spaces/pastes", () => {
    const state = EditorState.create({
      doc: "",
      extensions: [createTypingAnimationExtension(true, 160)],
    });

    const typed = state.update({
      changes: { from: 0, insert: "a b" },
      annotations: Transaction.userEvent.of("input.type"),
    });
    expect(typed.effects.length).toBeGreaterThan(0);

    // Collect decorated ranges via the effect value.
    const marks = (typed.effects[0].value as Array<{ from: number; to: number }>) ?? [];
    expect(marks).toHaveLength(2);
    expect(marks[0]).toMatchObject({ from: 0, to: 1 }); // "a"
    expect(marks[1]).toMatchObject({ from: 2, to: 3 }); // "b" (space skipped)

    const pasted = typed.state.update({
      changes: { from: 3, insert: "xyz" },
      annotations: Transaction.userEvent.of("input.paste"),
    });
    expect(pasted.effects).toHaveLength(0);
  });
});
