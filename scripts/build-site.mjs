#!/usr/bin/env node
// Build the MarkTheCrab website: a handful of static pages plus sitemap.xml
// and robots.txt. `renderSite()` returns everything in memory so the tests
// can check it; run as a script it writes the result to a folder:
//
//   node scripts/build-site.mjs _site
//
// The editor itself is staged next to it under app/ by the Pages workflow.
import { cpSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { layout, notFoundPage } from "../site/layout.mjs";
import { PAGES } from "../site/pages.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const staticDir = join(root, "site", "static");
const mascotDir = join(root, "src", "assets", "mascot");

// Where the site is served from, without a trailing slash. Canonical links,
// the sitemap and social cards need the full address.
export const SITE_URL = (process.env.SITE_URL ?? "https://holdmybeer-gg.github.io/MarkTheCrab").replace(/\/$/, "");

export const REPO_URL = "https://github.com/HoldMyBeer-gg/MarkTheCrab";

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// Everything copied verbatim: site/static/** at the root, and the mascot
// drawings the app already ships, under mascot/.
function collectAssets() {
  const fromStatic = walk(staticDir).map((source) => ({
    path: relative(staticDir, source).replaceAll("\\", "/"),
    source,
  }));
  const mascots = readdirSync(mascotDir)
    .filter((name) => name.endsWith(".svg"))
    .map((name) => ({ path: `mascot/${name}`, source: join(mascotDir, name) }));
  return [...fromStatic, ...mascots];
}

export function renderSite() {
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  const images = JSON.parse(readFileSync(join(staticDir, "img", "manifest.json"), "utf8"));
  const site = { url: SITE_URL, repo: REPO_URL, version, images, nav: PAGES.filter((p) => p.nav) };

  const pages = PAGES.map((page) => ({
    file: page.slug ? `${page.slug}/index.html` : "index.html",
    html: layout(page, site),
  }));

  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...PAGES.map((page) => `  <url><loc>${SITE_URL}/${page.slug ? `${page.slug}/` : ""}</loc></url>`),
    "</urlset>",
    "",
  ].join("\n");

  const robots = ["User-agent: *", "Allow: /", "", `Sitemap: ${SITE_URL}/sitemap.xml`, ""].join("\n");

  return { pages, sitemap, robots, notFound: notFoundPage(site), assets: collectAssets() };
}

function write(file, body) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2];
  if (!out) {
    console.error("usage: node scripts/build-site.mjs <output folder>");
    process.exit(1);
  }
  const site = renderSite();
  for (const page of site.pages) write(join(out, page.file), page.html);
  write(join(out, "404.html"), site.notFound);
  write(join(out, "sitemap.xml"), site.sitemap);
  write(join(out, "robots.txt"), site.robots);
  for (const asset of site.assets) {
    mkdirSync(dirname(join(out, asset.path)), { recursive: true });
    cpSync(asset.source, join(out, asset.path));
  }
  console.log(`${site.pages.length} pages and ${site.assets.length} assets written to ${out}`);
}
