// Fountain highlighting for the editor.
//
// Fountain is read by position: a character cue is an uppercase line with a
// blank line before it and text after it. A tokenizer that sees one line at
// a time can't know that, so the whole document is classified line by line
// and each line is decorated with a class. The rules mirror the renderer in
// crates/markdown-core/src/fountain.rs; change them together.

import { StateField, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";

const TITLE_KEYS = new Set([
  "title", "credit", "author", "authors", "source", "notes",
  "draft date", "date", "contact", "copyright", "revision",
]);

const SCENE_PREFIX = /^(?:INT\.\/EXT|INT\/EXT|INT|EXT|EST|I\/E)[. ]/i;
const FORCED_SCENE = /^\.[\p{Alphabetic}\p{N}]/u;
const LOWERCASE = /\p{Lowercase}/u;
const LETTER = /\p{Alphabetic}/u;

// Take boneyard (/* */) and notes ([[ ]]) out of each line. Returns, per
// line, the text left over, the column ranges taken out, and whether that
// emptied the line. An emptied line is not a blank line: a note on its own
// line doesn't split the paragraph around it.
function strip(lines) {
  let inBoneyard = false;
  let inNote = false;
  return lines.map((line) => {
    const raw = line.replace(/\r$/, "");
    // A note can't hold an empty line, so one left open ends there.
    if (raw === "") inNote = false;
    let removed = inBoneyard || inNote;
    let text = "";
    const hidden = [];
    let hideFrom = 0;
    let pos = 0;
    while (pos < raw.length) {
      if (inBoneyard || inNote) {
        const close = inBoneyard ? "*/" : "]]";
        const i = raw.indexOf(close, pos);
        const end = i === -1 ? raw.length : i + close.length;
        hidden.push([hideFrom, end]);
        if (i !== -1) {
          inBoneyard = false;
          inNote = false;
        }
        pos = end;
        continue;
      }
      const boneyard = raw.indexOf("/*", pos);
      const note = raw.indexOf("[[", pos);
      const starts = [boneyard, note].filter((i) => i !== -1);
      if (starts.length === 0) {
        text += raw.slice(pos);
        break;
      }
      const start = Math.min(...starts);
      text += raw.slice(pos, start);
      inBoneyard = start === boneyard;
      inNote = !inBoneyard;
      removed = true;
      hideFrom = start;
      pos = start + 2;
      if (pos >= raw.length) hidden.push([hideFrom, raw.length]);
    }
    return { text, hidden, dropped: removed && text.trim() === "" };
  });
}

function titleKey(line) {
  if (/^\s/.test(line)) return null;
  const colon = line.indexOf(":");
  if (colon === -1) return null;
  const key = line.slice(0, colon).trim().toLowerCase();
  return key === "" ? null : key;
}

function isTransition(t) {
  return t.endsWith("TO:") && !LOWERCASE.test(t);
}

// Uppercase with at least one letter. A trailing caret (dual dialogue) and a
// parenthesised extension such as "(on the radio)" don't count.
function isCharacterCue(t) {
  const name = t.replace(/\s*\^$/, "").split("(")[0];
  return LETTER.test(name) && !LOWERCASE.test(name);
}

// One kind per line, plus the column ranges inside each line that notes and
// boneyard take up. Kinds: blank, action, title, scene, character, dialogue,
// parenthetical, transition, centered, lyric, section, synopsis, page-break,
// and comment for a line that is all note or boneyard.
export function analyse(lines) {
  const stripped = strip(lines);
  const kinds = stripped.map((l) => (l.dropped ? "comment" : "action"));
  const hidden = stripped.map((l) => (l.dropped ? [] : l.hidden));
  const visible = [];
  stripped.forEach((l, index) => {
    if (!l.dropped) visible.push({ index, text: l.text });
  });

  let v = 0;
  if (visible.length > 0 && TITLE_KEYS.has(titleKey(visible[0].text))) {
    while (v < visible.length && visible[v].text.trim() !== "") {
      kinds[visible[v].index] = "title";
      v++;
    }
  }

  let prevBlank = true;
  while (v < visible.length) {
    const { index, text } = visible[v];
    const t = text.trim();
    if (t === "") {
      kinds[index] = "blank";
      prevBlank = true;
      v++;
      continue;
    }
    const next = visible[v + 1];
    const nextBlank = !next || next.text.trim() === "";
    v++;

    if (/^={3,}$/.test(t)) {
      kinds[index] = "page-break";
      prevBlank = true;
      continue;
    }
    // Sections and synopses don't count as text between a blank line and
    // what follows.
    if (t.startsWith("#")) {
      kinds[index] = "section";
      continue;
    }
    if (t.startsWith("=")) {
      kinds[index] = "synopsis";
      continue;
    }

    if (FORCED_SCENE.test(t) || (prevBlank && SCENE_PREFIX.test(t))) {
      kinds[index] = "scene";
    } else if (t.startsWith("!")) {
      kinds[index] = "action";
    } else if (t.startsWith("~")) {
      kinds[index] = "lyric";
    } else if (t.startsWith(">")) {
      kinds[index] = t.length > 1 && t.endsWith("<") ? "centered" : "transition";
    } else if (prevBlank && nextBlank && isTransition(t)) {
      kinds[index] = "transition";
    } else if (t.startsWith("@") || (prevBlank && !nextBlank && isCharacterCue(t))) {
      kinds[index] = "character";
      // The speech runs to the next blank line. A line of two or more
      // spaces is a blank line inside it.
      while (v < visible.length) {
        const line = visible[v];
        const lt = line.text.trim();
        if (lt === "" && line.text.length < 2) break;
        kinds[line.index] = lt.startsWith("(") && lt.endsWith(")") ? "parenthetical" : "dialogue";
        v++;
      }
    } else {
      kinds[index] = "action";
    }
    prevBlank = false;
  }
  return { kinds, hidden };
}

const STYLED_KINDS = [
  "title", "scene", "character", "dialogue", "parenthetical", "transition",
  "centered", "lyric", "section", "synopsis", "page-break", "comment",
];
const lineDecorations = Object.fromEntries(
  STYLED_KINDS.map((kind) => [kind, Decoration.line({ class: `cm-fountain-${kind}` })])
);
const hiddenMark = Decoration.mark({ class: "cm-fountain-comment" });

function decorate(doc) {
  const lines = doc.toString().split("\n");
  const { kinds, hidden } = analyse(lines);
  const builder = new RangeSetBuilder();
  let pos = 0;
  lines.forEach((line, i) => {
    const decoration = lineDecorations[kinds[i]];
    if (decoration) builder.add(pos, pos, decoration);
    for (const [from, to] of hidden[i]) builder.add(pos + from, pos + to, hiddenMark);
    pos += line.length + 1;
  });
  return builder.finish();
}

const fountainField = StateField.define({
  create: (state) => decorate(state.doc),
  update: (decorations, tr) => (tr.docChanged ? decorate(tr.state.doc) : decorations),
  provide: (field) => EditorView.decorations.from(field),
});

export function fountainDecorations(state) {
  return state.field(fountainField);
}

const muted = { light: "#6a737d", dark: "#8b949e" };

const fountainTheme = EditorView.baseTheme({
  ".cm-fountain-scene": { fontWeight: "bold" },
  ".cm-fountain-section": { fontWeight: "bold" },
  ".cm-fountain-lyric": { fontStyle: "italic" },
  ".cm-fountain-synopsis": { fontStyle: "italic" },
  ".cm-fountain-comment": { fontStyle: "italic" },
  "&light .cm-fountain-character": { color: "#6f42c1" },
  "&dark .cm-fountain-character": { color: "#c678dd" },
  "&light .cm-fountain-transition, &light .cm-fountain-centered": { color: "#005cc5" },
  "&dark .cm-fountain-transition, &dark .cm-fountain-centered": { color: "#61afef" },
  "&light .cm-fountain-title": { color: "#22863a" },
  "&dark .cm-fountain-title": { color: "#98c379" },
  "&light .cm-fountain-section": { color: "#b31d28" },
  "&dark .cm-fountain-section": { color: "#e06c75" },
  "&light .cm-fountain-parenthetical, &light .cm-fountain-synopsis, &light .cm-fountain-comment, &light .cm-fountain-page-break": { color: muted.light },
  "&dark .cm-fountain-parenthetical, &dark .cm-fountain-synopsis, &dark .cm-fountain-comment, &dark .cm-fountain-page-break": { color: muted.dark },
});

// The editor extension for a Fountain document.
export function fountain() {
  return [fountainField, fountainTheme];
}
