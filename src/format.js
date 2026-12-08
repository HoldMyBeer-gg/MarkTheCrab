// Which document format a tab holds and what follows from it in the file
// dialogs. The format is chosen by file name alone, the same way as
// Format::from_path in crates/markdown-core/src/format.rs. No DOM here so it
// can be tested.

const FORMATS = {
  markdown: { label: "Markdown", open: ["md", "markdown", "txt"], save: "md" },
  fountain: { label: "Fountain", open: ["fountain", "spmd"], save: "fountain" },
};

const ALL_FILES = { name: "All Files", extensions: ["*"] };

function extensionOf(path) {
  if (typeof path !== "string") return "";
  const name = path.split(/[\\/]/).pop();
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

// "markdown" or "fountain". Anything unrecognised is Markdown.
export function formatForPath(path) {
  return FORMATS.fountain.open.includes(extensionOf(path)) ? "fountain" : "markdown";
}

// A tab with no file can still carry a name: a file dropped on the browser
// build has no path, only a title.
export function formatOfTab(tab) {
  return formatForPath(tab?.file || tab?.title);
}

export function openFilters() {
  const each = Object.values(FORMATS);
  return [
    { name: "Documents", extensions: each.flatMap((f) => f.open) },
    ...each.map((f) => ({ name: f.label, extensions: f.open })),
    ALL_FILES,
  ];
}

// The tab's own format first, so the dialog suggests its extension.
export function saveFilters(format) {
  const own = FORMATS[format] ?? FORMATS.markdown;
  const others = Object.values(FORMATS).filter((f) => f !== own);
  return [
    ...[own, ...others].map((f) => ({ name: f.label, extensions: [f.save] })),
    ALL_FILES,
  ];
}

export function defaultSaveName(tab) {
  return tab?.file || tab?.title || "untitled.md";
}

// `name` with the format's extension, unless it already has one.
export function withExtension(name, format) {
  if (/\.\w+$/.test(name)) return name;
  return `${name}.${(FORMATS[format] ?? FORMATS.markdown).save}`;
}

// Whether a dropped file is a document to open, going by its name.
export function isDocumentName(name) {
  const ext = extensionOf(name);
  return Object.values(FORMATS).some((f) => f.open.includes(ext));
}

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "tif", "tiff"];

export function isImageName(name) {
  return IMAGE_EXTENSIONS.includes(extensionOf(name));
}

// Paths dropped on the window, split into the documents to open and the
// images to insert. Anything else is ignored.
export function sortDropped(paths) {
  const all = paths ?? [];
  return {
    documents: all.filter(isDocumentName),
    images: all.filter(isImageName),
  };
}

// The name a printed copy should carry: the print dialog offers it as the
// PDF's file name. The file's own name, without folder or extension.
export function printTitle(tab) {
  const name = (tab?.file || tab?.title || "").split(/[\\/]/).pop();
  if (!name) return "Untitled";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}
