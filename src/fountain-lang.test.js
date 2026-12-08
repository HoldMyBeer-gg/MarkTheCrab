import { describe, it, expect } from "vitest";
import { EditorState } from "@codemirror/state";
import { analyse, fountain, fountainDecorations } from "./fountain-lang.js";

const kinds = (text) => analyse(text.split("\n")).kinds;

describe("analyse", () => {
  it("classifies a short scene", () => {
    expect(kinds("INT. VAN - NIGHT\n\nStatic.\n\nDEAN\n(quietly)\nGo.\n\nCUT TO:")).toEqual([
      "scene", "blank", "action", "blank", "character", "parenthetical", "dialogue", "blank", "transition",
    ]);
  });

  it("accepts every scene heading prefix in any case, and no lookalikes", () => {
    for (const heading of ["EXT. ROAD", "int. kitchen", "EST. CITY", "INT./EXT. CAR", "INT/EXT CAR", "I/E. CAB", "EXT LOT"]) {
      expect(kinds(heading)[0], heading).toBe("scene");
    }
    expect(kinds("Interior decorating is hard.")[0]).toBe("action");
    expect(kinds("Extra cheese.")[0]).toBe("action");
  });

  it("needs a blank line before a scene heading, a character or a transition", () => {
    expect(kinds("He reads the sign.\nEXT. NOWHERE\n\nDone.")).toEqual(["action", "action", "blank", "action"]);
    expect(kinds("He turns.\nSMASH\nGlass everywhere.")).toEqual(["action", "action", "action"]);
    expect(kinds("He leaves.\nCUT TO:")).toEqual(["action", "action"]);
  });

  it("reads an uppercase line followed by a blank line as action", () => {
    expect(kinds("BANG\n\nThe door flies open.")).toEqual(["action", "blank", "action"]);
    expect(kinds("BANG")).toEqual(["action"]);
  });

  it("wants a letter in a character name and allows a mixed-case extension", () => {
    expect(kinds("23\nSkidoo.")).toEqual(["action", "action"]);
    expect(kinds("HANS (on the radio)\nWhat was it you said?")).toEqual(["character", "dialogue"]);
    expect(kinds("STEEL ^\nScrew retirement.")).toEqual(["character", "dialogue"]);
  });

  it("honours the forcing marks", () => {
    expect(kinds(".THE VOID")).toEqual(["scene"]);
    expect(kinds("...and then silence.")).toEqual(["action"]);
    expect(kinds("!SCANNING THE AISLES...\nWhere is that pit boss?")).toEqual(["action", "action"]);
    expect(kinds("He turns.\n@McCLANE\nYippee ki-yay.")).toEqual(["action", "character", "dialogue"]);
    expect(kinds("~Willy Wonka!")).toEqual(["lyric"]);
    expect(kinds("> Burn to white.")).toEqual(["transition"]);
    expect(kinds("> THE END <")).toEqual(["centered"]);
  });

  it("marks sections, synopses and page breaks", () => {
    expect(kinds("# Act One\n\n= Dean makes his offer.\n\n===")).toEqual([
      "section", "blank", "synopsis", "blank", "page-break",
    ]);
  });

  it("lets a section sit between a blank line and a scene heading", () => {
    expect(kinds("\n# Act One\nINT. VAN")).toEqual(["blank", "section", "scene"]);
  });

  it("keeps a speech going across a line of two spaces", () => {
    expect(kinds("DEALER\nTen.\n  \nFour.\n\nHe wins.")).toEqual([
      "character", "dialogue", "dialogue", "dialogue", "blank", "action",
    ]);
  });

  it("reads a title page that opens with a known key", () => {
    expect(kinds("Title: Night Shift\nAuthor: A. Writer\n    Second line\n\nINT. VAN")).toEqual([
      "title", "title", "title", "blank", "scene",
    ]);
  });

  it("does not take a first line with some other key for a title page", () => {
    expect(kinds("Mara: I didn't sleep.")).toEqual(["action"]);
  });

  it("greys out boneyard and notes, on whole lines or inside one", () => {
    const { kinds: k, hidden } = analyse("/* cut\nthis */\n\nRain. [[note]] More.".split("\n"));
    expect(k).toEqual(["comment", "comment", "blank", "action"]);
    expect(hidden[3]).toEqual([[6, 14]]);
    expect(hidden[0]).toEqual([]);
  });

  it("does not let a note on its own line break up a speech or a paragraph", () => {
    expect(kinds("DEAN\n[[aside]]\nGo.")).toEqual(["character", "comment", "dialogue"]);
    expect(kinds("First.\n[[prop]]\nSecond.")).toEqual(["action", "comment", "action"]);
  });

  it("ends an unclosed note at the next empty line", () => {
    expect(kinds("[[never closed\n\nINT. VAN")).toEqual(["comment", "blank", "scene"]);
  });

  it("handles Windows line endings left on the lines", () => {
    expect(kinds("INT. VAN\r\n\r\nDEAN\r\nGo.")).toEqual(["scene", "blank", "character", "dialogue"]);
  });
});

describe("fountainDecorations", () => {
  const classesByLine = (text) => {
    const state = EditorState.create({ doc: text, extensions: fountain() });
    const out = [];
    const iter = fountainDecorations(state).iter();
    for (; iter.value; iter.next()) {
      out.push([state.doc.lineAt(iter.from).number, iter.from, iter.to, iter.value.spec.class]);
    }
    return out;
  };

  it("puts a class on each line that isn't plain action or blank", () => {
    expect(classesByLine("INT. VAN\n\nStatic.\n\nDEAN\nGo.")).toEqual([
      [1, 0, 0, "cm-fountain-scene"],
      [5, 19, 19, "cm-fountain-character"],
      [6, 24, 24, "cm-fountain-dialogue"],
    ]);
  });

  it("marks a note inside a line", () => {
    expect(classesByLine("Rain. [[note]] More.")).toEqual([[1, 6, 14, "cm-fountain-comment"]]);
  });

  it("follows edits", () => {
    let state = EditorState.create({ doc: "dean\nGo.", extensions: fountain() });
    expect(fountainDecorations(state).size).toBe(0);
    state = state.update({ changes: { from: 0, to: 4, insert: "DEAN" } }).state;
    expect(fountainDecorations(state).size).toBe(2);
  });
});
