<div align="center">

<img src="assets/banner.png" alt="PageFossil: fossilize any web page, every dropdown included" width="100%">

<br>

[![License: MIT](https://img.shields.io/badge/license-MIT-2a55f5.svg)](LICENSE)
[![Tests](https://github.com/abhishek6966/pagefossil/actions/workflows/test.yml/badge.svg)](https://github.com/abhishek6966/pagefossil/actions/workflows/test.yml)
![Runs locally](https://img.shields.io/badge/runs-100%25%20in%20your%20browser-f5b93a.svg)
![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-0e1b2c.svg)
![Manifest V3](https://img.shields.io/badge/extension-Manifest%20V3-2a55f5.svg)

**Save any web page as one offline file, with every dropdown's full option list inside.**<br>
Plus every form field as JSON and CSV.

[Website](https://abhishek6966.github.io/pagefossil/) &nbsp;&middot;&nbsp;
[Live demo page](https://abhishek6966.github.io/pagefossil/demo.html) &nbsp;&middot;&nbsp;
[Install](#install) &nbsp;&middot;&nbsp;
[Options](#options) &nbsp;&middot;&nbsp;
[Contributing](CONTRIBUTING.md)

</div>

---

## Why PageFossil?

Modern forms build their dropdown lists **only when you click them**. A browser "Save as", or a plain DOM snapshot, never sees those lists, so the saved copy opens to an empty dropdown. Long lists, search-as-you-type boxes, language menus and popups fare no better.

PageFossil clicks first, then saves. It opens each dropdown **one at a time**, reads every option (even in long, lazy-loaded lists), records menus and popups, and writes everything into a single file that works offline.

<p align="center"><img src="assets/before-after.png" alt="Left: a static snapshot whose dropdown opens empty and loses the star widget and chart. Right: the PageFossil copy with the full list and everything intact." width="100%"></p>

**Typical uses**

- Keep a copy of a **job application form** before it closes, with every option you can choose from.
- Audit or document a form: which fields exist, which are required, what each dropdown allows.
- Hand QA or a translator a faithful offline copy of a page state.
- Collect option lists (countries, degrees, departments) as clean JSON.

---

## Quick start

<p align="center"><img src="assets/how-it-works.png" alt="Open the page, click PageFossil, keep one file" width="100%"></p>

1. **Install** with the [bookmarklet](#option-a-bookmarklet-fastest) (30 seconds, nothing to download) or the [Chrome extension](#option-b-chrome-extension).
2. **Open the page** you want to keep. Expand anything that is collapsed.
3. **Click PageFossil**, then **Capture this page**. You get a ZIP:

```
Acme Careers Product Designer/
├── page.html           the page, with dropdowns and menus working offline
├── form-fields.json    every field: label, type, required, name/id, all options
├── form-fields.csv     the same, for Excel / Google Sheets
├── dropdowns.json      { "Country": ["Argentina", "Australia", ...], ... }
└── README.txt
```

> A capture takes roughly **10 to 60 seconds**, depending on how many dropdowns and menus the page has. The bundled demo page (4 custom dropdowns and 4 menus) takes about 25 seconds.

---

## Install

### Option A: Bookmarklet (fastest)

1. Open the **[website](https://abhishek6966.github.io/pagefossil/)** and **drag the blue PageFossil button to your bookmarks bar** (show the bar with `Ctrl/Cmd + Shift + B`).
2. Open the page you want to keep.
3. Click the bookmark, then **Capture this page**.

The bookmarklet contains the whole tool, so it needs no server and works on sites that block loading outside scripts. If a site's security policy still blocks it, use Option B or C.

<details>
<summary>Build the bookmarklet yourself</summary>

```bash
npm run build
cat dist/bookmarklet.txt        # the full "javascript:..." URL; paste it as a bookmark's address
```
</details>

### Option B: Chrome extension

1. Download or clone this repository.
2. Open `chrome://extensions` and switch on **Developer mode**.
3. Click **Load unpacked** and choose the `extension/` folder.
4. Pin PageFossil, open a page and click its icon (or press `Alt + Shift + F`).

Works in Chrome, Edge, Brave and other Chromium browsers. It uses the `activeTab` permission, so it only touches the tab you click on, and only when you click. To make a store-ready zip: `npm run pack:extension`.

### Option C: Browser console

1. Press `F12`, open the **Console** tab.
2. Paste the contents of [`dist/pagefossil.js`](dist/pagefossil.js) (Chrome may ask you to type `allow pasting` first).
3. Press Enter, then **Capture this page**.

### Option D: Command line (batch, headless)

```bash
git clone https://github.com/abhishek6966/pagefossil.git && cd pagefossil
npm i -D playwright && npx playwright install chromium

node cli/pagefossil-cli.mjs https://example.com/apply --zip --out saved
node cli/pagefossil-cli.mjs --urls urls.txt --click "#accept-cookies" --auth state.json
```

| Flag | What it does |
|---|---|
| `--out <dir>` | Output folder (default `./pagefossil-out`) |
| `--urls <file>` | One URL per line (`#` starts a comment) |
| `--zip` | Also write a `.zip` bundle per page |
| `--click <selector>` | Click this before capturing (repeatable): cookie banners, "Apply" buttons |
| `--wait <ms>` | Extra wait after load (default 2500) |
| `--auth <file>` | Playwright storage-state JSON, for a logged-in session |
| `--no-menus`, `--no-images`, `--no-fonts`, `--no-iframes` | Turn parts off |
| `--typeahead` | Probe type-ahead dropdowns by typing a to z (slow) |
| `--redact` | Do not copy what was typed into the form |
| `--headed`, `--viewport WxH` | Show the browser / set its size |

---

## The control panel

<p align="center">
  <img src="assets/shot-panel.png" alt="PageFossil panel, ready" width="32%">
  <img src="assets/shot-running.png" alt="PageFossil panel, capturing" width="32%">
  <img src="assets/shot-done.png" alt="PageFossil panel, finished with statistics" width="32%">
</p>

The panel lives in a Shadow DOM, so the page's styles cannot break it and it is never part of the saved copy. When a capture finishes it tries to download automatically. **Browsers sometimes block automatic downloads, so there is always a Download button as well.** Other buttons: HTML only, Preview, Copy fields (JSON), Capture again.

The finish screen tells you what it found, and warns by name about any dropdown it could not read.

---

## What it handles

Every row marked **Tested** is covered by an automated test against the bundled [demo page](docs/demo.html) in headless Chromium (`npm test`).

| Pattern | Status |
|---|---|
| Native `<select>` and `<select multiple>` | Tested |
| React-select style comboboxes that build their list on open | Tested |
| Pages where **opening one dropdown closes the others** | Tested |
| `button` + hidden `listbox` dropdowns | Tested |
| Long lists that load more as you scroll (120 of 120 options read) | Tested |
| Search-as-you-type dropdowns (with `--typeahead` / the panel option) | Tested |
| Hover menus (language switchers) and click menus | Tested |
| Accordions / FAQ buttons (`aria-expanded`) | Tested |
| Popups with a "Not now" / "Close" button | Tested |
| Open **Shadow DOM** (web components) | Tested |
| **Same-origin iframes** (captured inside the file) | Tested |
| `<canvas>` charts (saved as images) | Tested |
| Radio and checkbox groups, labels, required flags, sections | Tested |
| Cross-origin iframes reported with a warning | Tested |
| The extension, the bookmarklet, the CLI and the ZIP bundle | Tested |
| Real job sites (Greenhouse, Lever, Workday, Oracle, Ashby and others) | **Not yet verified.** The demo reproduces their common widget patterns; please [report results](https://github.com/abhishek6966/pagefossil/issues/new?template=site_report.md) |
| Firefox / Safari | Not tested (the bookmarklet and console method should work) |

---

## Options

Set them in the panel, in `window.PAGEFOSSIL_CONFIG` before loading the script, or pass them to `PageFossil.run({...})`.

| Option | Default | Meaning |
|---|---|---|
| `output` | `'zip'` | `'zip'` (page + JSON + CSV) or `'html'` |
| `recordToggles` | `true` | Record click / hover menus that are not ARIA dropdowns |
| `includeIframes` | `true` | Capture same-origin iframes inside the file |
| `shadowDom` | `true` | Keep open shadow roots |
| `inlineImages` | `true` | Embed `<img>` files (uses the image the browser actually picked) |
| `inlineFonts` | `true` | Embed web fonts |
| `inlineCssImages` | `false` | Also embed CSS background images (larger files) |
| `typeaheadProbe` | `false` | Type a to z into empty type-ahead dropdowns and merge the results |
| `redactValues` | `false` | Do not copy anything you typed into the form |
| `openWaitMs` | `1200` | How long to wait for a list to appear (raised automatically for Workday, Oracle, SuccessFactors) |
| `scrollSteps` | `60` | Maximum scroll passes through one long list |
| `preScroll` | `true` | Scroll the page once first so lazy content loads |
| `maxToggles` | `60` | How many menu candidates to test |
| `extraTriggers` | `[]` | Extra CSS selectors for menus the script misses, e.g. `['.my-lang-btn']` |
| `maxAssetBytes` | `3000000` | Skip single assets larger than this |
| `autoDownload` | `true` | Try to download automatically when finished |

<details>
<summary><b>Use it as a library</b></summary>

```js
// Load without the panel, then drive it yourself
window.__PAGEFOSSIL_NO_UI = true;
// ... load dist/pagefossil.js ...

const result = await PageFossil.run(
  { typeaheadProbe: true, redactValues: true },
  { log: m => console.log(m), progress: (fraction, label) => {} }
);

result.html          // the saved page (string)
result.schema        // { page, stats, warnings, fields: [...] }
result.csv           // fields as CSV
result.dropdowns     // { "Country": ["Argentina", ...] }
result.stats         // counts: dropdowns, options, fields, toggles, images, ...
result.warnings      // human-readable problems, named per field

PageFossil.save(result, 'zip');     // download
PageFossil.toZip(result);           // Uint8Array
PageFossil.cancel();                // stop a running capture
```

Start immediately instead of showing the panel: `window.PAGEFOSSIL_CONFIG = { auto: true }` before loading.
</details>

<details>
<summary><b>What the form-fields JSON looks like</b></summary>

```json
{
  "tool": "PageFossil",
  "page": { "url": "https://careers.acme.com/apply", "title": "Product Designer", "capturedAt": "2026-11-24T10:15:00.000Z" },
  "stats": { "dropdowns": 4, "options": 170, "fields": 14, "...": 0 },
  "warnings": [],
  "fields": [
    { "index": 6, "section": "Where you are", "label": "Current city", "type": "dropdown",
      "required": true, "name": "", "id": "loc", "optionsCaptured": true,
      "options": ["Amsterdam", "Athens", "Barcelona", "..."] },
    { "index": 10, "label": "Are you authorized to work in the EU?", "type": "radio-group",
      "required": true, "options": ["Yes", "Yes, with sponsorship", "No"] }
  ]
}
```
</details>

---

## How it works

```mermaid
flowchart LR
  A[Live page] --> B["Engine<br/>opens each dropdown,<br/>one at a time"]
  B --> C["Reads every option<br/>scrolls long lists,<br/>types into search boxes"]
  A --> D["Watches the DOM while it<br/>clicks / hovers menus"]
  C --> E[Form fields]
  D --> F[Snapshot]
  E --> F
  F --> G["page.html<br/>CSS + fonts + images inline<br/>+ small replay script"]
  E --> H["form-fields.json / .csv<br/>dropdowns.json"]
```

1. **Engine.** Finds comboboxes and listbox buttons, opens each with a series of strategies (click, pointer events, <kbd>ArrowDown</kbd>, toggle button, <kbd>Enter</kbd>) and **makes sure the previous list is closed before the next one opens**, so options are never attributed to the wrong dropdown. It steps through long lists so virtualized and infinite-scroll lists are read in full.
2. **Menu recorder.** For menus that are not ARIA dropdowns, it watches exactly which attributes and nodes change when the menu opens (by click, or by hover) and stores that. Effects that repeat for many triggers are treated as page-wide noise and dropped.
3. **Snapshot.** Clones the DOM, keeps open shadow roots, turns same-origin iframes into `srcdoc`, canvases into images, copies your typed values (unless redacted), inlines CSS (with media queries preserved), fonts and images, and makes every URL absolute.
4. **Replay script.** A small script is embedded in the file. It shows the captured options when you click a dropdown (with filtering and keyboard support), replays recorded menus, and lets "Not now" close popups, all without the original site's JavaScript.

The code is plain JavaScript with **no runtime dependencies**, split into small modules in [`src/`](src/) and concatenated by `npm run build`.

---

## Limits and troubleshooting

<details>
<summary><b>No file was downloaded</b></summary>

Browsers can silently block automatic downloads, especially after several in a row. Press the **Download** button in the panel (a real click is always allowed). If you see a blocked-download icon in the address bar, choose "Always allow".
</details>

<details>
<summary><b>A dropdown came back empty</b></summary>

The panel names it. Usual causes: it is **disabled**, it **depends on another field** (choose the parent value first, then capture), or it **loads results as you type** (turn on *Probe type-ahead*). If your page uses an unusual widget, add its trigger with `extraTriggers`.
</details>

<details>
<summary><b>An iframe is missing</b></summary>

Only **same-origin** iframes can be read by page scripts. Cross-origin ones (embedded job boards, payment forms) are kept as normal iframes that work online, and PageFossil warns you. To capture one, run PageFossil inside that frame (in DevTools, pick the frame in the console's context menu, then paste the script).
</details>

<details>
<summary><b>The saved page does not submit or validate</b></summary>

By design. The saved copy does not run the site's own JavaScript. Dropdowns, menus and popups are replayed from what was recorded; everything else is a faithful, static picture.
</details>

<details>
<summary><b>A site blocks the bookmarklet</b></summary>

Some security policies block `javascript:` bookmarks. Use the extension (Option B), which injects the script in a way those policies allow.
</details>

**Known limits:** dependent dropdowns show only the options for the value currently selected; server-side search lists are only partly captured; a selected value shown as plain text in a custom widget is not cleared by *Redact*; passwords are never copied.

---

## Privacy and responsible use

- **Everything runs inside your browser tab.** PageFossil makes no analytics or upload requests. The only network requests it makes are fetches of the page's own fonts and images so they can be embedded.
- Saved files can contain **personal data you typed**. Use *Redact my answers* before sharing a capture.
- PageFossil does not log in, solve CAPTCHAs, bypass paywalls or submit forms. Use it on pages you are allowed to keep a copy of, and respect each site's terms of service.

---

## Project layout

```
pagefossil/
├── src/              source modules, concatenated into one script by the build
│   ├── 00-header.js  config, helpers, run context
│   ├── 10-zip.js     ZIP writer + CSV
│   ├── 20-engine.js  dropdown + menu capture
│   ├── 30-schema.js  form field extraction
│   ├── 40-snapshot.js  clone, inline, assemble
│   ├── 45-behavior.js  script embedded in saved pages
│   ├── 50-ui.js      control panel (Shadow DOM)
│   └── 60-run.js, 90-footer.js
├── dist/             pagefossil.js, bookmarklet.txt   (built)
├── extension/        Chrome / Edge / Brave extension (Manifest V3)
├── cli/              pagefossil-cli.mjs (Playwright)
├── docs/             GitHub Pages site + demo page
├── tests/            unit + end-to-end tests
├── scripts/          build, make-assets, set-repo, pack-extension
└── assets/           README images (generated from the real tool)
```

## Development

```bash
git clone https://github.com/abhishek6966/pagefossil.git && cd pagefossil
npm run build                      # src/*.js  ->  dist/, extension/, docs/
npm run test:unit                  # fast, no browser
npm i -D playwright && npx playwright install chromium
npm test                           # + end-to-end tests in headless Chromium
node scripts/make-assets.mjs       # regenerate README screenshots
```

Open [`docs/demo.html`](docs/demo.html) in a browser to try every supported pattern by hand.

## Publishing your copy on GitHub

1. Create a repository called `pagefossil` and push this folder.
2. Replace the placeholder everywhere with your GitHub name: `npm run set-repo -- your-github-name && npm run build`
3. **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/docs`.** Your site appears at `https://your-github-name.github.io/pagefossil/` and the drag-to-install button works from there.
4. Optional: upload `assets/social-preview.png` under **Settings → General → Social preview**.
5. Tag a release and attach `dist/pagefossil-extension.zip` (from `npm run pack:extension`).

## Roadmap

- [ ] Verified profiles for common job-application systems, from community reports
- [ ] Cascade capture for dependent dropdowns (pick each country, read its states)
- [ ] Firefox and Safari extension builds
- [ ] Optional compression for the ZIP bundle
- [ ] Capture several steps of a multi-page application into one bundle

Ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Free to use, change and share.

<div align="center"><sub>PageFossil keeps a page the way a fossil keeps a shell: every part, in place.</sub></div>
