import { describe, it, expect } from "vitest";
import { formatForPath, formatOfTab, openFilters, saveFilters, defaultSaveName, isDocumentName, isImageName, sortDropped, printTitle, withExtension } from "./format.js";

describe("printTitle", () => {
  it("is the file's name without its folder or extension", () => {
    expect(printTitle({ file: "C:\\Scripts\\Night Shift.fountain", title: null })).toBe("Night Shift");
    expect(printTitle({ file: "/home/writer/notes.final.md", title: null })).toBe("notes.final");
    expect(printTitle({ file: "/home/writer/README", title: null })).toBe("README");
  });

  it("uses the title of a tab with no file", () => {
    expect(printTitle({ file: null, title: "sides.fountain" })).toBe("sides");
  });

  it("is Untitled for a new tab or none", () => {
    expect(printTitle({ file: null, title: null })).toBe("Untitled");
    expect(printTitle(null)).toBe("Untitled");
  });
});

describe("sortDropped", () => {
  it("splits dropped paths into documents and images, in order, and drops the rest", () => {
    expect(sortDropped([
      "C:\\d\\a.md", "C:\\d\\shot.PNG", "C:\\d\\scene.fountain", "C:\\d\\setup.exe", "C:\\d\\b.jpeg",
    ])).toEqual({
      documents: ["C:\\d\\a.md", "C:\\d\\scene.fountain"],
      images: ["C:\\d\\shot.PNG", "C:\\d\\b.jpeg"],
    });
  });

  it("copes with nothing", () => {
    expect(sortDropped([])).toEqual({ documents: [], images: [] });
    expect(sortDropped(undefined)).toEqual({ documents: [], images: [] });
  });
});

describe("isImageName", () => {
  it("knows the image types the preview can show", () => {
    for (const name of ["a.png", "a.JPG", "a.jpeg", "a.gif", "a.svg", "a.webp", "a.bmp", "a.ico", "a.tif", "a.tiff"]) {
      expect(isImageName(name), name).toBe(true);
    }
    for (const name of ["a.md", "png", "a.png.txt", ""]) {
      expect(isImageName(name), name).toBe(false);
    }
  });
});

describe("formatForPath", () => {
  // Same cases as Format::from_path in crates/markdown-core/src/format.rs.
  it("recognises Fountain files by extension, whatever the case or separators", () => {
    for (const path of [
      "scene.fountain",
      "C:\\Scripts\\Night Shift.FOUNTAIN",
      "/home/writer/draft.spmd",
      "browser:fsa:3:sides.fountain",
    ]) {
      expect(formatForPath(path), path).toBe("fountain");
    }
  });

  it("treats every other path as Markdown", () => {
    for (const path of [
      "notes.md",
      "README",
      "fountain",
      "scene.fountain.md",
      "scripts.fountain/notes.txt",
      "C:\\drafts.fountain\\notes",
      "",
      null,
      undefined,
    ]) {
      expect(formatForPath(path), String(path)).toBe("markdown");
    }
  });
});

describe("formatOfTab", () => {
  it("goes by the file path", () => {
    expect(formatOfTab({ file: "/s/scene.fountain", title: null })).toBe("fountain");
    expect(formatOfTab({ file: "/s/notes.md", title: null })).toBe("markdown");
  });

  it("falls back to the title of a tab with no file, such as a dropped one", () => {
    expect(formatOfTab({ file: null, title: "sides.fountain" })).toBe("fountain");
  });

  it("prefers the file over a stale title", () => {
    expect(formatOfTab({ file: "/s/notes.md", title: "sides.fountain" })).toBe("markdown");
  });

  it("is Markdown for an untitled tab or no tab at all", () => {
    expect(formatOfTab({ file: null, title: null })).toBe("markdown");
    expect(formatOfTab(null)).toBe("markdown");
  });
});

describe("dialog filters", () => {
  it("offers both formats when opening, then everything", () => {
    const names = openFilters().map((f) => f.name);
    expect(names).toEqual(["Documents", "Markdown", "Fountain", "All Files"]);
    expect(openFilters()[0].extensions).toEqual(["md", "markdown", "txt", "fountain", "spmd"]);
  });

  it("puts the tab's own format first when saving", () => {
    expect(saveFilters("markdown").map((f) => f.name)).toEqual(["Markdown", "Fountain", "All Files"]);
    expect(saveFilters("fountain").map((f) => f.name)).toEqual(["Fountain", "Markdown", "All Files"]);
    expect(saveFilters("markdown")[0].extensions).toEqual(["md"]);
    expect(saveFilters("fountain")[0].extensions).toEqual(["fountain"]);
  });
});

describe("defaultSaveName", () => {
  it("is the tab's file when it has one", () => {
    expect(defaultSaveName({ file: "/s/scene.fountain", title: null })).toBe("/s/scene.fountain");
  });

  it("is the title of a dropped file", () => {
    expect(defaultSaveName({ file: null, title: "sides.fountain" })).toBe("sides.fountain");
  });

  it("is untitled.md for a new tab", () => {
    expect(defaultSaveName({ file: null, title: null })).toBe("untitled.md");
    expect(defaultSaveName(null)).toBe("untitled.md");
  });
});

describe("withExtension", () => {
  it("adds the format's extension to a bare name", () => {
    expect(withExtension("draft", "markdown")).toBe("draft.md");
    expect(withExtension("draft", "fountain")).toBe("draft.fountain");
  });

  it("leaves a name that already has an extension alone", () => {
    expect(withExtension("draft.txt", "fountain")).toBe("draft.txt");
  });
});

describe("isDocumentName", () => {
  it("accepts the text formats the app opens", () => {
    for (const name of ["a.md", "a.MARKDOWN", "a.txt", "a.fountain", "a.Spmd"]) {
      expect(isDocumentName(name), name).toBe(true);
    }
  });

  it("rejects everything else", () => {
    for (const name of ["a.png", "fountain", "a.fountain.bak", ""]) {
      expect(isDocumentName(name), name).toBe(false);
    }
  });
});
