import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { renderSite, SITE_URL } from "../scripts/build-site.mjs";

// The site is several real pages on purpose: a search engine has little to
// index in a single static page. These checks keep each page indexable and
// the set consistent, so a new page can't ship half-described.
const root = join(import.meta.dirname, "..");
const site = renderSite();
const pages = site.pages;
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;

const attr = (html, re) => (html.match(re) || [])[1];
const title = (html) => attr(html, /<title>([^<]*)<\/title>/);
const description = (html) => attr(html, /<meta name="description" content="([^"]*)"/);
// The words a reader sees: tags dropped, and script and style blocks with
// their contents.
function text(html) {
  const lower = html.toLowerCase();
  let out = "";
  let i = 0;
  while (i < html.length) {
    if (html[i] !== "<") {
      out += html[i++];
      continue;
    }
    const block = ["script", "style"].find((tag) => lower.startsWith(`<${tag}`, i));
    const from = block ? lower.indexOf(`</${block}`, i) : i;
    const close = from === -1 ? -1 : html.indexOf(">", from);
    if (close === -1) break;
    out += " ";
    i = close + 1;
  }
  return out;
}

// "fountain-screenplay-editor/index.html" -> "fountain-screenplay-editor/"
const urlPath = (file) => file.replace(/index\.html$/, "");

describe("site pages", () => {
  it("is more than one page", () => {
    expect(pages.length).toBeGreaterThanOrEqual(7);
  });

  it("gives every page its own title and description", () => {
    const titles = pages.map((p) => title(p.html));
    const descriptions = pages.map((p) => description(p.html));
    expect(new Set(titles).size).toBe(pages.length);
    expect(new Set(descriptions).size).toBe(pages.length);
  });

  it.each(pages.map((p) => [p.file, p]))("%s is ready to index", (_file, page) => {
    const { html, file } = page;
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toMatch(/<html lang="en"/);
    expect(html.match(/<h1[\s>]/g) || []).toHaveLength(1);

    expect(title(html).length).toBeGreaterThanOrEqual(20);
    expect(title(html).length).toBeLessThanOrEqual(65);
    expect(description(html).length).toBeGreaterThanOrEqual(70);
    expect(description(html).length).toBeLessThanOrEqual(160);

    const canonical = `${SITE_URL}/${urlPath(file)}`;
    expect(html).toContain(`<link rel="canonical" href="${canonical}">`);
    expect(html).toContain(`<meta property="og:url" content="${canonical}">`);
    expect(html).toMatch(/<meta property="og:title" content="[^"]+">/);
    expect(html).toMatch(/<meta property="og:description" content="[^"]+">/);
    expect(html).toMatch(new RegExp(`<meta property="og:image" content="${SITE_URL}/img/[^"]+">`));
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toMatch(/<meta name="viewport"/);
  });

  it.each(pages.filter((p) => !p.thin).map((p) => [p.file, p]))("%s has enough to read", (_file, page) => {
    const main = attr(page.html, /<main[^>]*>([\s\S]*)<\/main>/);
    expect(text(main).split(/\s+/).filter(Boolean).length).toBeGreaterThanOrEqual(250);
  });
});

describe("site links and images", () => {
  const known = new Set([...pages.map((p) => p.file), ...site.assets.map((a) => a.path)]);

  // Resolve an href the way a browser would from the page's own folder.
  const resolve = (file, href) => {
    const clean = href.split("#")[0].split("?")[0];
    let target = posix.normalize(posix.join(posix.dirname(file), clean));
    if (target === "." || target === "./") target = "";
    if (target === "" || target.endsWith("/")) target += "index.html";
    return target;
  };

  it.each(pages.map((p) => [p.file, p]))("%s links only to things that exist", (_file, page) => {
    const hrefs = [...page.html.matchAll(/(?:href|src)="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((h) => !/^(https?:|mailto:|#|data:)/.test(h));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href.startsWith("/"), `${href} must be relative so the site works under a subpath`).toBe(false);
      const target = resolve(page.file, href);
      // The editor itself is staged under app/ by the Pages workflow.
      if (target.startsWith("app/")) continue;
      expect(known.has(target), `${page.file}: ${href} -> ${target}`).toBe(true);
    }
  });

  it("describes and sizes every image", () => {
    for (const page of pages) {
      for (const [tag] of page.html.matchAll(/<img\b[^>]*>/g)) {
        expect(tag, page.file).toMatch(/\salt="[^"]*"/);
        expect(tag, page.file).toMatch(/\swidth="\d+"/);
        expect(tag, page.file).toMatch(/\sheight="\d+"/);
      }
    }
  });

  it("ships every asset it names", () => {
    for (const asset of site.assets) {
      expect(existsSync(asset.source), asset.path).toBe(true);
    }
  });
});

describe("page order", () => {
  // The broadly useful features lead; screenplays are the specialist one.
  it("lists the tabs from most to least general", () => {
    const home = pages.find((p) => p.file === "index.html").html;
    const nav = home.slice(home.indexOf('<nav class="tabs"'), home.indexOf("</nav>"));
    const tabs = [...nav.matchAll(/class="tab" href="([^"]+)\/"/g)].map((m) => m[1]);
    expect(tabs).toEqual([
      "markdown-editor",
      "latex-math-markdown",
      "mermaid-diagrams",
      "themes",
      "accessibility",
      "fountain-screenplay-editor",
      "download",
    ]);
  });

  it("shows screenplays after the Markdown features on the front page", () => {
    const home = pages.find((p) => p.file === "index.html").html;
    const at = (slug) => home.indexOf(`href="${slug}/"`, home.indexOf("</header>"));
    expect(at("fountain-screenplay-editor")).toBeGreaterThan(at("themes"));
  });
});

describe("site map and robots", () => {
  it("is addressed at its own domain", () => {
    expect(SITE_URL).toBe("https://markthecrab.holdmybeer.gg");
  });

  it("lists every page in the sitemap by its canonical address", () => {
    const locs = [...site.sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
    const expected = pages
      .filter((p) => !p.noindex)
      .map((p) => `${SITE_URL}/${urlPath(p.file)}`)
      .sort();
    expect(locs).toEqual(expected);
  });

  it("points crawlers at the sitemap", () => {
    expect(site.robots).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
    expect(site.robots).toMatch(/^User-agent: \*$/m);
  });
});

// Built from code points so this file carries no long dash of its own.
const longDash = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);

describe("site facts", () => {
  const home = pages.find((p) => p.file === "index.html");

  it("describes the app to search engines with the released version", () => {
    const blocks = [...home.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) =>
      JSON.parse(m[1]),
    );
    const app = blocks.find((b) => b["@type"] === "SoftwareApplication");
    expect(app).toBeTruthy();
    expect(app.softwareVersion).toBe(version);
    expect(app.offers.price).toBe("0");
    expect(app.operatingSystem).toMatch(/Windows/);
  });

  it("keeps structured data parseable on every page", () => {
    for (const page of pages) {
      for (const [, json] of page.html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
        expect(() => JSON.parse(json), page.file).not.toThrow();
      }
    }
  });

  it("links the installers of the released version", () => {
    const download = pages.find((p) => p.file === "download/index.html");
    const base = `https://github.com/HoldMyBeer-gg/MarkTheCrab/releases/download/v${version}/`;
    for (const name of [
      `MarkTheCrab_${version}_x64-setup.exe`,
      `MarkTheCrab_${version}_aarch64.dmg`,
      `MarkTheCrab_${version}_amd64.deb`,
      `MarkTheCrab-${version}-1.x86_64.rpm`,
      `MarkTheCrab_${version}_amd64.AppImage`,
    ]) {
      expect(download.html).toContain(base + name);
    }
  });

  it("talks about this editor only, in plain punctuation", () => {
    for (const page of pages) {
      const body = text(page.html);
      expect(body, page.file).not.toMatch(/remarkable/i);
      expect(body, page.file).not.toMatch(longDash);
    }
  });
});

describe("pages workflow", () => {
  const workflow = readFileSync(join(root, ".github", "workflows", "pages.yml"), "utf8");

  it("builds the site and stages the editor under app/", () => {
    expect(workflow).toMatch(/node scripts\/build-site\.mjs _site/);
    expect(workflow).toMatch(/_site\/app/);
  });
});
