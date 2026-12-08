import { createEditor, createDocState, activateState, reloadedDocState, docFormat, setDocFormat, formatEffects, getContent, setNightMode, setLineNumbers, setWordWrap, setFontSize, setFontFamily, setSpellcheck, setEmoji, wrapSelection, insertAtCursor, insertAtLineStart, getWordCount, editorUndo, editorRedo, openFind } from "./editor.js";
import hljs from "./hljs-setup.js";
import { Mascot } from "./mascot.js";

// Make hljs available globally for preview highlighting
window.hljs = hljs;

import { invoke, convertFileSrc, dialog, event as tauriEvent, currentWindow, isBrowser } from "./runtime.js";
import { isMobilePlatform, parentDir, joinPath, encodeMarkdownUrl, rebaseDocumentsPath, bytesToBase64, quoteMarkdownTitle } from "./util.js";
import { scopeThemeCss } from "./theme-scope.js";
import { scopeDocumentCss } from "./doc-css.js";
import { mermaidThemeFor } from "./mermaid-theme.js";
import { searchEmoji } from "./emoji.js";
import { EMOJI_GROUPS } from "./emoji-data.js";
import { parseFontSetting, fontSettingValue, fontStack, selectValue, filterFamilies, previewFontCss } from "./fonts.js";
import { saveTab, saveTabAs, reloadTab, statAll, findTabByPath, createPauseGate, wrapDialogs } from "./tab-io.js";
import { formatForPath, formatOfTab, openFilters, saveFilters, defaultSaveName, withExtension, isDocumentName, isImageName, sortDropped, printTitle } from "./format.js";

// Raised while a save/open is mid-flight or any native dialog is up, so the
// focus event from a closing sheet can't start an external-change check that
// races the write (and asks you to reload the file you just saved). Every
// dialog below goes through the gate.
const watchGate = createPauseGate();
const { open, save, message, ask } = wrapDialogs(dialog, watchGate);

// State
let editor;
// The active document's fields are mirrored into these globals so the many
// callers that read them (save, preview image base, etc.) need no rewrite.
// They are kept in sync with the active tab on every switch.
let currentFile = null;
let currentFileMtime = null; // ms since epoch, for external-change detection
let isModified = false;
let settings = {};

// ────── TABS ──────────────────────────────────────────────────────
// Each open document is a tab. A tab owns its own CodeMirror EditorState
// (isolated undo history, selection and content) plus file metadata. The
// live editor view shows the active tab; inactive tabs live in `state`.
let tabs = [];
let activeTabId = null;
let tabSeq = 0;
// Set while swapping the editor to another tab's state, so the swap isn't
// mistaken for a user edit (which would mark the incoming tab modified).
let suppressChange = false;
let previewVisible = true;
let renderTimeout = null;
let platformName = "desktop";
let isMobile = false; // iOS/Android: no native save-as picker, sandboxed fs

// Elements
const previewEl = document.getElementById("preview");
const previewPane = document.getElementById("preview-pane");
const editorPane = document.getElementById("editor-pane");
const mainEl = document.getElementById("main");
const toolbarEl = document.getElementById("toolbar");
const statusbarEl = document.getElementById("statusbar");
const tabbarEl = document.getElementById("tabbar");
const tabListEl = document.getElementById("tab-list");
const tabNewBtn = document.getElementById("tab-new");

// Status bar elements
const statusFile = document.getElementById("status-file");
const statusModified = document.getElementById("status-modified");
const statusCursor = document.getElementById("status-cursor");
const statusWords = document.getElementById("status-words");
const statusChars = document.getElementById("status-chars");

// Theme CSS cache (scoped source text per theme name)
const themeCache = {};
let currentThemeLink = null;

async function init() {
  // Detect the platform up front so the file UI (save, image picking) can
  // branch: iOS has no native save-as path picker and a sandboxed fs.
  try {
    platformName = await invoke("platform");
  } catch (_) {
    platformName = "desktop";
  }
  isMobile = isMobilePlatform(platformName);
  document.documentElement.dataset.mtcPlatform = platformName;

  // On mobile there's no print dialog; the print action opens the native
  // share sheet (which offers Print / Save to PDF), so label it as Share.
  if (isMobile) {
    const printBtn = document.querySelector('[data-action="print"]');
    if (printBtn) {
      printBtn.title = "Share";
      printBtn.setAttribute("aria-label", "Share");
    }
  }

  // Load settings from Rust backend
  settings = await invoke("load_settings");

  // Create CodeMirror editor
  editor = createEditor(document.getElementById("editor"), {
    onChange: onContentChange,
    onCursorChange: onCursorChange,
  });

  // Apply settings
  applySettings();

  // Set up toolbar
  setupToolbar();

  // Set up keyboard shortcuts
  setupShortcuts();

  // Set up resizer
  setupResizer();

  // Set up dialogs
  setupDialogs();

  // Keep preview links from navigating the webview away (and nuking the app)
  setupPreviewLinks();

  // Set up drag-drop
  setupDragDrop();

  // Set up clipboard image paste
  setupClipboardPaste();

  // Notice files edited outside the app (on focus + slow poll)
  setupExternalChangeWatch();

  // Guard window close against unsaved changes
  setupCloseGuard();

  // Native menu wiring (Tauri only)
  setupMenuEvents();

  // Populate recent-files dropdown from settings
  refreshRecentFiles();

  // Mascot: empty-state overlay + first-launch welcome
  setupMascot();

  // Tabs: start with one empty Untitled tab backed by the live editor.
  initTabs();
  setupTabBar();

  // Open file passed via CLI args, file-association double-click, or
  // `open foo.md` on macOS. Falls back to welcome dialog on first launch.
  const opened = await maybeOpenStartupFile();
  if (!opened) {
    maybeShowWelcome();
    updatePreview("");
  }
}

async function maybeOpenStartupFile() {
  if (isBrowser) return false;
  try {
    const path = await invoke("take_pending_open_file");
    if (path) {
      await loadFile(path);
      return true;
    }
  } catch (_) {
    /* ignore */
  }
  return false;
}

// ────── MASCOT LAYER ──────────────────────────────────────────────
// See handoff/README.md for the full placement rationale.

let thinkingTimer = null;

function setupMascot() {
  refreshEmptyMascot();
}

function refreshEmptyMascot() {
  const host = document.getElementById("editor-mascot");
  if (!host) return;
  const empty = !currentFile && !getContent(editor).trim();
  if (empty) {
    if (!host.querySelector(".mascot")) {
      Mascot.show(host, "sleepy", { size: 180 });
    }
    host.classList.add("visible");
  } else if (host.classList.contains("visible")) {
    host.classList.remove("visible");
    // Wait for the fade, then clear the DOM, but only if still non-empty.
    setTimeout(() => {
      if (!(!currentFile && !getContent(editor).trim())) {
        host.innerHTML = "";
      }
    }, 400);
  }
}

async function maybeShowWelcome() {
  try {
    const s = settings && settings.recent_files ? settings : await invoke("load_settings");
    const first = !s.recent_files || s.recent_files.length === 0;
    if (!first) return;
    const dialog = document.getElementById("welcome-dialog");
    if (!dialog) return;
    Mascot.show("#welcome-mascot", "excited", { size: 140 });
    dialog.showModal();
    const go = document.getElementById("welcome-go");
    if (go) go.onclick = () => dialog.close();
  } catch (_) {
    /* ignore */
  }
}

// Listen scoped to this window when possible. The native menu and the Rust
// open/close events are emitted to a single window (emit_to), so each window
// must register its own scoped listener; a plain global `event.listen` is an
// "Any" sniffer that would fire in every window. Falls back to the global
// listener (single-window behavior) if the current window isn't available.
function listenScoped(event, handler) {
  if (currentWindow) return currentWindow.listen(event, handler);
  return tauriEvent.listen(event, handler);
}

async function setupMenuEvents() {
  if (!tauriEvent || isBrowser) return;
  await listenScoped("mtc:menu", async (e) => {
    const id = typeof e.payload === "string" ? e.payload : "";
    await dispatchMenu(id);
  });
  await listenScoped("mtc:menu:open-recent", async (e) => {
    const path = typeof e.payload === "string" ? e.payload : null;
    if (path) await openRecent(path);
  });
  await listenScoped("mtc:open-path", async (e) => {
    const path = typeof e.payload === "string" ? e.payload : null;
    if (path) await openRecent(path);
  });
}

async function dispatchMenu(id) {
  switch (id) {
    case "file.new": return newWindow();
    case "file.new_tab": return newFile();
    case "file.open": return openFile();
    case "file.close_tab": if (activeTabId != null) return closeTab(activeTabId); return;
    case "file.close_other_tabs": if (activeTabId != null) return closeOtherTabs(activeTabId); return;
    case "file.save": return saveFile();
    case "file.save_as": return saveFileAs();
    case "file.export_styled": return exportHtml(true);
    case "file.export_raw": return exportHtml(false);
    case "file.print": return printPreview();
    case "file.recent.cleared": return refreshRecentFiles();

    case "edit.undo": editorUndo(editor); return;
    case "edit.redo": editorRedo(editor); return;
    case "edit.find": return openFind(editor);

    case "insert.bold": return wrapSelection(editor, "**");
    case "insert.italic": return wrapSelection(editor, "*");
    case "insert.strike": return wrapSelection(editor, "~~");
    case "insert.h1": return insertAtLineStart(editor, "# ");
    case "insert.h2": return insertAtLineStart(editor, "## ");
    case "insert.h3": return insertAtLineStart(editor, "### ");
    case "insert.h4": return insertAtLineStart(editor, "#### ");
    case "insert.link": {
      const sel = editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to);
      if (sel) document.getElementById("link-text").value = sel;
      document.getElementById("link-dialog").showModal();
      document.getElementById("link-url").focus();
      return;
    }
    case "insert.image": document.getElementById("image-dialog").showModal(); return;
    case "insert.table": document.getElementById("table-dialog").showModal(); return;
    case "insert.hr": return insertAtCursor(editor, "\n\n---\n\n");
    case "insert.code": return wrapSelection(editor, "```\n", "\n```");
    case "insert.ul": return insertAtLineStart(editor, "- ");
    case "insert.ol": return insertAtLineStart(editor, "1. ");
    case "insert.checklist": return insertAtLineStart(editor, "- [ ] ");
    case "insert.quote": return insertAtLineStart(editor, "> ");

    case "view.toggle_preview": return togglePreview();
    case "view.toggle_layout": return toggleLayout();
    case "view.zoom_in": return zoomPreview(0.1);
    case "view.zoom_out": return zoomPreview(-0.1);
    case "view.zoom_reset": return zoomPreview(0);
    case "view.settings": return showSettings();

    case "help.about": return showAbout();

    case "app.quit": return quitApp();
  }
}

async function confirmDiscardUnsaved() {
  if (!isModified) return true;
  return await ask(
    "You have unsaved changes. Close without saving?",
    { title: "Unsaved changes", kind: "warning", okLabel: "Discard", cancelLabel: "Keep editing" }
  );
}

// Quit / window-close guard: any tab with unsaved changes counts.
async function confirmDiscardAllUnsaved() {
  saveActiveTabState(); // flush the live editor into the active tab first
  const dirty = tabs.filter((t) => t.isModified).length;
  if (dirty === 0) return true;
  return await ask(
    dirty > 1
      ? `You have unsaved changes in ${dirty} tabs. Close without saving?`
      : "You have unsaved changes. Close without saving?",
    { title: "Unsaved changes", kind: "warning", okLabel: "Discard", cancelLabel: "Keep editing" }
  );
}

async function quitApp() {
  // quit_app closes every window; each window's close guard
  // (mtc:close-requested) prompts for its own unsaved changes before the app
  // exits, so no pre-check here (it would double-prompt the focused window).
  await invoke("quit_app");
}

async function setupCloseGuard() {
  if (!tauriEvent) return;
  await listenScoped("mtc:close-requested", async () => {
    if (!(await confirmDiscardAllUnsaved())) return;
    await invoke("confirm_close");
  });
}

function applySettings() {
  setNightMode(editor, settings.night_mode);
  setLineNumbers(editor, settings.line_numbers);
  setWordWrap(editor, settings.word_wrap);
  setFontSize(editor, settings.font_size);
  setSpellcheck(editor, settings.spellcheck !== false);
  setEmoji(editor, settings.emoji !== false);

  if (settings.night_mode) {
    document.body.classList.add("night-mode");
  } else {
    document.body.classList.remove("night-mode");
  }

  if (!settings.show_toolbar) toolbarEl.classList.add("hidden");
  if (!settings.show_statusbar) statusbarEl.classList.add("hidden");
  if (!settings.live_preview) togglePreview(false);

  if (settings.vertical_layout) {
    mainEl.classList.remove("horizontal");
    mainEl.classList.add("vertical");
    document.querySelector('[data-action="toggle-layout"]')?.setAttribute("aria-pressed", "true");
  }

  applyTheme(settings.theme);
  applyFormatCss();
  applyCustomCss(settings.custom_css);

  applyFontFamily(settings.font_family);
  applyPreviewFont(settings.preview_font);

  Mascot.configure({
    enabled: settings.show_mascot !== false,
    animations: settings.mascot_animations !== false,
  });

  if (settings.rtl) {
    previewEl.style.direction = "rtl";
  }
}

// Known font-family presets. "default" falls back to the app stylesheet's
// system font; "opendyslexic" enables the embedded OpenDyslexic face.
function applyFontFamily(stored) {
  if (editor) setFontFamily(editor, fontStack(parseFontSetting(stored)));
}

// The preview font goes in its own <style> so it outranks the theme's rules.
function applyPreviewFont(stored) {
  let style = document.getElementById("preview-font-css");
  if (!style) {
    style = document.createElement("style");
    style.id = "preview-font-css";
    document.head.appendChild(style);
  }
  style.textContent = previewFontCss(parseFontSetting(stored), "#preview");
}

// The two font settings share one dropdown layout and the picker dialog.
const FONT_SETTINGS = [
  { selectId: "settings-preview-font-select", key: "preview_font", apply: applyPreviewFont },
  { selectId: "settings-font-select", key: "font_family", apply: applyFontFamily },
];

function setFontSetting(fs, choice) {
  const stored = fontSettingValue(choice);
  settings[fs.key] = stored;
  fs.apply(stored);
  syncFontSelect(fs);
  invoke("update_setting", { key: fs.key, value: stored });
}

// Point a font dropdown at its current font. A chosen system font gets its
// own entry above "Choose a font…". The entry is added and removed, not
// hidden: macOS's native select menu ignores `hidden` on options.
function syncFontSelect(fs) {
  const choice = parseFontSetting(settings[fs.key]);
  const sel = document.getElementById(fs.selectId);
  if (!sel) return;
  let sysOpt = sel.querySelector('option[value="system"]');
  if (choice.kind === "system") {
    if (!sysOpt) {
      sysOpt = document.createElement("option");
      sysOpt.value = "system";
      sel.insertBefore(sysOpt, sel.querySelector('option[value="choose"]'));
    }
    sysOpt.textContent = choice.family;
  } else if (sysOpt) {
    sysOpt.remove();
  }
  sel.value = selectValue(choice);
}

function bindFontSelect(fs) {
  const sel = document.getElementById(fs.selectId);
  if (!sel) return;
  sel.addEventListener("change", async (e) => {
    const value = e.target.value;
    if (value === "system") return; // the font already in use
    if (value === "choose") {
      const family = await chooseFontFamily(parseFontSetting(settings[fs.key]));
      if (family) setFontSetting(fs, { kind: "system", family });
      else syncFontSelect(fs); // cancelled: put the dropdown back
      return;
    }
    setFontSetting(fs, value === "opendyslexic" ? { kind: "bundled", id: "opendyslexic" } : { kind: "default" });
  });
}

let fontFamiliesPromise = null;
function loadFontFamilies() {
  fontFamiliesPromise ??= invoke("list_font_families").catch(() => []);
  return fontFamiliesPromise;
}

// The "Choose a font…" dialog. Resolves to a family name, or null if
// cancelled. Any typed name can be used too: fonts the scan missed, and
// platforms that can't list fonts (browser demo, iOS).
function chooseFontFamily(current) {
  return new Promise((resolve) => {
    const dlg = document.getElementById("font-dialog");
    const search = document.getElementById("font-search");
    const list = document.getElementById("font-list");
    const preview = document.getElementById("font-preview");
    const chooseBtn = document.getElementById("font-choose");
    let families = null; // null while loading
    let shown = [];
    let selected = current.kind === "system" ? current.family : null;

    const select = (family, scroll = false) => {
      selected = family;
      preview.style.fontFamily = family ? fontStack({ kind: "system", family }) : "";
      chooseBtn.disabled = !family;
      for (const li of list.children) {
        const on = li.dataset.family === family;
        li.setAttribute("aria-selected", String(on));
        if (on && scroll) li.scrollIntoView({ block: "nearest" });
      }
    };

    const note = (text) => {
      const li = document.createElement("li");
      li.className = "font-list-empty";
      li.textContent = text;
      return li;
    };

    const render = () => {
      const q = search.value.trim();
      shown = filterFamilies(families || [], q);
      const typed = q && !shown.some((f) => f.toLowerCase() === q.toLowerCase());
      if (typed) shown.unshift(q);
      const items = shown.map((family, i) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.dataset.family = family;
        li.textContent = typed && i === 0 ? `Use \u201c${family}\u201d` : family;
        li.style.fontFamily = fontStack({ kind: "system", family });
        return li;
      });
      if (items.length === 0) {
        items.push(note(families === null ? "Loading fonts…" : "Type a font name"));
      }
      list.replaceChildren(...items);
      const keep = selected && shown.includes(selected) && !q;
      select(keep ? selected : (q ? shown[0] ?? null : selected), true);
    };

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      search.oninput = search.onkeydown = list.onclick = list.ondblclick = null;
      if (dlg.open) dlg.close();
      resolve(val);
    };

    search.value = "";
    search.oninput = render;
    search.onkeydown = (e) => {
      if (e.key === "Escape") {
        // See chooseEmoji: Escape would only clear the search field.
        e.preventDefault();
        finish(null);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (shown.length === 0) return;
        const idx = shown.indexOf(selected);
        const next = e.key === "ArrowDown" ? Math.min(idx + 1, shown.length - 1) : Math.max(idx - 1, 0);
        select(shown[next], true);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (selected) finish(selected);
      }
    };
    list.onclick = (e) => {
      const li = e.target.closest("li[data-family]");
      if (li) select(li.dataset.family);
    };
    list.ondblclick = (e) => {
      const li = e.target.closest("li[data-family]");
      if (li) finish(li.dataset.family);
    };
    chooseBtn.onclick = () => { if (selected) finish(selected); };
    document.getElementById("font-cancel").onclick = () => finish(null);
    dlg.addEventListener("close", () => finish(null), { once: true });

    render();
    dlg.showModal();
    search.focus();
    loadFontFamilies().then((names) => {
      if (settled) return;
      families = names;
      render();
    });
  });
}

const KNOWN_THEMES = new Set([
  "dark", "foghorn", "github", "handwriting", "markdown",
  "metro-vibes", "metro-vibes-dark", "modern", "solarized-dark", "solarized-light",
]);

async function applyTheme(themeName) {
  if (!KNOWN_THEMES.has(themeName)) themeName = "github";
  if (currentThemeLink) {
    currentThemeLink.remove();
    currentThemeLink = null;
  }
  let scoped = themeCache[themeName];
  if (scoped == null) {
    const res = await fetch(`themes/${themeName}.css`);
    scoped = scopeThemeCss(await res.text(), "#preview", { paneScope: "#preview-pane" });
    themeCache[themeName] = scoped;
  }
  const style = document.createElement("style");
  style.id = "theme-css";
  style.textContent = scoped;
  // The theme loads asynchronously; keep it ahead of the format layout and
  // the document's own <style> rules so those win ties, whichever arrives
  // first.
  const later = document.getElementById("format-css") ?? document.getElementById("doc-css");
  document.head.insertBefore(style, later);
  currentThemeLink = style;
}

// Layout a format needs whatever the theme: the screenplay page for
// Fountain. Scoped like a theme, so its rules outrank the theme's by one
// class and only reach the preview. Markdown needs none.
async function applyFormatCss() {
  if (document.getElementById("format-css")) return;
  const res = await fetch("styles/fountain.css");
  const style = document.createElement("style");
  style.id = "format-css";
  style.textContent = scopeThemeCss(await res.text(), "#preview", { paneScope: "#preview-pane" });
  document.head.insertBefore(style, document.getElementById("doc-css"));
}


function onContentChange(content) {
  if (suppressChange) return;
  setActiveModified(true);

  // Debounce preview rendering
  clearTimeout(renderTimeout);
  renderTimeout = setTimeout(() => updatePreview(content), 150);

  // Update word count
  const { words, chars } = getWordCount(editor);
  statusWords.textContent = `${words} words`;
  statusChars.textContent = `${chars} chars`;

  // Mascot: first keystroke dismisses the sleepy overlay (and welcome card).
  refreshEmptyMascot();
  const welcome = document.getElementById("welcome-dialog");
  if (welcome && welcome.open) welcome.close();
}

function onCursorChange(line, col) {
  statusCursor.textContent = `Ln ${line}, Col ${col}`;
}

let _renderGen = 0;
async function updatePreview(content) {
  if (!previewVisible) return;
  const gen = ++_renderGen;

  // Schedule a "thinking" mascot in the preview corner if render takes
  // longer than 400ms. Cancelled below if render finishes faster.
  clearTimeout(thinkingTimer);
  thinkingTimer = setTimeout(() => {
    const corner = document.getElementById("preview-mascot");
    if (!corner) return;
    Mascot.show(corner, "thinking", { size: 48, blink: false });
    corner.classList.add("visible");
  }, 400);

  const format = docFormat(editor.state);
  const [html, css] = await invoke("render_document", { text: content, format });
  if (gen !== _renderGen) return;
  previewEl.innerHTML = html;
  previewPane.dataset.format = format;
  applyDocumentCss(css);

  resolvePreviewImageSrcs();

  // Code highlighting, math and diagrams belong to Markdown. In a screenplay
  // two dollar signs on a line are two prices, not a formula.
  if (format === "markdown") await renderMarkdownExtras();

  // Render done: cancel the pending thinking mascot or hide it if shown.
  clearTimeout(thinkingTimer);
  const corner = document.getElementById("preview-mascot");
  if (corner && corner.classList.contains("visible")) {
    corner.classList.remove("visible");
    setTimeout(() => {
      if (!corner.classList.contains("visible")) corner.innerHTML = "";
    }, 320);
  }
}

async function renderMarkdownExtras() {
  // Highlight code blocks (skip mermaid/katex/math: those are replaced by
  // their own render passes and shouldn't be syntax-coloured first)
  previewEl.querySelectorAll("pre code").forEach((block) => {
    if (!window.hljs) return;
    if (
      block.classList.contains("language-mermaid") ||
      block.classList.contains("lang-mermaid") ||
      block.classList.contains("language-katex") ||
      block.classList.contains("lang-katex") ||
      block.classList.contains("language-math") ||
      block.classList.contains("lang-math")
    ) {
      return;
    }
    window.hljs.highlightElement(block);
  });

  renderFencedKatex();
  renderMathInPreview();
  await renderMermaidInPreview();
}

// ────── Lazy fenced-block rendering (KaTeX + Mermaid) ─────────────
// Docs with thousands of `$$` or ```katex / ```mermaid fences used to
// block the main thread for seconds while every block rendered up
// front. Now each fenced block becomes a placeholder and only renders
// when it scrolls into (or near) the viewport. A source-text cache
// makes repeated formulas/diagrams nearly free.

// The document's own <style> blocks, scoped to the preview (see doc-css.js).
let lastDocCss = null;
function applyDocumentCss(css) {
  if (css === lastDocCss) return;
  lastDocCss = css;
  let style = document.getElementById("doc-css");
  if (!style) {
    style = document.createElement("style");
    style.id = "doc-css";
    document.head.appendChild(style);
  }
  style.textContent = scopeDocumentCss(css, "#preview", { paneScope: "#preview-pane" });
}

const katexCache = new Map(); // source → rendered HTML
const mermaidCache = new Map();
const CACHE_MAX = 1000;

function cachePut(map, key, value) {
  if (map.size >= CACHE_MAX) {
    map.delete(map.keys().next().value);
  }
  map.set(key, value);
}

function getLazyObserver() {
  if (!getLazyObserver._o) {
    getLazyObserver._o = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const target = entry.target;
          getLazyObserver._o.unobserve(target);
          if (!document.contains(target)) continue;
          const render = target.__mtcLazyRender;
          if (render) render();
        }
      },
      { root: previewPane, rootMargin: "400px 0px" }
    );
  }
  return getLazyObserver._o;
}

let katexPromise = null;
function loadKatex() {
  if (!katexPromise) {
    katexPromise = import("katex").then((m) => m.default);
  }
  return katexPromise;
}

// Render fenced ```katex / ```math blocks as display-mode KaTeX, lazily.
async function renderFencedKatex() {
  const blocks = previewEl.querySelectorAll(
    "pre code.language-katex, pre code.lang-katex, pre code.language-math, pre code.lang-math"
  );
  if (blocks.length === 0) return;

  // Swap every fenced block for a placeholder container up front. The
  // actual katex.render calls happen on viewport entry. This keeps the
  // first paint fast even when the doc has thousands of math blocks.
  const observer = getLazyObserver();
  let katex = null;
  for (const block of blocks) {
    const pre = block.parentElement;
    const source = block.textContent;
    const container = document.createElement("div");
    container.className = "katex-block katex-pending";
    container.style.minHeight = "1.6em"; // reserve some space
    pre.replaceWith(container);

    container.__mtcLazyRender = async () => {
      container.classList.remove("katex-pending");
      container.style.minHeight = "";
      const cached = katexCache.get(source);
      if (cached != null) {
        container.innerHTML = cached;
        return;
      }
      try {
        if (!katex) katex = await loadKatex();
      } catch (err) {
        console.warn("KaTeX failed to load:", err);
        return;
      }
      try {
        katex.render(source, container, { displayMode: true, throwOnError: false });
        cachePut(katexCache, source, container.innerHTML);
      } catch (err) {
        renderMascotErrorCard(container, "KaTeX error", err);
      }
    };
    observer.observe(container);
  }
}

// Strip script elements and event-handler attributes from an SVG string.
// Mermaid's securityLevel:"strict" runs DOMPurify internally, but defence-in-depth
// is cheap and mermaid has had several XSS CVEs in past releases.
function sanitizeSvg(svgString) {
  const div = document.createElement("div");
  div.innerHTML = svgString;
  div.querySelectorAll("script").forEach((el) => el.remove());
  div.querySelectorAll("*").forEach((el) => {
    [...el.attributes].forEach((attr) => {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
    });
  });
  return div.innerHTML;
}

// Mermaid diagrams from ```mermaid fenced blocks. Same lazy strategy.
let mermaidPromise = null;
let mermaidTheme = null; // theme mermaid was last initialized with
let mermaidBlockCounter = 0;
async function renderMermaidInPreview() {
  const blocks = previewEl.querySelectorAll(
    "pre code.language-mermaid, pre code.lang-mermaid"
  );
  if (blocks.length === 0) return;

  const observer = getLazyObserver();
  let mermaid = null;
  for (const block of blocks) {
    const pre = block.parentElement;
    const source = block.textContent;
    const container = document.createElement("div");
    container.className = "mermaid mermaid-pending";
    container.style.minHeight = "40px";
    pre.replaceWith(container);

    container.__mtcLazyRender = async () => {
      container.classList.remove("mermaid-pending");
      container.style.minHeight = "";
      // Match the preview behind the diagram, not the app's night mode:
      // a dark preview theme on a light app is common.
      const theme = mermaidThemeFor([
        getComputedStyle(previewEl).backgroundColor,
        getComputedStyle(previewPane).backgroundColor,
      ]);
      const cacheKey = `${theme}\n${source}`;
      const cached = mermaidCache.get(cacheKey);
      if (cached != null) {
        container.innerHTML = cached;
        return;
      }
      if (!mermaidPromise) {
        mermaidPromise = import("mermaid").then(({ default: m }) => m);
      }
      try {
        if (!mermaid) mermaid = await mermaidPromise;
      } catch (err) {
        console.warn("Mermaid failed to load:", err);
        return;
      }
      if (mermaidTheme !== theme) {
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme });
        mermaidTheme = theme;
      }
      const id = `mtc-mermaid-${++mermaidBlockCounter}`;
      try {
        const { svg } = await mermaid.render(id, source);
        document.getElementById(`d${id}`)?.remove();
        const safeSvg = sanitizeSvg(svg);
        container.innerHTML = safeSvg;
        cachePut(mermaidCache, cacheKey, safeSvg);
      } catch (err) {
        document.getElementById(`d${id}`)?.remove();
        renderMascotErrorCard(container, "Mermaid parse error", err);
      }
    };
    observer.observe(container);
  }
}

// Shared helper: replaces a silent tooltip with an inline mascot-led error.
function renderMascotErrorCard(host, title, err) {
  const msg = String(err && err.message ? err.message : err);
  host.className = "mascot-error-card";
  host.innerHTML = "";
  host.appendChild(Mascot.build("error", 56));
  const body = document.createElement("div");
  body.className = "mascot-error-body";
  const titleEl = document.createElement("div");
  titleEl.className = "mascot-error-title";
  titleEl.textContent = title;
  const msgEl = document.createElement("div");
  msgEl.className = "mascot-error-msg";
  msgEl.textContent = msg;
  body.appendChild(titleEl);
  body.appendChild(msgEl);
  host.appendChild(body);
}

// KaTeX auto-render. Lazily loads the library on first use so docs without
// math don't pay the ~300 kB cost. Delimiters chosen to match Pandoc/Typora
// conventions.
async function renderMathInPreview() {
  if (!/\$|\\\(|\\\[/.test(previewEl.textContent)) return;
  try {
    const { default: renderMathInElement } = await import(
      "katex/contrib/auto-render/auto-render.js"
    );
    renderMathInElement(previewEl, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false },
        { left: "$", right: "$", display: false },
      ],
      throwOnError: false,
      ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
    });
  } catch (err) {
    console.warn("KaTeX render failed:", err);
  }
}

// Rewrite <img src="..."> in the preview so local paths (relative to the
// current markdown file, or absolute filesystem paths) load through Tauri's
// asset protocol. Remote URLs and data/blob URLs pass through untouched.
function resolvePreviewImageSrcs() {
  const baseDir = currentFile ? parentDir(currentFile) : null;
  previewEl.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src");
    if (!src) return;
    if (/^(https?:|data:|blob:|asset:|tauri:|https?:\/\/asset\.localhost)/i.test(src)) return;
    let abs;
    if (src.startsWith("/") || /^[A-Za-z]:[\\/]/.test(src)) {
      abs = src;
    } else if (baseDir) {
      abs = joinPath(baseDir, src);
    } else {
      return;
    }
    try {
      img.src = convertFileSrc(abs);
    } catch (_) {
      /* leave original src */
    }
  });
}

// ────── Tab management ─────────────────────────────────────────────

function initTabs() {
  const t = newTab();
  t.state = editor.state; // back the first tab with the live (empty) state
  tabs = [t];
  activeTabId = t.id;
  renderTabs();
}

function activeTab() {
  return tabs.find((t) => t.id === activeTabId) || null;
}

function tabTitle(t) {
  if (t.file) return t.file.split(/[\\/]/).pop();
  return t.title || "Untitled";
}

function editorScroller() {
  return document.querySelector("#editor .cm-scroller");
}

// Snapshot the live editor (content, selection, scroll) and the active-tab
// mirror globals back into the active tab object before we switch away.
function saveActiveTabState() {
  const t = activeTab();
  if (!t) return;
  t.state = editor.state;
  const scroller = editorScroller();
  t.scrollTop = scroller ? scroller.scrollTop : 0;
  t.file = currentFile;
  t.mtime = currentFileMtime;
  t.isModified = isModified;
}

// Make `t` the active tab: swap the editor to its state, mirror its metadata
// into the globals, and refresh status bar + preview. Assumes any outgoing
// tab has already been saved (or there is none).
function mountTab(t) {
  activeTabId = t.id;
  currentFile = t.file;
  currentFileMtime = t.mtime;
  isModified = t.isModified;

  suppressChange = true;
  activateState(editor, t.state);
  suppressChange = false;
  const scroller = editorScroller();
  if (scroller) {
    scroller.scrollTop = t.scrollTop || 0;
    requestAnimationFrame(() => { scroller.scrollTop = t.scrollTop || 0; });
  }

  statusFile.textContent = tabTitle(t);
  statusModified.classList.toggle("hidden", !t.isModified);
  updateCursorStatus();
  updateWordCountStatus();
  invoke("set_current_file", { path: t.file });
  updatePreview(getContent(editor));
  renderTabs();
  refreshEmptyMascot();
  editor.focus();
}

function newTab({ file = null, mtime = null, content = "", title = null } = {}) {
  return {
    id: ++tabSeq,
    file,
    mtime,
    title,
    isModified: false,
    state: createDocState(content, formatForPath(file || title)),
    scrollTop: 0,
  };
}

// Bring a tab's editor language and preview in line with its file name,
// which Save As can change: notes.md saved as scene.fountain is a screenplay
// from then on.
function syncTabFormat(t) {
  const format = formatOfTab(t);
  if (t.id !== activeTabId) {
    if (docFormat(t.state) !== format) {
      t.state = t.state.update({ effects: formatEffects(format) }).state;
    }
    return;
  }
  if (docFormat(editor.state) === format) return;
  setDocFormat(editor, format);
  updatePreview(getContent(editor));
}

// Open a brand-new document in a fresh tab and focus it.
function openInNewTab(opts) {
  saveActiveTabState();
  const t = newTab(opts);
  tabs.push(t);
  mountTab(t);
  return t;
}

function activateTab(id) {
  if (id === activeTabId) return;
  const t = tabs.find((x) => x.id === id);
  if (!t) return;
  saveActiveTabState();
  mountTab(t);
}

function cycleTab(dir) {
  if (tabs.length < 2) return;
  const idx = tabs.findIndex((t) => t.id === activeTabId);
  const next = tabs[(idx + dir + tabs.length) % tabs.length];
  activateTab(next.id);
}

async function closeTab(id) {
  if (!tabs.some((t) => t.id === id)) return;

  // Bring the tab to the front so the discard prompt is about a visible doc.
  if (id !== activeTabId) activateTab(id);
  if (!(await confirmDiscardUnsaved())) return;
  // Tabs may have changed while the prompt was up; re-find by id.
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx === -1) return;
  if (id !== activeTabId) activateTab(id);

  tabs.splice(idx, 1);
  if (tabs.length === 0) {
    const t = newTab();
    tabs.push(t);
    activeTabId = null;
    mountTab(t);
    return;
  }
  activeTabId = null; // force mountTab to perform the swap
  mountTab(tabs[Math.min(idx, tabs.length - 1)]);
}

async function closeOtherTabs(keepId) {
  // Snapshot ids now; closeTab mutates `tabs` as it goes. A cancelled
  // discard prompt leaves its tab in place. Stop there so the user doesn't
  // keep re-answering prompts for tabs they already said to keep.
  const targets = tabs.filter((t) => t.id !== keepId).map((t) => t.id);
  for (const id of targets) {
    if (!tabs.some((t) => t.id === id)) continue;
    await closeTab(id);
    if (tabs.some((t) => t.id === id)) return;
  }
}

// Reflect the active tab's modified flag into globals, status bar and the
// tab's dot without a full re-render.
function setActiveModified(on) {
  isModified = on;
  const t = activeTab();
  if (t) t.isModified = on;
  statusModified.classList.toggle("hidden", !on);
  const dot = tabListEl?.querySelector(`.tab[data-tab-id="${activeTabId}"] .tab-dot`);
  if (dot) dot.classList.toggle("visible", on);
}

function updateWordCountStatus() {
  const { words, chars } = getWordCount(editor);
  statusWords.textContent = `${words} words`;
  statusChars.textContent = `${chars} chars`;
}

function updateCursorStatus() {
  const pos = editor.state.selection.main.head;
  const line = editor.state.doc.lineAt(pos);
  statusCursor.textContent = `Ln ${line.number}, Col ${pos - line.from + 1}`;
}

function renderTabs() {
  if (!tabListEl) return;
  tabListEl.innerHTML = "";
  for (const t of tabs) {
    const isActive = t.id === activeTabId;
    const modified = isActive ? isModified : t.isModified;

    const el = document.createElement("div");
    el.className = "tab" + (isActive ? " active" : "");
    el.setAttribute("role", "tab");
    el.setAttribute("aria-selected", String(isActive));
    el.dataset.tabId = String(t.id);
    el.title = t.file || tabTitle(t);
    // Without this the tab's accessible name folds in its close button's
    // label ("x.md Close x.md") on some engines, so name-based automation
    // and screen readers saw active and inactive tabs differently.
    el.setAttribute("aria-label", tabTitle(t));

    const label = document.createElement("span");
    label.className = "tab-label";
    label.textContent = tabTitle(t);
    el.appendChild(label);

    const dot = document.createElement("span");
    dot.className = "tab-dot" + (modified ? " visible" : "");
    dot.setAttribute("aria-hidden", "true");
    el.appendChild(dot);

    const close = document.createElement("button");
    close.className = "tab-close";
    close.type = "button";
    close.setAttribute("aria-label", `Close ${tabTitle(t)}`);
    close.textContent = "×";
    el.appendChild(close);

    tabListEl.appendChild(el);
  }
}

function setupTabBar() {
  tabListEl.addEventListener("click", (e) => {
    const tabEl = e.target.closest(".tab");
    if (!tabEl) return;
    const id = parseInt(tabEl.dataset.tabId, 10);
    if (e.target.closest(".tab-close")) {
      closeTab(id);
    } else {
      activateTab(id);
    }
  });
  // Middle-click closes a tab.
  tabListEl.addEventListener("auxclick", (e) => {
    if (e.button !== 1) return;
    const tabEl = e.target.closest(".tab");
    if (!tabEl) return;
    e.preventDefault();
    closeTab(parseInt(tabEl.dataset.tabId, 10));
  });
  if (tabNewBtn) tabNewBtn.addEventListener("click", () => newFile());
}

// File operations
async function newFile() {
  openInNewTab();
}

// Open a brand-new window (Cmd+N). The browser build has no concept of OS
// windows, so it falls back to a new tab.
async function newWindow() {
  if (isBrowser) { newFile(); return; }
  try {
    await invoke("new_window");
  } catch (_) {
    newFile();
  }
}

async function openFile() {
  const path = await open({ filters: openFilters() });
  if (!path) return;
  try {
    await loadFile(path);
  } catch (e) {
    await message(`Couldn't open file: ${e}`, { title: "Open failed", kind: "error" });
  }
}

function loadFile(path) {
  return watchGate.during(() => loadFileNow(path));
}

async function loadFileNow(path) {
  // Already open (however the path is spelled)? Just switch to that tab.
  const existing = await findTabByPath(tabs, path, samePath);
  if (existing) {
    activateTab(existing.id);
    await refreshRecentFiles();
    return;
  }

  const [content, mtime] = await invoke("read_file_with_mtime", { path });

  // If the active tab is a pristine empty Untitled, load into it rather than
  // leaving an empty tab behind (covers the very first open after launch).
  saveActiveTabState();
  const cur = activeTab();
  if (cur && !cur.file && !cur.isModified && getContent(editor).trim() === "") {
    Object.assign(cur, {
      file: path, mtime, title: null, isModified: false, scrollTop: 0,
      state: createDocState(content, formatForPath(path)),
    });
    activeTabId = null; // force mountTab to perform the swap
    mountTab(cur);
    await refreshRecentFiles();
    return;
  }

  openInNewTab({ file: path, mtime, content });
  await refreshRecentFiles();
}

async function refreshRecentFiles() {
  const select = document.getElementById("recent-select");
  if (!select) return;
  try {
    settings = await invoke("load_settings");
  } catch (_) {
    return;
  }
  const list = settings.recent_files || [];
  select.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = list.length ? "Recent…" : "No recent files";
  select.appendChild(placeholder);
  for (const p of list) {
    const opt = document.createElement("option");
    opt.value = p;
    opt.textContent = p.split(/[\\/]/).pop();
    opt.title = p;
    select.appendChild(opt);
  }
  select.disabled = list.length === 0;
  select.value = "";

  if (!isBrowser) {
    try { await invoke("refresh_recent_menu"); } catch (_) { /* desktop-only */ }
  }
}

async function openRecent(path) {
  const resolved = await rebaseMobilePath(path);
  try {
    await loadFile(resolved);
  } catch (err) {
    await message(`Could not open ${resolved}: ${err}`, { title: "Open failed", kind: "error" });
  }
}

// iOS regenerates the app's sandbox container UUID on every reinstall, so a
// stored absolute path under .../Documents/ goes stale after a new build.
// Everything after the last "/Documents/" is stable, so re-base the tail
// onto the live Documents directory. No-op on desktop.
async function rebaseMobilePath(path) {
  if (!isMobile) return path;
  if (!path.includes("/Documents/")) return path;
  try {
    const dir = await invoke("documents_dir");
    return rebaseDocumentsPath(path, dir);
  } catch (_) {
    return path;
  }
}

// The live text of a tab: the editor for the active one, its stored state
// otherwise.
function tabContent(t) {
  return t.id === activeTabId ? getContent(editor) : t.state.doc.toString();
}

const writeFile = (path, content) => invoke("write_file_with_mtime", { path, content });
// One file can arrive spelled differently (Windows case and separators, a CLI
// arg vs a dialog pick), so ask the OS whether two paths are the same file.
const samePath = (a, b) => a === b || invoke("same_file", { a, b }).catch(() => false);
const statMtime = (path) => invoke("stat_mtime", { path });

async function saveFile() {
  saveActiveTabState();
  const t = activeTab();
  if (!t) return;
  if (!t.file) return saveFileAs();

  // The tab, its path and content are captured up front (inside saveTab), so
  // switching tabs mid-save writes the tab Cmd+S was pressed in.
  await watchGate.during(async () => {
    let result;
    try {
      result = await saveTab(t, {
        contentOf: tabContent,
        statMtime,
        writeFile,
        confirmOverwrite: () => ask(
          "This file was modified outside MarkTheCrab since you opened it. Overwrite the external changes?",
          { title: "External changes", kind: "warning", okLabel: "Overwrite", cancelLabel: "Cancel" }
        ),
      });
    } catch (e) {
      await message(`Couldn't save: ${e}`, { title: "Save failed", kind: "error" });
      return;
    }
    if (result.saved) await afterSave(t);
  });
}

async function saveFileAs() {
  if (isMobile) return saveFileAsMobile();
  const t = activeTab();
  const path = await save({
    filters: saveFilters(formatOfTab(t)),
    defaultPath: defaultSaveName(t),
  });
  if (!path) return;
  return saveTabToPath(t, path);
}

// Save `t` under a new path. The OS dialog handled the overwrite prompt for
// the file itself; another tab holding that path is closed, after asking if
// it has unsaved edits. Nothing changes if the write fails.
async function saveTabToPath(t, path) {
  if (!t || !tabs.includes(t)) return;
  saveActiveTabState();
  await watchGate.during(async () => {
    let result;
    try {
      result = await saveTabAs(t, path, {
        tabs,
        contentOf: tabContent,
        writeFile,
        samePath,
        confirmReplaceDirty: (dirty) => ask(
          `"${tabTitle(dirty[0])}" is open in another tab with unsaved changes. Saving here overwrites that file and closes the tab, losing those changes.`,
          { title: "Unsaved changes", kind: "warning", okLabel: "Replace", cancelLabel: "Cancel" }
        ),
      });
    } catch (e) {
      await message(`Couldn't save: ${e}`, { title: "Save failed", kind: "error" });
      return;
    }
    if (!result.saved) return;
    // If the user had switched to the tab that just got replaced, show `t`.
    if (!activeTab()) {
      activeTabId = null;
      mountTab(t);
    }
    await afterSave(t);
  });
}

// Mirror a just-saved tab into the active-tab globals and the UI.
async function afterSave(t) {
  if (t.id === activeTabId) {
    currentFile = t.file;
    currentFileMtime = t.mtime;
    setActiveModified(t.isModified);
    statusFile.textContent = tabTitle(t);
    invoke("set_current_file", { path: t.file });
  }
  syncTabFormat(t);
  renderTabs();
  Mascot.flash("#mascot-slot", "celebrating", 1200, 32);
  await refreshRecentFiles();
}

// iOS save-as. There's no native save path picker, and the sandbox only
// lets us write under the app's Documents directory. So: ask for a file
// name in an editable in-app dialog (the native popup wasn't editable),
// then write into Documents. Subsequent Ctrl/Cmd+S writes back to that
// absolute path, which stays inside the sandbox.
async function saveFileAsMobile() {
  const t = activeTab();
  const suggested = defaultSaveName(t).split("/").pop();
  const name = await promptFilename(suggested);
  if (!name) return;
  const finalName = withExtension(name, formatOfTab(t));

  let dir;
  try {
    dir = await invoke("documents_dir");
  } catch (e) {
    await message(`Couldn't find a place to save: ${e}`, { title: "Save failed", kind: "error" });
    return;
  }
  const path = `${dir.replace(/\/+$/, "")}/${finalName}`;
  return saveTabToPath(t, path);
}

// Editable filename prompt for platforms without a usable native save
// dialog. Resolves to the entered name, or null if cancelled.
function promptFilename(defaultName) {
  return new Promise((resolve) => {
    const dlg = document.getElementById("filename-dialog");
    const input = document.getElementById("filename-input");
    input.value = defaultName || "untitled.md";

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      input.onkeydown = null;
      if (dlg.open) dlg.close();
      resolve(val);
    };

    document.getElementById("filename-save").onclick = () => finish(input.value.trim() || null);
    document.getElementById("filename-cancel").onclick = () => finish(null);
    dlg.addEventListener("close", () => finish(null), { once: true });
    input.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        finish(input.value.trim() || null);
      }
    };

    dlg.showModal();
    input.focus();
    // Preselect the stem so renaming doesn't fight the extension.
    const dot = input.value.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
  });
}

async function printPreview() {
  // iOS WKWebView ignores window.print(), so route through the native share
  // sheet instead (Web Share API). Sharing the rendered doc as an HTML file
  // surfaces Print and Save-to-PDF among the share targets.
  if (isMobile) return sharePreviewMobile();

  // Ensure the preview is rendered with current content; the print CSS
  // (see styles/app.css) hides chrome so only the preview prints. On
  // macOS, Tauri routes window.print() through its webview plugin: that
  // requires the `core:webview:allow-print` permission (see
  // capabilities/default.json).
  const wasHidden = !previewVisible;
  if (wasHidden) togglePreview(true);
  await updatePreview(getContent(editor));
  await new Promise((r) => setTimeout(r, 50));
  // The print dialog names the job after the page title, and offers it as
  // the file name of a saved PDF: the document's name, not the app's.
  document.title = printTitle(activeTab());
  window.addEventListener("afterprint", () => { document.title = APP_TITLE; }, { once: true });
  window.print();
  if (wasHidden) togglePreview(false);
}

const APP_TITLE = document.title;

// iOS share: build a styled HTML file of the rendered document and hand it
// to the native share sheet, which includes Print and Save to PDF.
async function sharePreviewMobile() {
  const content = getContent(editor);
  const html = await invoke("export_html", {
    markdownText: content,
    styled: true,
    theme: settings.theme,
    customCss: settings.custom_css,
    format: docFormat(editor.state),
  });
  const base =(currentFile ? currentFile.split("/").pop() : "untitled").replace(/\.\w+$/, "");
  const file = new File([html], `${base}.html`, { type: "text/html" });

  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: base });
    } else if (navigator.share) {
      // Older WebKit without file sharing: share the text so the sheet still
      // opens (Print may not appear for plain text).
      await navigator.share({ title: base, text: content });
    } else {
      await message("Sharing isn't available on this device.", { title: "Share", kind: "error" });
    }
  } catch (e) {
    if (e?.name === "AbortError") return; // user dismissed the sheet
    await message(`Couldn't share: ${e?.message || e}`, { title: "Share failed", kind: "error" });
  }
}

async function exportHtml(styled) {
  const path = await save({
    filters: [{ name: "HTML", extensions: ["html"] }],
    defaultPath: (currentFile || "untitled").replace(/\.\w+$/, "") + ".html",
  });
  if (!path) return;

  const content = getContent(editor);
  const html = await invoke("export_html", {
    markdownText: content,
    styled,
    theme: settings.theme,
    customCss: settings.custom_css,
    format: docFormat(editor.state),
  });
  await invoke("write_file", { path, content: html });
}

function togglePreview(show) {
  if (show === undefined) show = !previewVisible;
  previewVisible = show;

  if (show) {
    previewPane.classList.remove("hidden");
    document.getElementById("resizer").classList.remove("hidden");
    updatePreview(getContent(editor));
  } else {
    previewPane.classList.add("hidden");
    document.getElementById("resizer").classList.add("hidden");
  }

  document.querySelector('[data-action="toggle-preview"]')?.setAttribute("aria-pressed", String(show));
  settings.live_preview = show;
  invoke("update_setting", { key: "live_preview", value: String(show) });
}

function toggleLayout() {
  const isVertical = mainEl.classList.contains("vertical");
  mainEl.classList.toggle("horizontal", isVertical);
  mainEl.classList.toggle("vertical", !isVertical);
  document.querySelector('[data-action="toggle-layout"]')?.setAttribute("aria-pressed", String(!isVertical));
  settings.vertical_layout = !isVertical;
  invoke("update_setting", { key: "vertical_layout", value: String(!isVertical) });
}

function toggleNightMode() {
  settings.night_mode = !settings.night_mode;
  document.body.classList.toggle("night-mode", settings.night_mode);
  setNightMode(editor, settings.night_mode);
  invoke("update_setting", { key: "night_mode", value: String(settings.night_mode) });
}

// Toolbar setup
function setupToolbar() {
  const actions = {
    new: newFile,
    open: openFile,
    save: saveFile,
    bold: () => wrapSelection(editor, "**"),
    italic: () => wrapSelection(editor, "*"),
    strikethrough: () => wrapSelection(editor, "~~"),
    heading1: () => insertAtLineStart(editor, "# "),
    heading2: () => insertAtLineStart(editor, "## "),
    heading3: () => insertAtLineStart(editor, "### "),
    link: () => {
      const sel = editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to);
      if (sel) document.getElementById("link-text").value = sel;
      document.getElementById("link-dialog").showModal();
      document.getElementById("link-url").focus();
    },
    image: () => document.getElementById("image-dialog").showModal(),
    table: () => document.getElementById("table-dialog").showModal(),
    hr: () => insertAtCursor(editor, "\n\n---\n\n"),
    code: () => wrapSelection(editor, "```\n", "\n```"),
    emoji: openEmojiPicker,
    ul: () => insertAtLineStart(editor, "- "),
    ol: () => insertAtLineStart(editor, "1. "),
    checklist: () => insertAtLineStart(editor, "- [ ] "),
    blockquote: () => insertAtLineStart(editor, "> "),
    "toggle-preview": () => togglePreview(),
    "toggle-layout": toggleLayout,
    print: printPreview,
    settings: showSettings,
    about: showAbout,
  };

  toolbarEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = actions[btn.dataset.action];
    if (action) action();
  });

  const recentSelect = document.getElementById("recent-select");
  if (recentSelect) {
    recentSelect.addEventListener("change", async (e) => {
      const path = e.target.value;
      if (path) await openRecent(path);
      e.target.value = "";
    });
  }
}

// A click on a real link in the preview otherwise navigates the single
// webview to that URL, replacing the whole app and discarding unsaved work.
// On iOS there's no "back" to the app, so it reads as a blank window and the
// document is gone. Intercept every external link: cancel the navigation and
// hand the URL to the OS (system browser) when an opener is available. Empty
// src-line anchors (no href) and in-document "#" anchors are left alone.
function setupPreviewLinks() {
  previewEl.addEventListener("click", (e) => {
    const a = e.target.closest("a[href]");
    if (!a) return;
    const href = a.getAttribute("href");
    if (!href || href.startsWith("#")) return;

    // Never let the webview navigate itself.
    e.preventDefault();

    try {
      const opener =
        window.__TAURI__?.opener?.openUrl ||
        window.__TAURI__?.shell?.open;
      if (opener) {
        opener(a.href);
      } else if (!isBrowser) {
        // No opener plugin exposed; at least don't lose the doc.
      } else {
        window.open(a.href, "_blank", "noopener");
      }
    } catch (_) {
      /* swallow: protecting the document is what matters */
    }
  });
}

// Keyboard shortcuts
function setupShortcuts() {
  document.addEventListener("keydown", (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;

    // Ctrl/Cmd+Tab cycles tabs (forward, or backward with Shift).
    if (ctrl && e.key === "Tab") {
      e.preventDefault();
      cycleTab(shift ? -1 : 1);
      return;
    }

    if (ctrl && !shift) {
      switch (e.key.toLowerCase()) {
        case "n": e.preventDefault(); newWindow(); break;
        case "t": e.preventDefault(); newFile(); break;
        case "w": e.preventDefault(); if (activeTabId != null) closeTab(activeTabId); break;
        case "o": e.preventDefault(); openFile(); break;
        case "s": e.preventDefault(); saveFile(); break;
        case "p": e.preventDefault(); printPreview(); break;
        case "b": e.preventDefault(); wrapSelection(editor, "**"); break;
        case "i": e.preventDefault(); wrapSelection(editor, "*"); break;
        case "d": e.preventDefault(); wrapSelection(editor, "~~"); break;
        case "l": e.preventDefault(); { const sel = editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to); if (sel) document.getElementById("link-text").value = sel; document.getElementById("link-dialog").showModal(); document.getElementById("link-url").focus(); } break;
        case "h": e.preventDefault(); insertAtCursor(editor, "\n\n---\n\n"); break;
        case "f": e.preventDefault(); openFind(editor); break;
        case "e": e.preventDefault(); exportHtml(true); break;
        case ",": e.preventDefault(); showSettings(); break;
        case "1": e.preventDefault(); insertAtLineStart(editor, "# "); break;
        case "2": e.preventDefault(); insertAtLineStart(editor, "## "); break;
        case "3": e.preventDefault(); insertAtLineStart(editor, "### "); break;
        case "4": e.preventDefault(); insertAtLineStart(editor, "#### "); break;
        case "=":
        case "+": e.preventDefault(); zoomPreview(0.1); break;
        case "-": e.preventDefault(); zoomPreview(-0.1); break;
        case "0": e.preventDefault(); zoomPreview(0); break;
      }
    } else if (ctrl && shift) {
      switch (e.key.toLowerCase()) {
        case "s": e.preventDefault(); saveFileAs(); break;
        case "i": e.preventDefault(); document.getElementById("image-dialog").showModal(); break;
        case "t": e.preventDefault(); document.getElementById("table-dialog").showModal(); break;
        case "e": e.preventDefault(); exportHtml(false); break;
        case "p": e.preventDefault(); togglePreview(); break;
      }
    }

    if (e.key === "F11") {
      e.preventDefault();
      // Tauri handles fullscreen via window API if needed
    }

  });
}

function zoomPreview(delta) {
  if (delta === 0) {
    settings.zoom_level = 1.0;
  } else {
    settings.zoom_level = Math.max(0.5, Math.min(3.0, settings.zoom_level + delta));
  }
  previewEl.style.zoom = settings.zoom_level;
  invoke("update_setting", { key: "zoom_level", value: String(settings.zoom_level) });
}

// Resizer
function setupResizer() {
  const resizer = document.getElementById("resizer");
  let isResizing = false;

  resizer.addEventListener("mousedown", (e) => {
    isResizing = true;
    resizer.classList.add("active");
    document.body.style.cursor = mainEl.classList.contains("vertical") ? "row-resize" : "col-resize";
    document.body.style.userSelect = "none";
    e.preventDefault();
  });

  document.addEventListener("mousemove", (e) => {
    if (!isResizing) return;
    const rect = mainEl.getBoundingClientRect();
    const isVertical = mainEl.classList.contains("vertical");

    if (isVertical) {
      const ratio = (e.clientY - rect.top) / rect.height;
      editorPane.style.flex = `${ratio}`;
      previewPane.style.flex = `${1 - ratio}`;
    } else {
      const ratio = (e.clientX - rect.left) / rect.width;
      editorPane.style.flex = `${ratio}`;
      previewPane.style.flex = `${1 - ratio}`;
    }
  });

  document.addEventListener("mouseup", () => {
    if (isResizing) {
      isResizing = false;
      resizer.classList.remove("active");
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
  });
}

// Dialogs
function setupDialogs() {
  // Link dialog
  const linkDialog = document.getElementById("link-dialog");
  const clearLinkDialog = () => {
    document.getElementById("link-url").value = "";
    document.getElementById("link-text").value = "";
  };
  document.getElementById("link-cancel").onclick = () => { linkDialog.close(); clearLinkDialog(); };
  document.getElementById("link-insert").onclick = () => {
    const url = document.getElementById("link-url").value;
    const text = document.getElementById("link-text").value || url;
    const { from, to } = editor.state.selection.main;
    const insertion = `[${text}](${url})`;
    editor.dispatch({ changes: { from, to, insert: insertion }, selection: { anchor: from + insertion.length } });
    editor.focus();
    linkDialog.close();
    clearLinkDialog();
  };

  // Image dialog
  document.getElementById("image-cancel").onclick = () =>
    document.getElementById("image-dialog").close();
  // iOS: drive the in-dialog file input (the WKWebView photo/Files picker)
  // and embed the chosen image directly. The input is a child of the modal
  // dialog so its picker presents from an active, non-inert subtree: the
  // earlier body-appended input couldn't present its secondary picker.
  const imageFileInput = document.getElementById("image-file-input");
  imageFileInput.addEventListener("change", async () => {
    const file = imageFileInput.files?.[0];
    imageFileInput.value = ""; // allow re-picking the same file later
    if (!file) return;
    document.getElementById("image-dialog").close();
    try {
      await handleImageFile(file);
    } catch (e) {
      await message(`Couldn't insert that image: ${e?.message || e}`, {
        title: "Image failed",
        kind: "error",
      });
    }
  });

  document.getElementById("image-browse").onclick = async () => {
    if (isMobile) {
      imageFileInput.click();
      return;
    }
    const path = await open({
      filters: [
        { name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (path) {
      document.getElementById("image-url").value = path;
    }
  };
  document.getElementById("image-insert").onclick = () => {
    const url = document.getElementById("image-url").value;
    const alt = document.getElementById("image-alt").value || "image";
    const title = document.getElementById("image-title").value;
    const encoded = encodeMarkdownUrl(url);
    const md = title
      ? `![${alt}](${encoded} ${quoteMarkdownTitle(title)})`
      : `![${alt}](${encoded})`;
    insertAtCursor(editor, md);
    document.getElementById("image-dialog").close();
    document.getElementById("image-url").value = "";
    document.getElementById("image-alt").value = "";
    document.getElementById("image-title").value = "";
  };

  // Table dialog
  document.getElementById("table-cancel").onclick = () =>
    document.getElementById("table-dialog").close();
  document.getElementById("table-insert").onclick = () => {
    const rows = parseInt(document.getElementById("table-rows").value) || 3;
    const cols = parseInt(document.getElementById("table-cols").value) || 3;
    let md = "\n";
    // Header
    md += "| " + Array.from({ length: cols }, (_, i) => `Header ${i + 1}`).join(" | ") + " |\n";
    // Separator
    md += "| " + Array.from({ length: cols }, () => "---").join(" | ") + " |\n";
    // Rows
    for (let r = 0; r < rows; r++) {
      md += "| " + Array.from({ length: cols }, () => "   ").join(" | ") + " |\n";
    }
    md += "\n";
    insertAtCursor(editor, md);
    document.getElementById("table-dialog").close();
  };

  // About dialog
  document.getElementById("about-close").onclick = () =>
    document.getElementById("about-dialog").close();

  setupSettingsDialog();

  // Custom CSS dialog
  document.getElementById("custom-css-cancel").onclick = () =>
    document.getElementById("custom-css-dialog").close();
  document.getElementById("custom-css-apply").onclick = () => {
    const css = document.getElementById("custom-css-input").value;
    settings.custom_css = css;
    applyCustomCss(css);
    invoke("update_setting", { key: "custom_css", value: css });
    document.getElementById("custom-css-dialog").close();
  };
}

let customCssStyleEl = null;
function applyCustomCss(css) {
  if (customCssStyleEl) {
    customCssStyleEl.remove();
    customCssStyleEl = null;
  }
  if (!css || !css.trim()) return;
  const scoped = scopeThemeCss(css, "#preview");
  const style = document.createElement("style");
  style.id = "custom-css";
  style.textContent = scoped;
  document.head.appendChild(style);
  customCssStyleEl = style;
}

// ────── Settings dialog ───────────────────────────────────────────
function setupSettingsDialog() {
  const dialog = document.getElementById("settings-dialog");
  if (!dialog) return;

  const themeSel = document.getElementById("settings-theme-select");
  themeSel.addEventListener("change", async (e) => {
    settings.theme = e.target.value;
    invoke("update_setting", { key: "theme", value: settings.theme });
    // Wait for the theme's CSS before re-rendering: diagrams read the
    // preview's background colour to pick their own palette.
    await applyTheme(settings.theme);
    updatePreview(getContent(editor));
  });

  FONT_SETTINGS.forEach(bindFontSelect);

  document.getElementById("settings-custom-css-open").onclick = () => {
    dialog.close();
    showCustomCss();
  };

  bindToggle("settings-word-wrap", "word_wrap", (on) => {
    settings.word_wrap = on;
    setWordWrap(editor, on);
  });
  bindToggle("settings-line-numbers", "line_numbers", (on) => {
    settings.line_numbers = on;
    setLineNumbers(editor, on);
  });
  bindToggle("settings-show-toolbar", "show_toolbar", (on) => {
    settings.show_toolbar = on;
    toolbarEl.classList.toggle("hidden", !on);
  });
  bindToggle("settings-spellcheck", "spellcheck", (on) => {
    settings.spellcheck = on;
    setSpellcheck(editor, on);
  });
  bindToggle("settings-emoji", "emoji", (on) => {
    settings.emoji = on;
    setEmoji(editor, on);
  });
  bindToggle("settings-show-mascot", "show_mascot", (on) => {
    settings.show_mascot = on;
    Mascot.configure({ enabled: on });
    refreshEmptyMascot();
  });
  bindToggle("settings-mascot-animations", "mascot_animations", (on) => {
    settings.mascot_animations = on;
    Mascot.configure({ animations: on });
  });

  document.getElementById("settings-done").onclick = () => dialog.close();
}

// Emoji button: raise the OS emoji picker where we can (macOS), otherwise
// just return focus to the editor: the `:shortcode` / `:)` completion is the
// cross-platform way in and works everywhere regardless.
async function openEmojiPicker() {
  // macOS has a good native palette; everywhere else (Windows, Linux,
  // SteamOS gaming mode, the browser) there's none we can rely on.
  if (platformName === "macos") {
    editor.focus();
    try {
      await invoke("open_emoji_picker");
      return;
    } catch {
      /* fall through to the in-app picker */
    }
  }
  const ch = await chooseEmoji();
  editor.focus();
  if (ch) insertAtCursor(editor, ch);
}

// The in-app emoji picker. Resolves to the chosen emoji, or null.
function chooseEmoji() {
  return new Promise((resolve) => {
    const dlg = document.getElementById("emoji-dialog");
    const search = document.getElementById("emoji-search");
    const grid = document.getElementById("emoji-grid");
    let top = null; // what Enter inserts

    const cell = (e) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = e.ch;
      b.title = `:${e.sc}:`;
      b.setAttribute("aria-label", e.sc);
      b.dataset.ch = e.ch;
      return b;
    };
    const cells = (items) => {
      const div = document.createElement("div");
      div.className = "emoji-cells";
      div.append(...items.map(cell));
      return div;
    };

    const render = () => {
      const hits = searchEmoji(search.value);
      if (!search.value.trim()) {
        top = null;
        grid.replaceChildren(
          ...EMOJI_GROUPS.flatMap((g) => {
            const h = document.createElement("h4");
            h.textContent = g.name;
            return [h, cells(g.items)];
          }),
        );
      } else if (hits.length === 0) {
        top = null;
        const p = document.createElement("div");
        p.className = "emoji-empty";
        p.textContent = "No emoji match that.";
        grid.replaceChildren(p);
      } else {
        top = hits[0].ch;
        const c = cells(hits);
        c.firstChild.classList.add("top");
        grid.replaceChildren(c);
      }
      grid.scrollTop = 0;
    };

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      search.oninput = search.onkeydown = grid.onclick = null;
      if (dlg.open) dlg.close();
      resolve(val);
    };

    search.value = "";
    search.oninput = render;
    search.onkeydown = (e) => {
      if (e.key === "Escape") {
        // In a search field WebKitGTK and Chromium spend Escape on clearing
        // the text, so the dialog's own cancel never fires. Close directly.
        e.preventDefault();
        finish(null);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (top) finish(top);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        grid.querySelector("button")?.focus();
      }
    };
    grid.onclick = (e) => {
      const b = e.target.closest("button[data-ch]");
      if (b) finish(b.dataset.ch);
    };
    document.getElementById("emoji-close").onclick = () => finish(null);
    dlg.addEventListener("close", () => finish(null), { once: true });

    render();
    dlg.showModal();
    search.focus();
  });
}

// Bind a button[role=switch] to a boolean setting. `apply` runs the
// side-effect; the persisted value goes through update_setting.
function bindToggle(elementId, settingKey, apply) {
  const btn = document.getElementById(elementId);
  if (!btn) return;
  btn.addEventListener("click", () => {
    const on = btn.getAttribute("aria-checked") !== "true";
    btn.setAttribute("aria-checked", String(on));
    apply(on);
    invoke("update_setting", { key: settingKey, value: String(on) });
  });
}

function syncSettingsDialog() {
  const set = (id, on) => {
    const el = document.getElementById(id);
    if (el) el.setAttribute("aria-checked", String(!!on));
  };
  const sel = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.value = value;
  };
  sel("settings-theme-select", settings.theme || "github");
  FONT_SETTINGS.forEach(syncFontSelect);
  set("settings-word-wrap", settings.word_wrap !== false);
  set("settings-line-numbers", settings.line_numbers !== false);
  set("settings-show-toolbar", settings.show_toolbar !== false);
  set("settings-spellcheck", settings.spellcheck !== false);
  set("settings-emoji", settings.emoji !== false);
  set("settings-show-mascot", settings.show_mascot !== false);
  set("settings-mascot-animations", settings.mascot_animations !== false);
}

function showSettings() {
  syncSettingsDialog();
  const dlg = document.getElementById("settings-dialog");
  dlg.showModal();
  // showModal() auto-focuses the first control, which here is the theme
  // <select>. On iOS a focused select immediately pops its native picker, so
  // opening settings lands the user inside the theme wheel. Move focus to the
  // dialog title instead so it just opens to the top.
  const title = document.getElementById("settings-dialog-title");
  if (title) {
    title.tabIndex = -1;
    title.focus();
  } else if (document.activeElement?.tagName === "SELECT") {
    document.activeElement.blur();
  }
}

function showCustomCss() {
  const dialog = document.getElementById("custom-css-dialog");
  const textarea = document.getElementById("custom-css-input");
  textarea.value = settings.custom_css || "";
  dialog.showModal();
}

let creditsCache = null;
async function showAbout() {
  const dialog = document.getElementById("about-dialog");
  const textarea = document.getElementById("about-credits");
  Mascot.show("#about-mascot", "happy", { size: 96 });
  if (creditsCache == null) {
    try {
      creditsCache = await invoke("get_credits");
    } catch (err) {
      creditsCache = `Failed to load credits: ${err}`;
    }
  }
  textarea.value = creditsCache;
  dialog.showModal();
  textarea.scrollTop = 0;
}

// Image helpers

// Read a picked file's bytes and build a base64 data URL. Goes through
// arrayBuffer() rather than FileReader.readAsDataURL: iOS hands back
// iCloud/HEIC-backed Files that FileReader can fail to read, while
// arrayBuffer() materializes them reliably.
async function fileToDataUrl(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = file.type || "image/png";
  return `data:${type};base64,${bytesToBase64(bytes)}`;
}

async function handleImageFile(file) {
  // On iOS there's no stable sibling images/ dir to reference, so embed the
  // image inline as a data URL: it always renders and travels with the doc.
  if (isMobile) {
    const dataUrl = await fileToDataUrl(file);
    insertAtCursor(editor, `![${file.name || "image"}](${dataUrl})\n`);
    return;
  }
  const buffer = await file.arrayBuffer();
  const bytes = Array.from(new Uint8Array(buffer));
  const relativePath = await invoke("save_image", {
    imageData: bytes,
    filename: file.name,
  });
  insertAtCursor(editor, `![${file.name}](${encodeMarkdownUrl(relativePath)})\n`);
}

// Drag and drop files
function setupDragDrop() {
  document.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  document.addEventListener("drop", async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;

    for (const file of files) {
      if (isDocumentName(file.name)) {
        // A document: open it in a new tab. The browser sandbox gives no
        // real path, so it lands as an Untitled tab carrying the dropped
        // name, which also decides its format.
        const text = await file.text();
        openInNewTab({ content: text, title: file.name });
        return; // Only open one document
      } else if (isImageName(file.name)) {
        // Image file: save to images/ and insert reference
        await handleImageFile(file);
      }
    }
  });

  // The desktop app never gets that drop event for files: the window takes
  // the drop itself and reports the paths. Real paths, so a dropped document
  // opens as its file, in its own tab, and saves back to it.
  if (!isBrowser) {
    listenScoped("tauri://drag-drop", (e) => openDroppedPaths(e.payload?.paths));
  }
}

async function openDroppedPaths(paths) {
  const { documents, images } = sortDropped(paths);
  for (const path of documents) {
    try {
      await loadFile(path);
    } catch (err) {
      await message(`Couldn't open ${path}: ${err}`, { title: "Open failed", kind: "error" });
    }
  }
  // Images dropped on their own go into the document, by path, the way the
  // Insert Image dialog adds them. A screenplay has nowhere to put one.
  if (documents.length > 0 || docFormat(editor.state) !== "markdown") return;
  for (const path of images) {
    const name = path.split(/[\\/]/).pop();
    insertAtCursor(editor, `![${name}](${encodeMarkdownUrl(path)})\n`);
  }
}

// Clipboard paste: detect image data and save it
function setupClipboardPaste() {
  document.addEventListener("paste", async (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    for (const item of items) {
      if (item.type.startsWith("image/")) {
        e.preventDefault();
        const blob = item.getAsFile();
        if (!blob) continue;

        // Generate filename from type: paste-20260422-143052.png
        const now = new Date();
        const ts = now.toISOString().replace(/[-:T]/g, "").slice(0, 14);
        const ext = item.type.split("/")[1].replace("jpeg", "jpg");
        const filename = `paste-${ts}.${ext}`;

        const buffer = await blob.arrayBuffer();
        const bytes = Array.from(new Uint8Array(buffer));
        const relativePath = await invoke("save_image", {
          imageData: bytes,
          filename,
        });
        insertAtCursor(editor, `![pasted image](${encodeMarkdownUrl(relativePath)})\n`);
        return; // Handle one image per paste
      }
    }
    // If no image data, let the default paste handle text
  });
}

// ────── EXTERNAL CHANGES ─────────────────────────────────────────
// Save already refuses to clobber a file whose on-disk mtime moved, but that
// only fires when you hit save. Check every file-backed tab when the window
// regains focus (the moment you come back from the other editor) and on a
// slow poll while focused. A clean tab reloads from disk silently; a dirty
// tab asks which copy wins. Declining remembers that mtime so the question
// isn't repeated on every focus, but save still warns before overwriting.
const EXTERNAL_POLL_MS = 3000;
let externalCheckRunning = false;

async function checkExternalChanges() {
  if (externalCheckRunning || watchGate.paused || isBrowser) return;
  externalCheckRunning = true;
  try {
    saveActiveTabState();
    const watched = tabs.filter((t) => t.file && t.mtime != null);
    const paths = watched.map((t) => t.file);
    const diskMtimes = await statAll(watched, statMtime);

    for (let i = 0; i < watched.length; i++) {
      const t = watched[i];
      const diskMtime = diskMtimes[i];
      // Anything can have happened since the stats were sent (tab switch,
      // save, Save As, close), so decide from the tab's fields only, after
      // syncing the active tab's mirror globals back into it.
      if (watchGate.paused) return;
      if (!tabs.includes(t) || t.file !== paths[i]) continue;
      saveActiveTabState();
      // Deleted or unchanged (or already declined at this mtime): nothing to do.
      if (diskMtime == null || diskMtime <= t.mtime || diskMtime === t.ignoredMtime) continue;

      if (t.isModified) {
        if (t.id !== activeTabId) activateTab(t.id);
        const reload = await ask(
          `"${tabTitle(t)}" was modified outside MarkTheCrab and you have unsaved changes. Reload from disk and lose your changes?`,
          { title: "External changes", kind: "warning", okLabel: "Reload", cancelLabel: "Keep mine" }
        );
        if (!tabs.includes(t)) continue;
        if (!reload) { t.ignoredMtime = diskMtime; continue; }
      }
      // Skipped if the tab is edited, closed, or a save starts during the
      // read; the next check picks it up again.
      await reloadTab(t, {
        contentOf: tabContent,
        readFile: (path) => invoke("read_file_with_mtime", { path }),
        isPaused: () => watchGate.paused,
        isOpen: (x) => tabs.includes(x),
        apply: applyReload,
      });
    }
  } finally {
    externalCheckRunning = false;
  }
}

// Swap in freshly read content. The new state has its own undo history, so
// Cmd+Z can't replay edits made to the old content.
function applyReload(t, content, mtime) {
  t.ignoredMtime = undefined;
  t.mtime = mtime;
  t.isModified = false;
  if (t.id !== activeTabId) {
    t.state = reloadedDocState(t.state, content);
    renderTabs();
    return;
  }
  const scroller = editorScroller();
  const scrollTop = scroller ? scroller.scrollTop : 0;
  suppressChange = true;
  activateState(editor, reloadedDocState(editor.state, content));
  suppressChange = false;
  t.state = editor.state;
  if (scroller) {
    scroller.scrollTop = scrollTop;
    requestAnimationFrame(() => { scroller.scrollTop = scrollTop; });
  }
  currentFileMtime = mtime;
  setActiveModified(false);
  updatePreview(content);
  updateWordCountStatus();
  updateCursorStatus();
}

function setupExternalChangeWatch() {
  window.addEventListener("focus", () => { checkExternalChanges(); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkExternalChanges();
  });
  setInterval(() => {
    if (document.hasFocus() && document.visibilityState === "visible") checkExternalChanges();
  }, EXTERNAL_POLL_MS);
}

// Synchronized scrolling, source-map based.
// Rust emits empty <a class="src-line" data-src-line="N"> anchors before
// every top-level block in the preview. We build a sorted [{line, top}]
// list from those and interpolate between them as the editor scrolls.
// Invalidates the cache on every preview re-render.
(function setupSyncScroll() {
  const editorEl = document.getElementById("editor");
  let markersCache = null;

  // Which pane the user is actively driving; the other pane follows.
  // A programmatic scroll fires an echo `scroll` event on the follower,
  // and WKWebView can deliver that echo several frames late. The old
  // single-rAF `isSyncing` flag had already cleared by then, so the
  // follower treated the echo as a real user scroll and yanked the
  // driver back: scrolling the editor to the bottom made it crawl
  // back to the top. Track an owner with a short timeout instead: it
  // outlives a late echo, and every genuine scroll event refreshes it.
  let scrollOwner = null; // "editor" | "preview" | null
  let scrollOwnerTimer = 0;
  function claimScroll(owner) {
    scrollOwner = owner;
    clearTimeout(scrollOwnerTimer);
    scrollOwnerTimer = setTimeout(() => {
      scrollOwner = null;
    }, 120);
  }

  // Invalidate cache when preview changes. We bump via a MutationObserver
  // so any caller (including mermaid/katex async passes) is covered.
  const observer = new MutationObserver(() => {
    markersCache = null;
  });
  observer.observe(previewEl, { childList: true, subtree: true, characterData: false });

  function getMarkers() {
    if (markersCache) return markersCache;
    const paneRect = previewPane.getBoundingClientRect();
    const scrollY = previewPane.scrollTop;
    const nodes = previewEl.querySelectorAll("a.src-line[data-src-line]");
    // On huge docs (test.md has ~4000 top-level blocks) taking getBoundingClientRect
    // for every marker on every scroll event is a bottleneck. Sample uniformly to
    // keep the marker list bounded: the interpolation between samples is enough
    // for smooth sync.
    const MAX_MARKERS = 500;
    const stride = nodes.length > MAX_MARKERS ? Math.ceil(nodes.length / MAX_MARKERS) : 1;
    const markers = [];
    for (let i = 0; i < nodes.length; i += stride) {
      const el = nodes[i];
      const line = parseInt(el.dataset.srcLine, 10);
      if (Number.isNaN(line)) continue;
      // Use the following element's top if present: the empty <a> often
      // sits inline, whereas the real block is where the user thinks the
      // content starts.
      const target = el.nextElementSibling || el;
      const top = target.getBoundingClientRect().top - paneRect.top + scrollY;
      markers.push({ line, top });
    }
    // Always include the last marker so we don't lose end-of-doc accuracy.
    if (stride > 1 && nodes.length > 0) {
      const el = nodes[nodes.length - 1];
      const line = parseInt(el.dataset.srcLine, 10);
      if (!Number.isNaN(line)) {
        const target = el.nextElementSibling || el;
        const top = target.getBoundingClientRect().top - paneRect.top + scrollY;
        markers.push({ line, top });
      }
    }
    markers.sort((a, b) => a.line - b.line || a.top - b.top);
    markersCache = markers;
    return markers;
  }

  function editorTopLine() {
    if (!editor) return null;
    const scroller = editorEl.querySelector(".cm-scroller");
    if (!scroller) return null;
    // Convert scroll offset to a 0-indexed source line. lineBlockAtHeight
    // expects document-coordinate height; scroller.scrollTop is already
    // that in CM6.
    try {
      const block = editor.lineBlockAtHeight(scroller.scrollTop);
      const lineObj = editor.state.doc.lineAt(block.from);
      return lineObj.number - 1;
    } catch (_) {
      return null;
    }
  }

  editorEl.addEventListener(
    "scroll",
    () => {
      if (scrollOwner === "preview") return;
      const markers = getMarkers();
      if (markers.length === 0 || !previewPane) return;
      const topLine = editorTopLine();
      if (topLine == null) return;

      // Binary search: largest marker with line <= topLine.
      let lo = 0;
      let hi = markers.length - 1;
      let idx = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (markers[mid].line <= topLine) {
          idx = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      const current = markers[idx];
      const next = markers[idx + 1];
      let target = current ? current.top : 0;
      if (current && next && next.line > current.line) {
        const frac = (topLine - current.line) / (next.line - current.line);
        target = current.top + frac * (next.top - current.top);
      } else if (!current && next) {
        target = next.top;
      }

      claimScroll("editor");
      previewPane.scrollTop = target;
    },
    true
  );

  // Reverse direction: preview → editor. Find the marker pair bracketing
  // the preview's scrollTop, interpolate a fractional source line, then
  // translate that to an editor scrollTop via CodeMirror block heights.
  previewPane.addEventListener("scroll", () => {
    if (scrollOwner === "editor") return;
    if (!editor) return;
    const markers = getMarkers();
    if (markers.length === 0) return;
    const scroller = editorEl.querySelector(".cm-scroller");
    if (!scroller) return;

    const y = previewPane.scrollTop;

    // Binary search on marker `top`. Markers come from DOM order so they're
    // monotonic in top under normal layout.
    let lo = 0;
    let hi = markers.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (markers[mid].top <= y) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    const current = markers[idx];
    const next = markers[idx + 1];

    let fracLine = current ? current.line : 0;
    if (current && next && next.top > current.top) {
      const frac = (y - current.top) / (next.top - current.top);
      fracLine = current.line + frac * (next.line - current.line);
    } else if (!current && next) {
      fracLine = next.line;
    }

    let editorTop;
    try {
      const doc = editor.state.doc;
      const maxLine = doc.lines;
      const baseLineNum = Math.min(Math.max(Math.floor(fracLine) + 1, 1), maxLine);
      const baseBlock = editor.lineBlockAt(doc.line(baseLineNum).from);
      if (baseLineNum < maxLine) {
        const nextBlock = editor.lineBlockAt(doc.line(baseLineNum + 1).from);
        const frac = fracLine - Math.floor(fracLine);
        editorTop = baseBlock.top + frac * (nextBlock.top - baseBlock.top);
      } else {
        editorTop = baseBlock.top;
      }
    } catch (_) {
      return;
    }

    claimScroll("preview");
    scroller.scrollTop = editorTop;
  });
})();

// When the preview is copied, scrub the scroll-sync anchors out of the
// HTML clipboard. Without this, every paste into a rich-text target
// carries empty <a class="src-line" data-src-line="N"> debris that
// looks like dangling references to line numbers in the source doc.
previewPane.addEventListener("copy", (ev) => {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
  const frag = sel.getRangeAt(0).cloneContents();
  const wrap = document.createElement("div");
  wrap.appendChild(frag);
  wrap.querySelectorAll("a.src-line").forEach((n) => n.remove());
  ev.clipboardData.setData("text/html", wrap.innerHTML);
  ev.clipboardData.setData("text/plain", wrap.innerText);
  ev.preventDefault();
});

// Initialize
init();
