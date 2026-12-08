// The site's pages. Each body is a function of the layout's helpers:
// r (path back to the site root), shot (a screenshot), pair (markdown source
// next to what it becomes) and release (the installer download folder).

import { esc } from "./layout.mjs";

const THEMES = [
  ["github", "GitHub", "The default. Sans-serif on white, as on a README."],
  ["dark", "Dark", "White serif text on black for late sessions."],
  ["foghorn", "Foghorn", "A justified serif page with centred headings."],
  ["handwriting", "Handwriting", "Looks like notes in a margin."],
  ["markdown", "Markdown", "A plain serif page, close to a manuscript."],
  ["metro-vibes", "Metro Vibes", "Light sans-serif with red accents."],
  ["metro-vibes-dark", "Metro Vibes Dark", "The same design on warm brown."],
  ["modern", "Modern", "Helvetica on white, made for documentation."],
  ["solarized-dark", "Solarized Dark", "The well-known low-contrast dark palette."],
  ["solarized-light", "Solarized Light", "Its warm, paper-coloured twin."],
];

const downloadButtons = ({ r }) => `<p class="actions">
<a class="button" href="${r}download/">Download MarkTheCrab</a>
<a class="button button-quiet" href="${r}app/">Try it in your browser</a>
</p>`;

const closing = (ctx, line) => `<section class="closing">
<h2>Get MarkTheCrab</h2>
<p>${line}</p>
${downloadButtons(ctx)}
</section>`;

// Questions and answers are plain text: the same strings go into the page
// and into the structured data.
const faqList = (faq) =>
  `<dl class="faq">${faq.map(([q, a]) => `<div><dt>${esc(q)}</dt><dd>${esc(a)}</dd></div>`).join("")}</dl>`;

const HOME_FAQ = [
  [
    "Is MarkTheCrab free?",
    "Yes. It is open source under the MIT license. There is no paid tier, no trial and no account to create.",
  ],
  [
    "Which systems does it run on?",
    "Windows 10 and 11, macOS on Apple Silicon, and Linux through a .deb, an .rpm or an AppImage. There is also a version that runs in the browser with nothing to install.",
  ],
  [
    "Does it work offline?",
    "Yes. The desktop app renders Markdown, math and diagrams on your own machine. Your files are ordinary text files in whatever folder you choose.",
  ],
  [
    "Can it export to PDF?",
    "Yes. Press Ctrl+P and choose Save as PDF. The PDF uses the preview theme you have selected, and screenplays print on US Letter in black on white.",
  ],
  [
    "Can I write a screenplay in it?",
    "Yes. Open or save a file ending in .fountain and the editor switches to Fountain, with a screenplay page in 12 point Courier as the preview.",
  ],
  [
    "Who is Mark?",
    "Mark is the crab in the corner of the window. He sleeps while the page is empty, sweats when a diagram has a syntax error and celebrates when you save. He can be switched off in Settings.",
  ],
];

export const PAGES = [
  {
    slug: "",
    title: "MarkTheCrab: free Markdown editor with live preview",
    description:
      "A free, open source Markdown editor for Windows, macOS and Linux with live preview, LaTeX math, Mermaid diagrams, Fountain screenplays and PDF export.",
    h1: "A free Markdown editor with live preview",
    faq: HOME_FAQ,
    body: (ctx) => {
      const { r, shot, version } = ctx;
      const source = [
        "# A free Markdown editor with live preview",
        "",
        "For **Windows**, **macOS** and **Linux**.",
        "LaTeX math, Mermaid diagrams, themes and",
        "PDF export are built in. Open source.",
        "",
        "[Download](download/)",
        "[Try it in your browser](app/)",
      ];
      return `<section class="hero">
<div class="split">
<div class="split-source" aria-hidden="true">
<ol>${source.map((line) => `<li><code>${ctx.esc(line) || "&nbsp;"}</code></li>`).join("")}</ol>
</div>
<div class="split-bar">
<button class="mark" type="button" aria-label="Mark the crab. Tap him.">
<img src="${r}mascot/mascot.happy.svg" alt="" width="150" height="150">
</button>
</div>
<div class="split-result">
<h1>A free Markdown editor with live preview</h1>
<p class="lede">For <strong>Windows</strong>, <strong>macOS</strong> and <strong>Linux</strong>. LaTeX math, Mermaid diagrams, themes and PDF export are built in. Open source.</p>
${downloadButtons(ctx)}
<p class="fine">Version ${version}. No account, no subscription.</p>
</div>
</div>
</section>

<section class="wide">
${shot("app-tour", "The MarkTheCrab window: Markdown source on the left, and on the right the rendered checklist, equation and flowchart", {
  eager: true,
  caption:
    "Markdown on the left, the rendered page on the right.",
})}
</section>

<section class="row">
<div class="row-text">
<h2>Live preview with synced scrolling</h2>
<p>The preview updates as you type. Scroll either pane and the other moves to the same paragraph, matched by source line, so long documents with images and code blocks stay lined up.</p>
<p>Checklists, footnotes, tables, highlights, a table of contents and syntax-coloured code blocks all work without plugins.</p>
<p><a href="${r}markdown-editor/">What the Markdown editor does</a></p>
</div>
${shot("app-markdown", "A release checklist in MarkTheCrab with a table of contents, a highlighted phrase, a checklist and a coloured Rust code block")}
</section>

<section class="row row-flip">
<div class="row-text">
<h2>LaTeX math</h2>
<p>Write LaTeX between dollar signs and KaTeX typesets it in the preview. Equations are drawn as they scroll into view, so notes with thousands of them still open fast.</p>
<p><a href="${r}latex-math-markdown/">Writing math in Markdown</a></p>
</div>
${shot("app-math", "The heat equation and its series solution typeset in the preview beside their LaTeX source")}
</section>

<section class="row">
<div class="row-text">
<h2>Mermaid diagrams</h2>
<p>A fenced block marked <code>mermaid</code> becomes a flowchart, a sequence diagram or a Gantt chart. Diagrams use the colours of the preview theme. A syntax error shows the parser message in place of the drawing.</p>
<p><a href="${r}mermaid-diagrams/">Drawing diagrams with Mermaid</a></p>
</div>
${shot("app-diagrams", "A sequence diagram and a Gantt chart drawn in the preview from Mermaid text")}
</section>

<section class="row row-flip">
<div class="row-text">
<h2>Ten themes and custom CSS</h2>
<p>Pick a preview theme, change the font, or add your own CSS for the preview. A document can also start with a <code>&lt;style&gt;</code> block that applies to that file only.</p>
<p><a href="${r}themes/">See all ten themes</a></p>
</div>
<div class="swatches">
${["handwriting", "solarized-dark", "metro-vibes", "foghorn"]
  .map((name) => shot(`theme-${name}`, `The same page in the ${THEMES.find((t) => t[0] === name)[1]} theme`))
  .join("")}
</div>
</section>

<section class="row row-flip">
<div class="row-text">
<h2>Screenplays too</h2>
<p>Save a file as <code>.fountain</code> and the preview becomes a screenplay page in 12 point Courier with standard margins. Dual dialogue, title pages and transitions are supported.</p>
<p><a href="${r}fountain-screenplay-editor/">How Fountain screenplays work</a></p>
</div>
${shot("fountain-page", "A formatted screenplay page with scene headings, dialogue, a parenthetical and two characters speaking at once")}
</section>

<section class="prose">
<h2>Free, local and small</h2>
<ul class="plain">
<li><strong>Free.</strong> MIT licensed, with the source on GitHub. No account and no subscription.</li>
<li><strong>Local.</strong> Your documents are plain text files in folders you choose. It works offline.</li>
<li><strong>Small.</strong> The Windows installer is under 10 MB. The app is built with Rust and Tauri and uses the web view your system already has.</li>
<li><strong>Readable.</strong> The OpenDyslexic typeface is bundled for both panes. <a href="${r}accessibility/">Fonts and accessibility</a></li>
</ul>
</section>

<section class="prose">
<h2>Questions</h2>
${faqList(HOME_FAQ)}
</section>

${closing(ctx, "Install it, or open the browser version with nothing to install.")}`;
    },
  },

  {
    slug: "markdown-editor",
    nav: "Markdown",
    title: "Markdown editor with live preview and scroll sync | MarkTheCrab",
    description:
      "Write Markdown with a live side-by-side preview, synced scrolling, tabs, checklists, footnotes, highlights, a table of contents and PDF export. Free.",
    h1: "Markdown editor with live preview and synced scrolling",
    card: "og.png",
    body: (ctx) => {
      const { r, shot, pair } = ctx;
      return `<article class="prose">
<h1>Markdown editor with live preview and synced scrolling</h1>
<p class="lede">Markdown on the left, the rendered page on the right. The preview updates a moment after you stop typing, and the two panes scroll together.</p>
</article>

<section class="wide">
${shot("app-markdown", "MarkTheCrab editing a release checklist: source on the left, rendered table of contents, highlight, checklist and code block on the right", { eager: true })}
</section>

<article class="prose">
<h2>Synced scrolling</h2>
<p>Most side-by-side editors line the two panes up by percentage: halfway down the source means halfway down the preview. That drifts as soon as a document has a tall image or a long code block. MarkTheCrab records which source line produced each block of the preview, so the paragraph you are editing is the paragraph you see.</p>

<h2>Beyond standard Markdown</h2>
<p>Headings, lists, links, images, tables and fenced code all work, and code blocks are coloured by language. These extras are also supported.</p>

<h3>Highlight</h3>
${pair("The parser is ==twice as fast== now.", "<p>The parser is <mark>twice as fast</mark> now.</p>")}

<h3>Superscript and subscript</h3>
${pair("Water is H~2~O. A circle covers πr^2^.", "<p>Water is H<sub>2</sub>O. A circle covers πr<sup>2</sup>.</p>")}

<h3>Checklists</h3>
${pair(
  "- [x] Tests pass\n- [ ] Release notes written",
  '<ul class="checks"><li><input type="checkbox" checked disabled aria-label="done"> Tests pass</li><li><input type="checkbox" disabled aria-label="not done"> Release notes written</li></ul>',
)}

<h3>Footnotes</h3>
${pair(
  "Asides stay out of the way.[^1]\n\n[^1]: Until the reader wants them.",
  '<p>Asides stay out of the way.<sup>1</sup></p><p class="footnote"><sup>1</sup> Until the reader wants them.</p>',
)}

<h3>Table of contents</h3>
${pair("[TOC]", '<ul class="toc"><li>What changed</li><li>Before you tag</li><li>The fix</li></ul>')}

<h3>Emoji</h3>
${pair("Shipped it :tada:", "<p>Shipped it 🎉</p>")}
<p>Shortcodes turn into emoji as you type, and there is a searchable picker on the toolbar. Both can be switched off.</p>

<h2>Tabs</h2>
<p>Each file opens in its own tab. A dot on the tab marks unsaved changes, <kbd>Ctrl</kbd>+<kbd>T</kbd> opens a new one and <kbd>Ctrl</kbd>+<kbd>Tab</kbd> moves between them. The status bar shows the cursor position and a running word and character count.</p>

<h2>Saving and files</h2>
<ul>
<li>Closing the window with unsaved work asks first.</li>
<li>If a file changed on disk since you opened it, saving warns you before anything is overwritten.</li>
<li>Recent files are one click away on the toolbar.</li>
<li>Spelling is checked as you type, and the checker can be turned off.</li>
</ul>

<h2>Export to PDF</h2>
<p>Press <kbd>Ctrl</kbd>+<kbd>P</kbd> and choose <em>Save as PDF</em>. The PDF is the preview, in the theme you picked, without the editor around it.</p>

<h2>Keyboard shortcuts</h2>
<table class="keys">
<thead><tr><th scope="col">Action</th><th scope="col">Keys</th></tr></thead>
<tbody>
<tr><td>Bold, italic, strikethrough</td><td><kbd>Ctrl</kbd>+<kbd>B</kbd>, <kbd>Ctrl</kbd>+<kbd>I</kbd>, <kbd>Ctrl</kbd>+<kbd>D</kbd></td></tr>
<tr><td>Heading 1, 2, 3</td><td><kbd>Ctrl</kbd>+<kbd>1</kbd>, <kbd>Ctrl</kbd>+<kbd>2</kbd>, <kbd>Ctrl</kbd>+<kbd>3</kbd></td></tr>
<tr><td>Insert link</td><td><kbd>Ctrl</kbd>+<kbd>L</kbd></td></tr>
<tr><td>Insert image</td><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>I</kbd></td></tr>
<tr><td>Insert table</td><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd></td></tr>
<tr><td>Show or hide the preview</td><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd></td></tr>
<tr><td>New, open, save</td><td><kbd>Ctrl</kbd>+<kbd>N</kbd>, <kbd>Ctrl</kbd>+<kbd>O</kbd>, <kbd>Ctrl</kbd>+<kbd>S</kbd></td></tr>
<tr><td>Print or export PDF</td><td><kbd>Ctrl</kbd>+<kbd>P</kbd></td></tr>
</tbody>
</table>
<p>On macOS, use <kbd>Cmd</kbd> in place of <kbd>Ctrl</kbd>.</p>

<h2>Related</h2>
<ul>
<li><a href="${r}latex-math-markdown/">Math in Markdown with LaTeX</a></li>
<li><a href="${r}mermaid-diagrams/">Diagrams in Markdown with Mermaid</a></li>
<li><a href="${r}themes/">Preview themes and custom CSS</a></li>
</ul>
</article>

${closing(ctx, "Open a Markdown file you already have and try it.")}`;
    },
  },

  {
    slug: "latex-math-markdown",
    nav: "Math",
    title: "Markdown editor with LaTeX math (KaTeX) | MarkTheCrab",
    description:
      "Write LaTeX equations in Markdown and see them typeset live with KaTeX. Inline and display math, fast on long documents, exported to PDF. Free.",
    h1: "LaTeX math in Markdown with a live preview",
    body: (ctx) => {
      const { r, shot, pair } = ctx;
      return `<article class="prose">
<h1>LaTeX math in Markdown with a live preview</h1>
<p class="lede">Put LaTeX between dollar signs and MarkTheCrab typesets it with KaTeX in the preview as you type. Useful for lecture notes, lab reports and problem sets.</p>
</article>

<section class="wide">
${shot("app-math", "MarkTheCrab showing the heat equation, a Fourier series and an inverse matrix typeset beside their LaTeX source", { eager: true })}
</section>

<article class="prose">
<h2>Inline and display math</h2>
<p>One dollar sign on each side keeps an expression in the sentence. Two put it on its own line, centred.</p>
${pair("The first mode decays at rate $\\alpha\\pi^2/L^2$.", "<p>The first mode decays at rate <i>απ</i><sup>2</sup>/<i>L</i><sup>2</sup>.</p>")}
${pair(
  "$$\n\\frac{\\partial u}{\\partial t} = \\alpha \\, \\frac{\\partial^2 u}{\\partial x^2}\n$$",
  '<p class="eq">∂<i>u</i>/∂<i>t</i> = <i>α</i> ∂<sup>2</sup><i>u</i>/∂<i>x</i><sup>2</sup></p><p class="fine">Shown here in plain text. In the app it is typeset as in the screenshot above.</p>',
)}

<h2>Supported delimiters</h2>
<table class="keys">
<thead><tr><th scope="col">You write</th><th scope="col">You get</th></tr></thead>
<tbody>
<tr><td><code>$x^2$</code></td><td>Inline math</td></tr>
<tr><td><code>\\(x^2\\)</code></td><td>Inline math</td></tr>
<tr><td><code>$$ ... $$</code></td><td>Display math</td></tr>
<tr><td><code>\\[ ... \\]</code></td><td>Display math</td></tr>
<tr><td>A fenced block marked <code>math</code> or <code>katex</code></td><td>Display math, handy for long derivations</td></tr>
</tbody>
</table>
<p>Notes pasted from tools that use any of these conventions work without changes.</p>

<h2>Long documents</h2>
<p>An equation is typeset when it scrolls into view, not all at once when the file opens. A set of notes with thousands of equations opens quickly and stays responsive while you type at the top of it.</p>

<h2>Errors</h2>
<p>The KaTeX error appears in place of that one equation, next to Mark the crab. The rest of the document renders as usual.</p>

<h2>What KaTeX covers</h2>
<p>KaTeX handles the LaTeX most people write: fractions, roots, sums and integrals, Greek letters, matrices, aligned equations, cases and the usual symbols. It is a typesetter for math and not a full LaTeX system, so packages and custom document classes are outside its reach. The <a href="https://katex.org/docs/supported.html">KaTeX support table</a> lists every command.</p>

<h2>PDF export</h2>
<p>Equations are included when you export to PDF with <kbd>Ctrl</kbd>+<kbd>P</kbd>. The preview theme sets the text, and the math uses KaTeX's own fonts.</p>

<h2>Related</h2>
<ul>
<li><a href="${r}mermaid-diagrams/">Diagrams in the same document</a></li>
<li><a href="${r}markdown-editor/">The rest of the Markdown editor</a></li>
<li><a href="${r}themes/">Themes for the text around your math</a></li>
</ul>
</article>

${closing(ctx, "Paste in a page of notes and try it.")}`;
    },
  },

  {
    slug: "mermaid-diagrams",
    nav: "Diagrams",
    title: "Markdown editor with Mermaid diagrams | MarkTheCrab",
    description:
      "Draw flowcharts, sequence diagrams and Gantt charts in Markdown with Mermaid, rendered live beside your text and matched to your theme. Free.",
    h1: "Mermaid diagrams in Markdown with a live preview",
    body: (ctx) => {
      const { r, shot, pair } = ctx;
      return `<article class="prose">
<h1>Mermaid diagrams in Markdown with a live preview</h1>
<p class="lede">Write a diagram as a few lines of Mermaid text and MarkTheCrab draws it in the preview. The diagram stays in the document as text, so it can be edited and kept in version control.</p>
</article>

<section class="wide">
${shot("app-diagrams", "MarkTheCrab drawing a sequence diagram and a Gantt chart from Mermaid text in the left pane", { eager: true })}
</section>

<article class="prose">
<h2>How it works</h2>
<p>Start a fenced code block and mark it <code>mermaid</code>. Whatever is inside is handed to Mermaid and replaced in the preview by the drawing.</p>
${pair(
  "```mermaid\nflowchart LR\n  A[Low tide] --> B{Pool exposed?}\n  B -- yes --> C[Count and photograph]\n  B -- no --> D[Wait for the ebb]\n```",
  '<p>A flowchart with four boxes: <em>Low tide</em> leads to the decision <em>Pool exposed?</em>, which branches to <em>Count and photograph</em> or <em>Wait for the ebb</em>.</p><p class="fine">The drawing itself is in the screenshot on the <a href="' +
    r +
    '">front page</a>.</p>',
)}

<h2>Diagram types</h2>
<ul>
<li><strong>Flowcharts</strong> for processes and decisions.</li>
<li><strong>Sequence diagrams</strong> for who says what to whom, and in what order.</li>
<li><strong>Gantt charts</strong> for plans and schedules.</li>
<li><strong>Class, state and entity diagrams</strong> for software design.</li>
</ul>
<p>MarkTheCrab bundles Mermaid 12, so the syntax in the <a href="https://mermaid.js.org/intro/">Mermaid documentation</a> applies as written.</p>

<h2>Theme colours</h2>
<p>A diagram takes its colours from the preview theme. Switch from a light theme to a dark one and the diagram is redrawn with light lines and labels, so it stays readable.</p>

<h2>Errors</h2>
<p>A diagram with a syntax error does not break the rest of the preview. Mark the crab appears where the drawing would be, with the parser's message beside him. Fix the line and the diagram appears.</p>

<h2>Long documents</h2>
<p>Diagrams are drawn as they scroll into view, so a design document with dozens of them still opens fast.</p>

<h2>Print and PDF</h2>
<p>Press <kbd>Ctrl</kbd>+<kbd>P</kbd> and diagrams print, or go into the PDF, with the text around them.</p>

<h2>Related</h2>
<ul>
<li><a href="${r}latex-math-markdown/">Math in the same document</a></li>
<li><a href="${r}markdown-editor/">The rest of the Markdown editor</a></li>
<li><a href="${r}themes/">The themes your diagrams will follow</a></li>
</ul>
</article>

${closing(ctx, "Paste a Mermaid block into the browser version to try it.")}`;
    },
  },

  {
    slug: "themes",
    nav: "Themes",
    title: "Markdown preview themes and custom CSS | MarkTheCrab",
    description:
      "Ten built-in Markdown preview themes, your own CSS, and documents that carry their own styles. See every theme on the same sample page.",
    h1: "Markdown preview themes and custom CSS",
    body: (ctx) => {
      const { r, shot } = ctx;
      return `<article class="prose">
<h1>Markdown preview themes and custom CSS</h1>
<p class="lede">A theme sets the typeface, colours, spacing and code blocks of the rendered page. Below is the same document in all ten. Themes apply to the preview and the exported PDF, not to the editor's buttons and menus.</p>
</article>

<section class="gallery">
${THEMES.map(
  ([id, name, note]) =>
    `<div class="gallery-item">${shot(`theme-${id}`, `A sample page about tide pools in the ${name} theme`)}<h2>${name}</h2><p>${note}</p></div>`,
).join("\n")}
</section>

<article class="prose">
<h2>Changing the theme</h2>
<p>Open Settings with the gear on the toolbar and pick a theme from the list. The preview changes at once, and the choice is remembered. Diagrams are redrawn to match, and code blocks keep their syntax colours.</p>

<h2>Changing the font</h2>
<p>The preview font and the editor font are separate settings. Each can stay on its default, switch to the bundled OpenDyslexic, or use any font installed on your computer. The desktop app lists your fonts with a preview line; search for one by name and choose it.</p>

<h2>Your own CSS</h2>
<p>Settings has a Custom CSS editor. Rules you write there apply to the preview and nothing else, on top of whichever theme is active. For example:</p>
<pre><code>h1 { color: crimson; }
blockquote { border-left: 4px solid #888; }</code></pre>

<h2>Styles inside a document</h2>
<p>A Markdown file can open with a <code>&lt;style&gt;</code> block. MarkTheCrab applies it to that document's preview only, so the styling goes wherever the file goes.</p>
</article>

<section class="wide">
${shot("app-styled", "A harbour notice whose own style block gives it small-caps headings and an amber note box in the preview")}
</section>

<article class="prose">
<h2>Related</h2>
<ul>
<li><a href="${r}accessibility/">OpenDyslexic and other reading comfort settings</a></li>
<li><a href="${r}markdown-editor/">The Markdown editor</a></li>
<li><a href="${r}mermaid-diagrams/">Diagrams that follow the theme</a></li>
</ul>
</article>

${closing(ctx, "Every theme is in the browser version too, under Settings.")}`;
    },
  },

  {
    slug: "accessibility",
    nav: "Accessibility",
    title: "Dyslexia-friendly Markdown editor with OpenDyslexic | MarkTheCrab",
    description:
      "MarkTheCrab bundles the OpenDyslexic typeface for both editor and preview, with adjustable fonts, themes, spell check and labelled controls. Free.",
    h1: "A Markdown editor with OpenDyslexic built in",
    body: (ctx) => {
      const { r, shot } = ctx;
      return `<article class="prose">
<h1>A Markdown editor with OpenDyslexic built in</h1>
<p class="lede">MarkTheCrab includes the OpenDyslexic typeface, so there is nothing extra to download. The editor font and the preview font are set separately.</p>
</article>

<section class="wide">
${shot("app-opendyslexic", "MarkTheCrab with the OpenDyslexic typeface in both the editor pane and the preview pane", { eager: true })}
</section>

<article class="prose">
<h2>OpenDyslexic</h2>
<p>OpenDyslexic is a typeface designed with heavier bottoms on its letters, which some readers with dyslexia find easier to follow. In Settings, choose it for the preview font, the editor font or both. It works offline and in the browser version, because the font files travel with the app. OpenDyslexic is the work of Abbie Gonzalez and is included under the SIL Open Font License.</p>

<h2>Other fonts</h2>
<p>The desktop app lists every font installed on your computer, each with a sample line. The two panes are independent, so you can type in a monospace font and read in a serif.</p>

<h2>Contrast and colour</h2>
<p>The ten <a href="${r}themes/">preview themes</a> include a white-on-black theme and both Solarized palettes, which are lower in contrast. If none of them is right, a few lines of custom CSS can set your own background, text colour, line spacing and page width.</p>

<h2>Fewer distractions</h2>
<ul>
<li>Hide the toolbar and line numbers to leave only the text.</li>
<li>Hide the preview with <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> and write in a single pane.</li>
<li>Turn off Mark's animations, or turn Mark off altogether.</li>
<li>Turn off spell check underlines if they pull your eye.</li>
<li>Turn word wrap on or off to suit how you read long lines.</li>
</ul>

<h2>Keyboard and screen readers</h2>
<p>Every formatting action has a keyboard shortcut, listed on the <a href="${r}markdown-editor/">Markdown editor page</a>. Toolbar buttons, tabs, panes and dialogs carry text labels and roles for assistive technology, and switches in Settings report whether they are on or off.</p>
<p>On Windows, an automated check reads the system accessibility tree, the one screen readers use, and confirms that every toolbar button, both panes, the document tabs and every control in Settings is there under its own name. While Settings is open, the window behind it is out of the tree, so a screen reader stays in the dialog.</p>
<p>That check does not cover focus order or colour contrast, and MarkTheCrab has not had a formal audit. If something does not work with your screen reader, please <a href="${ctx.site.repo}/issues">open an issue</a>.</p>

<h2>Related</h2>
<ul>
<li><a href="${r}themes/">Themes and custom CSS</a></li>
<li><a href="${r}fountain-screenplay-editor/">Writing screenplays in Fountain</a></li>
<li><a href="${r}download/">Download MarkTheCrab</a></li>
</ul>
</article>

${closing(ctx, "Open Settings and pick OpenDyslexic to try it.")}`;
    },
  },

  {
    slug: "fountain-screenplay-editor",
    nav: "Screenplays",
    title: "Free Fountain screenplay editor with page preview | MarkTheCrab",
    description:
      "Write screenplays in Fountain with a live, properly formatted page preview: 12pt Courier, standard margins, dual dialogue and title pages. Free and open source.",
    h1: "A free Fountain screenplay editor with a page preview",
    body: (ctx) => {
      const { r, shot, pair } = ctx;
      const page = (inner) => `<div class="script">${inner}</div>`;
      return `<article class="prose">
<h1>A free Fountain screenplay editor with a page preview</h1>
<p class="lede">Fountain is a plain text format for screenplays. MarkTheCrab shows the formatted page next to the text as you type, in 12 point Courier with standard margins.</p>
</article>

<section class="wide">
${shot("app-fountain", "MarkTheCrab with a Fountain script: colour-coded source on the left and the formatted screenplay page on the right", { eager: true })}
</section>

<article class="prose">
<h2>How to start</h2>
<p>Open a file ending in <code>.fountain</code> or <code>.spmd</code>, or save a new tab with a <code>.fountain</code> name. That tab switches to screenplay mode; your Markdown tabs are left alone.</p>
<p>In the editor, scene headings, character cues, parentheticals and title page lines each get their own colour.</p>

<h2>What you type and what you get</h2>

<h3>Scenes and action</h3>
${pair(
  "INT. RESTAURANT - NIGHT\n\nCandles. Two margaritas, one of them untouched.",
  page('<p class="s-heading">INT. RESTAURANT - NIGHT</p><p>Candles. Two margaritas, one of them untouched.</p>'),
)}
<p>A line that starts with INT, EXT, EST or I/E is a scene heading. Add <code>#12A#</code> to the end to number the scene.</p>

<h3>Dialogue and parentheticals</h3>
${pair(
  "MARA\n(setting the box down)\nYou kept the receipt?",
  page('<p class="s-cue">MARA</p><p class="s-paren">(setting the box down)</p><p class="s-speech">You kept the receipt?</p>'),
)}
<p>A name in capitals followed by a line of text is a character and a speech. Parentheses on their own line become a parenthetical.</p>

<h3>Two people talking at once</h3>
${pair(
  "DEAN\nIt still has your handwriting on it.\n\nMARA ^\nI know what it says.",
  page(
    '<div class="s-dual"><div><p class="s-cue">DEAN</p><p>It still has your handwriting on it.</p></div><div><p class="s-cue">MARA</p><p>I know what it says.</p></div></div>',
  ),
)}
<p>A caret after the second name sets the two speeches side by side.</p>

<h3>Transitions and centred text</h3>
${pair("> THREE YEARS EARLIER <\n\nCUT TO:", page('<p class="s-centre">THREE YEARS EARLIER</p><p class="s-trans">CUT TO:</p>'))}

<h2>Supported syntax</h2>
<ul>
<li>Title pages: <code>Title:</code>, <code>Credit:</code>, <code>Author:</code>, <code>Draft date:</code> and the other standard keys at the top of the file.</li>
<li>Scene headings, with optional scene numbers.</li>
<li>Action, characters, parentheticals and dialogue.</li>
<li>Dual dialogue.</li>
<li>Lyrics, on lines that start with <code>~</code>.</li>
<li>Transitions and centred text.</li>
<li>Page breaks, written as <code>===</code>.</li>
<li>Bold, italic and underline inside any line.</li>
<li>Forced elements: <code>.</code> for a heading, <code>@</code> for a character, <code>!</code> for action.</li>
</ul>
<p>Notes in <code>[[double brackets]]</code>, boneyard text in <code>/* comments */</code>, sections and synopses are writing aids. They stay in your file and are left off the page, as they would be in print.</p>
<p>A price such as $9 in an action line stays a price. Screenplay tabs do not treat dollar signs as math.</p>
</article>

<section class="row">
<div class="row-text">
<h2>Printing and PDF</h2>
<p>Press <kbd>Ctrl</kbd>+<kbd>P</kbd> to print the script or save it as a PDF. Screenplays always print on US Letter in black on white, even if you write with a dark theme on screen.</p>
<p>The page layout holds whatever preview theme or font you have chosen for your Markdown: a screenplay is always set in Courier.</p>
</div>
${shot("fountain-page", "The screenplay page on its own: scene heading, action, dialogue, dual dialogue, centred text and a transition")}
</section>

<article class="prose">
<h2>Why plain text</h2>
<p>A Fountain file is readable without any special software. It can be emailed, kept in version control, compared line by line and opened in any text editor. Other Fountain apps can open the same file.</p>
<p>The Fountain syntax is documented at <a href="https://fountain.io/syntax">fountain.io</a>.</p>

<h2>Related</h2>
<ul>
<li><a href="${r}markdown-editor/">The Markdown editor</a>, for outlines, notes and treatments in the next tab</li>
<li><a href="${r}accessibility/">Reading comfort</a>, including the OpenDyslexic typeface for the editor</li>
</ul>
</article>

${closing(ctx, "Drop a .fountain file on the window, or try a scene in the browser version first.")}`;
    },
  },

  {
    slug: "download",
    nav: "Download",
    title: "Download MarkTheCrab for Windows, macOS and Linux",
    description:
      "Download the free MarkTheCrab Markdown and screenplay editor for Windows, macOS on Apple Silicon and Linux, or run it in your browser with nothing to install.",
    h1: "Download MarkTheCrab",
    body: (ctx) => {
      const { r, release, version, site } = ctx;
      return `<article class="prose">
<h1>Download MarkTheCrab</h1>
<p class="lede">Version ${version}, free and open source. Pick your system below, or <a href="${r}app/">open the editor in your browser</a> with nothing to install.</p>
</article>

<section class="systems">
<div class="system">
<h2>Windows</h2>
<p>Windows 10 and 11, 64-bit.</p>
<p><a class="button" href="${release}MarkTheCrab_${version}_x64-setup.exe">Download the installer (.exe)</a></p>
<p class="fine">For managed installs there is also an <a href="${release}MarkTheCrab_${version}_x64_en-US.msi">.msi package</a>. Use one or the other, so upgrades do not leave two entries in Add or Remove Programs.</p>
<h3>First launch</h3>
<p>The builds are not code-signed yet, so Windows shows <em>Windows protected your PC</em>. Click <strong>More info</strong>, then <strong>Run anyway</strong>.</p>
</div>

<div class="system">
<h2>macOS</h2>
<p>Apple Silicon Macs. There is no Intel build yet.</p>
<p><a class="button" href="${release}MarkTheCrab_${version}_aarch64.dmg">Download the disk image (.dmg)</a></p>
<h3>First launch</h3>
<p>On macOS 15 and later, an unsigned download is reported as <em>damaged and can't be opened</em>. The app is fine; that message is how macOS blocks unsigned apps. Drag MarkTheCrab to Applications, then run this once in Terminal:</p>
<pre><code>xattr -dr com.apple.quarantine /Applications/MarkTheCrab.app</code></pre>
<p>If macOS says <em>the developer cannot be verified</em>, open System Settings, go to Privacy &amp; Security and click <strong>Open Anyway</strong>.</p>
</div>

<div class="system">
<h2>Linux</h2>
<p>64-bit, three ways.</p>
<ul class="plain">
<li><a href="${release}MarkTheCrab_${version}_amd64.deb">.deb package</a> for Debian, Ubuntu and relatives</li>
<li><a href="${release}MarkTheCrab-${version}-1.x86_64.rpm">.rpm package</a> for Fedora, openSUSE and relatives</li>
<li><a href="${release}MarkTheCrab_${version}_amd64.AppImage">AppImage</a>, which runs without installing</li>
</ul>
<h3>Running the AppImage</h3>
<p>Make it executable, then run it:</p>
<pre><code>chmod +x MarkTheCrab_*.AppImage</code></pre>
<p>AppImages need FUSE 2, which recent distributions leave out. On Ubuntu 22.04 install <code>libfuse2</code>; on Ubuntu 24.04 and later install <code>libfuse2t64</code>.</p>
</div>
</section>

<article class="prose">
<h2>In your browser</h2>
<p>The <a href="${r}app/">browser version</a> is the same editor with the same renderer, compiled to WebAssembly. In browsers that support it, opening and saving go through the File System Access API, so the files you save are real files on your disk and not copies held by a website.</p>

<h2>Why the warnings on first launch</h2>
<p>Operating systems warn about any app whose installer has not been signed with a paid developer certificate. Signing is planned. Until then the installers are built in the open by GitHub Actions from the public source, and each release lists its files on the <a href="${site.repo}/releases">releases page</a>.</p>

<h2>Build it yourself</h2>
<p>You need Node.js 20 or later, Rust 1.80 or later and the <a href="https://v2.tauri.app/start/prerequisites/">Tauri 2 prerequisites</a> for your system.</p>
<pre><code>git clone ${site.repo}
cd MarkTheCrab
pnpm install
pnpm tauri build</code></pre>

<h2>Older versions</h2>
<p>Every release, with its installers, is on the <a href="${site.repo}/releases">GitHub releases page</a>.</p>

<h2>What to read next</h2>
<ul>
<li><a href="${r}markdown-editor/">What the Markdown editor does</a></li>
<li><a href="${r}fountain-screenplay-editor/">Writing screenplays in Fountain</a></li>
<li><a href="${r}themes/">Themes and custom CSS</a></li>
</ul>
</article>`;
    },
  },
];
