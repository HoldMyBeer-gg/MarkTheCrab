// The shell every page shares: head tags a search engine reads, the tab
// bar, and the footer. Links are relative to the page so the site works
// both under a project path and on its own domain.

export const esc = (text) =>
  String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const jsonLd = (data) => `<script type="application/ld+json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`;

// Helpers handed to each page's body.
function context(page, site) {
  const r = page.slug ? "../" : "";
  const shot = (name, alt, { eager = false, caption = "" } = {}) => {
    const size = site.images[name];
    if (!size) throw new Error(`no screenshot named ${name}`);
    const img = `<img src="${r}img/${name}.webp" alt="${esc(alt)}" width="${size.width}" height="${size.height}"${
      eager ? ' fetchpriority="high"' : ' loading="lazy" decoding="async"'
    }>`;
    return `<figure class="shot">${img}${caption ? `<figcaption>${caption}</figcaption>` : ""}</figure>`;
  };
  // "You type / you get" pair: markdown source next to what it becomes.
  const pair = (source, result) =>
    `<div class="pair"><pre class="pair-source"><code>${esc(source)}</code></pre><div class="pair-result">${result}</div></div>`;
  const release = `${site.repo}/releases/download/v${site.version}/`;
  return { r, shot, pair, esc, site, release, version: site.version };
}

function softwareApplication(site) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "MarkTheCrab",
    description:
      "A free, open source Markdown editor with live preview, LaTeX math, Mermaid diagrams, Fountain screenplays and PDF export.",
    url: `${site.url}/`,
    image: `${site.url}/img/og.png`,
    applicationCategory: "DeveloperApplication",
    applicationSubCategory: "Markdown editor",
    operatingSystem: "Windows, macOS, Linux",
    softwareVersion: site.version,
    downloadUrl: `${site.url}/download/`,
    license: "https://opensource.org/license/mit",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    author: { "@type": "Person", name: "jabberwock", url: "https://github.com/jabberwock" },
  };
}

function breadcrumbs(page, site) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "MarkTheCrab", item: `${site.url}/` },
      { "@type": "ListItem", position: 2, name: page.nav ?? page.h1, item: `${site.url}/${page.slug}/` },
    ],
  };
}

function faqPage(faq) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(([question, answer]) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer.replace(/<[^>]+>/g, "") },
    })),
  };
}

function head(page, site, r) {
  const canonical = `${site.url}/${page.slug ? `${page.slug}/` : ""}`;
  const image = `${site.url}/img/${page.card ?? "og.png"}`;
  const data = [page.slug ? breadcrumbs(page, site) : softwareApplication(site)];
  if (page.faq) data.push(faqPage(page.faq));
  return `<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="MarkTheCrab">
<meta property="og:url" content="${canonical}">
<meta property="og:title" content="${esc(page.title)}">
<meta property="og:description" content="${esc(page.description)}">
<meta property="og:image" content="${image}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#F46623">
<link rel="icon" type="image/svg+xml" href="${r}mascot/mascot-mini.svg">
<link rel="preload" href="${r}fonts/bitter-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${r}styles.css">
${data.map(jsonLd).join("\n")}
</head>`;
}

function header(page, site, r) {
  const tabs = site.nav
    .map((item) => {
      const current = item.slug === page.slug;
      return `<a class="tab" href="${r}${item.slug}/"${current ? ' aria-current="page"' : ""}>${esc(item.nav)}</a>`;
    })
    .join("");
  return `<header class="top">
<a class="brand" href="${r || "./"}"><img src="${r}mascot/mascot-mini.svg" alt="" width="36" height="36">MarkTheCrab</a>
<nav class="tabs" aria-label="Pages">${tabs}</nav>
<a class="button button-quiet top-try" href="${r}app/">Open the editor</a>
</header>`;
}

function footer(site, r) {
  const links = site.nav.map((item) => `<li><a href="${r}${item.slug}/">${esc(item.nav)}</a></li>`).join("");
  return `<footer class="foot">
<div class="foot-mark"><img src="${r}mascot/mascot.sleepy.svg" alt="" width="96" height="96" loading="lazy"></div>
<div class="foot-cols">
<div><p class="foot-name">MarkTheCrab</p><p>A Markdown and screenplay editor. Free, open source, MIT licensed.</p></div>
<ul>${links}</ul>
<ul>
<li><a href="${r}app/">Open the editor in your browser</a></li>
<li><a href="${site.repo}">Source code on GitHub</a></li>
<li><a href="${site.repo}/releases">All releases</a></li>
<li><a href="${site.repo}/issues">Report a problem</a></li>
</ul>
</div>
</footer>`;
}

export function layout(page, site) {
  const ctx = context(page, site);
  const { r } = ctx;
  return `<!DOCTYPE html>
<html lang="en">
${head(page, site, r)}
<body class="page-${page.slug || "home"}">
<a class="skip" href="#main">Skip to content</a>
${header(page, site, r)}
<main id="main">
${page.body(ctx)}
</main>
${footer(site, r)}
<script src="${r}site.js" defer></script>
</body>
</html>
`;
}

// GitHub Pages serves this for any missing address, at any depth, so every
// link in it is absolute.
export function notFoundPage(site) {
  const u = site.url;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found | MarkTheCrab</title>
<meta name="robots" content="noindex">
<link rel="icon" type="image/svg+xml" href="${u}/mascot/mascot-mini.svg">
<link rel="stylesheet" href="${u}/styles.css">
</head>
<body class="page-404">
<main id="main" class="lost">
<img src="${u}/mascot/mascot.error.svg" alt="Mark the crab, sweating" width="180" height="180">
<h1>That page isn't here</h1>
<p>Mark looked under every rock. Try the <a href="${u}/">front page</a>, or <a href="${u}/app/">open the editor</a>.</p>
</main>
</body>
</html>
`;
}
