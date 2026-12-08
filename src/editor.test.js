import { describe, it, expect, vi } from "vitest";
import { undoDepth } from "@codemirror/commands";

// spellcheck.js pulls the dictionary in through esbuild's text loader, which
// vitest doesn't have; the editor's reload behaviour doesn't need it.
vi.mock("./spellcheck.js", () => ({ spellcheckExtension: () => [] }));

const { createDocState, reloadedDocState, docFormat, formatEffects } = await import("./editor.js");
const { language } = await import("@codemirror/language");
const { fountainDecorations } = await import("./fountain-lang.js");

describe("document format", () => {
  it("is Markdown unless told otherwise", () => {
    const state = createDocState("# Hi");
    expect(docFormat(state)).toBe("markdown");
    expect(state.facet(language)).not.toBeNull();
  });

  it("gives a Fountain document Fountain highlighting and no Markdown parser", () => {
    const state = createDocState("DEAN\nGo.", "fountain");
    expect(docFormat(state)).toBe("fountain");
    expect(state.facet(language)).toBeNull();
    expect(fountainDecorations(state).size).toBe(2);
  });

  it("survives a reload from disk", () => {
    const state = createDocState("DEAN\nGo.", "fountain");
    expect(docFormat(reloadedDocState(state, "MARA\nNo."))).toBe("fountain");
  });

  it("can be switched in place, keeping the text and its undo history", () => {
    let state = createDocState("DEAN\nGo away.");
    state = state.update({ changes: { from: 7, to: 12 }, userEvent: "delete" }).state;
    state = state.update({ effects: formatEffects("fountain") }).state;
    expect(docFormat(state)).toBe("fountain");
    expect(state.doc.toString()).toBe("DEAN\nGo.");
    expect(undoDepth(state)).toBe(1);

    state = state.update({ effects: formatEffects("markdown") }).state;
    expect(docFormat(state)).toBe("markdown");
    expect(state.facet(language)).not.toBeNull();
  });
});

describe("reloadedDocState", () => {
  it("starts a fresh undo history, so Cmd+Z can't replay pre-reload edits into the new content", () => {
    let state = createDocState("hello foo world");
    // Delete "foo " as the user would, leaving one undo step.
    state = state.update({ changes: { from: 6, to: 10 }, userEvent: "delete" }).state;
    expect(undoDepth(state)).toBe(1);

    const reloaded = reloadedDocState(state, "edited elsewhere");
    expect(reloaded.doc.toString()).toBe("edited elsewhere");
    expect(undoDepth(reloaded)).toBe(0);
  });

  it("keeps the caret where it was, clamped to the new length", () => {
    let state = createDocState("0123456789");
    state = state.update({ selection: { anchor: 4 } }).state;
    expect(reloadedDocState(state, "abcdefgh").selection.main.head).toBe(4);

    state = state.update({ selection: { anchor: 9 } }).state;
    expect(reloadedDocState(state, "abc").selection.main.head).toBe(3);
  });
});
