#!/usr/bin/env node
// Capture the website's screenshots from the real browser build, so the
// pictures on the site are the app and not a mock-up. Run after
// `pnpm run build:demo`; writes WebP files and a size manifest to
// site/static/img/.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const out = join(root, "site", "static", "img");
const samples = join(root, "site", "samples");
const PORT = 4179;
const VIEW = { width: 1280, height: 800 };
const SCALE = 2;

const THEMES = [
  "github",
  "dark",
  "foghorn",
  "handwriting",
  "markdown",
  "metro-vibes",
  "metro-vibes-dark",
  "modern",
  "solarized-dark",
  "solarized-light",
];

const sample = (name) => readFile(join(samples, name), "utf8");

const server = spawn(process.execPath, [join(root, "scripts", "serve-demo.mjs"), "src"], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ["ignore", "pipe", "inherit"],
});
await new Promise((ready) => server.stdout.once("data", ready));

const browser = await chromium.launch();
const manifest = {};

// Chromium encodes WebP from a canvas; Playwright itself only writes PNG/JPEG.
const encoder = await (await browser.newContext()).newPage();
async function save(name, png) {
  const { data, width, height } = await encoder.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d").drawImage(img, 0, 0);
    return {
      data: canvas.toDataURL("image/webp", 0.9).split(",")[1],
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  }, png.toString("base64"));
  await writeFile(join(out, `${name}.webp`), Buffer.from(data, "base64"));
  manifest[name] = { width: width / SCALE, height: height / SCALE };
  console.log(`${name}.webp ${width}x${height}`);
}

async function open(view = VIEW) {
  const context = await browser.newContext({ viewport: view, deviceScaleFactor: SCALE });
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await page.locator("#welcome-go").click({ timeout: 5000 }).catch(() => {});
  await page.locator(".cm-content").waitFor();
  await page.locator('[data-action="dismiss-demo-banner"]').click().catch(() => {});
  return page;
}

async function setDoc(page, text) {
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
  await page.keyboard.press("ControlOrMeta+Home");
}

async function dropFile(page, name, text) {
  const dataTransfer = await page.evaluateHandle(
    ({ name, text }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], name, { type: "text/plain" }));
      return dt;
    },
    { name, text },
  );
  await page.dispatchEvent("body", "drop", { dataTransfer });
}

async function settings(page, change) {
  await page.getByRole("button", { name: "Settings" }).click();
  await page.locator("#settings-dialog").waitFor();
  await change();
  await page.keyboard.press("Escape");
}

const chooseTheme = (page, value) =>
  settings(page, () => page.locator("#settings-theme-select").selectOption(value));

// Math and diagrams render lazily; wait until nothing is still pending.
async function settle(page) {
  await page.waitForFunction(
    () => !document.querySelector("#preview .katex-pending, #preview .mermaid-pending"),
    null,
    { timeout: 20000 },
  );
  await page.evaluate(() => {
    document.querySelector("#preview-pane").scrollTop = 0;
    document.querySelector(".cm-scroller").scrollTop = 0;
  });
  await page.waitForTimeout(600);
}

async function shoot(name, page, clip) {
  await save(name, await page.screenshot(clip ? { clip } : {}));
}

await mkdir(out, { recursive: true });

// Whole-window shots, one per feature page.
for (const [name, file] of [
  ["app-tour", "tour.md"],
  ["app-markdown", "markdown.md"],
  ["app-math", "math.md"],
  ["app-diagrams", "diagrams.md"],
  ["app-styled", "styled.md"],
]) {
  const page = await open();
  await setDoc(page, await sample(file));
  await settle(page);
  await shoot(name, page);
  await page.context().close();
}

// Screenplay: the file name decides the mode, so drop it like a file manager would.
{
  const page = await open();
  await dropFile(page, "sides.fountain", await sample("sides.fountain"));
  await page.locator("#preview .fountain-dialogue").first().waitFor();
  await settle(page);
  // Start the preview at the first scene; the title page above it is mostly white space.
  const toScene = (offset) =>
    page.evaluate((o) => {
      const heading = document.querySelector("#preview .fountain-scene-heading");
      document.querySelector("#preview-pane").scrollTop = heading.offsetTop - o;
    }, offset);
  await toScene(150);
  await page.waitForTimeout(400);
  await shoot("app-fountain", page);

  await toScene(40);
  await page.waitForTimeout(400);
  await shoot("fountain-page", page, await page.locator("#preview-pane").boundingBox());
  await page.context().close();
}

// OpenDyslexic in both panes.
{
  const page = await open();
  await setDoc(page, await sample("theme.md"));
  await settings(page, async () => {
    await page.locator("#settings-preview-font-select").selectOption("opendyslexic");
    await page.locator("#settings-font-select").selectOption("opendyslexic");
  });
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
  await shoot("app-opendyslexic", page);
  await page.context().close();
}

// The same document in each theme, preview pane only.
{
  const page = await open({ width: 1120, height: 760 });
  await setDoc(page, await sample("theme.md"));
  for (const theme of THEMES) {
    await chooseTheme(page, theme);
    await settle(page);
    await shoot(`theme-${theme}`, page, await page.locator("#preview-pane").boundingBox());
  }
  await page.context().close();
}

// Settings dialog, for the page that explains what can be changed.
{
  const page = await open();
  await setDoc(page, await sample("theme.md"));
  await settle(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.locator("#settings-dialog").waitFor();
  await page.waitForTimeout(300);
  await shoot("app-settings", page);
  await page.context().close();
}

// The card shown when a link to the site is shared. PNG, because not every
// service that draws link previews reads WebP.
{
  const font = (await readFile(join(root, "site", "static", "fonts", "bitter-normal.woff2"))).toString("base64");
  const mark = await readFile(join(root, "src", "assets", "mascot", "mascot.happy.svg"), "utf8");
  const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.setContent(`<!DOCTYPE html><html><head><style>
    @font-face { font-family: Bitter; src: url(data:font/woff2;base64,${font}) format("woff2"); font-weight: 100 900; }
    body { margin: 0; width: 1200px; height: 630px; background: #e6f3f0; font-family: Bitter, serif; color: #1a1410;
      display: grid; grid-template-columns: 400px 1fr; align-items: center; }
    .mark { padding-left: 70px; }
    .mark svg { width: 330px; height: 330px; }
    h1 { font-size: 92px; font-weight: 800; margin: 0 0 18px; letter-spacing: -1px; }
    p { font-size: 40px; line-height: 1.25; margin: 0; max-width: 680px; }
    .bar { position: absolute; left: 0; right: 0; bottom: 0; height: 26px; background: #f46623; border-top: 4px solid #1a1410; }
  </style></head><body>
    <div class="mark">${mark}</div>
    <div><h1>MarkTheCrab</h1><p>A free Markdown and screenplay editor that renders what you wrote.</p></div>
    <div class="bar"></div>
  </body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await writeFile(join(out, "og.png"), await page.screenshot());
  console.log("og.png 1200x630");
  await context.close();
}

await writeFile(join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
await browser.close();
server.kill();
