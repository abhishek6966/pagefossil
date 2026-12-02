<div align="center">

<img src="assets/readme-hero.gif" alt="PageFossil — Capture the page. Preserve the choices. Animated illustration of the capture engine." width="100%">

</div>

[![Version](https://img.shields.io/badge/version-1.3.4-2a55f5?style=flat-square)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-15a69a?style=flat-square)](LICENSE)
![Chrome extension](https://img.shields.io/badge/Chromium-Manifest_V3-2a55f5?style=flat-square)
![Local capture](https://img.shields.io/badge/capture-local-f5b93a?style=flat-square)
![Exports](https://img.shields.io/badge/export-HTML%20%7C%20JSON%20%7C%20CSV-52637e?style=flat-square)

**A browser-first web archiver that preserves the observed choices and structure of dynamic forms — not just a static screenshot.**

Explore dropdowns, lazy-loaded lists and conditional fields. Save a replayable offline HTML page alongside structured form data.

[Official website](https://abhishek6966.github.io/pagefossil/) · [Watch demo](#watch-the-demo) · [Install](#install) · [How to use](#quick-start) · [Features](#what-it-handles) · [Export files](#understanding-your-download) · [Architecture](#how-it-works) · [GitHub publishing](#publishing-your-copy-on-github)

<sub>Animated graphics are local repository assets. <a href="assets/readme-hero.png">Static header</a> · <a href="CHANGELOG.md">Release history</a></sub>

---

## Watch the demo

[![PageFossil animated demo preview](assets/pagefossil-demo-preview.gif)](https://abhishek6966.github.io/pagefossil/#watch)

**[▶ Watch the full 54-second demo](https://abhishek6966.github.io/pagefossil/#watch)** · [MP4 in the repository](docs/assets/pagefossil-demo.mp4) · [Try the interactive demo](https://abhishek6966.github.io/pagefossil/demo.html)

The GIF plays directly in this README. The video illustrates v1.3.1; the v1.3.2 capture budget and compact result panel are described below. The full MP4 plays in the GitHub Pages video player; the repository copy is also available if Pages is not yet deployed. The walkthrough combines product screenshots and illustrative animations.

## What's new in v1.3.4

**Targeted catalog reuse:** A completed dropdown catalog is retained within its observed dependency context. Form mutations are matched to the affected field or its owned menu, including hidden menus, rather than automatically reopening every custom field. Changes in a child catalog trigger a targeted rescan, while unrelated catalogs reuse their existing data. Quick mode also reuses catalogs after ambiguous changes and reports potentially unverified server-only dependencies. Balanced/Extended conservatively recheck when requests indicate possible hidden changes; Verify all lists and Explore combinations deliberately perform broader verification. The dependency report includes `reused` and `rescanned` counters (catalog operations, not unique fields).

Mounted list detection now tolerates normal list padding and borders, eliminates duplicate DOM reads, and can jump directly across fully mounted option ranges even during targeted option lookup. Virtualized lists still use overlapping steps. Search recovery remains bounded and is performed when a catalog matches the configured suspected cap without a reported matching total; other server caps may not be detected.

**Quick capture:** The default panel preset prioritizes obtaining the exposed form fields and option lists. For fully mounted contiguous rows it reads the batch directly and scrolls to the bottom to trigger further pagination; recycled virtual lists still use overlapping scroll steps. Searchable lists matching the configured suspected cap (exactly 500 labels by default), without an explicit matching total, are treated as potentially capped and probed through the normal UI, prioritizing initials absent from the initial list. This is a heuristic, not a guarantee of server catalog completeness. Quick mode uses shorter idle waits and samples three stable selection paths in large apparently flat catalogs before deferring additional branches. All observed labels remain in the export, and unverified coverage is reported. Choose Balanced or Extended and Verify all lists for slower, broader exploration. The time budgets govern interactions, not exact end-to-end download duration.

An older flat PageFossil HTML file containing its saved option data can be re-read without scanning the dropdowns. No missing live choices can be recovered from that offline file. Capture the original website to discover additional options.


| Release | Capability |
| --- | --- |
| **1.3.4 — targeted catalog reuse** | Field-specific invalidation, fewer repeated catalog scans, more efficient mounted-list traversal and rescan counters. |
| **1.3.3 — Quick capture** | Bulk reads contiguous mounted lists, jumps to pagination boundaries, prioritizes missing initials in potentially capped search lists, samples large flat dependency catalogs in Quick mode, and directly reuses legacy offline option data. |
| **1.3.2 — bounded exploration and compact results** | Shared interactive deadline, per-context budgets, implicit nested menu discovery, targeted branch exploration, exact search selection, compact result card and Finish with results. |
| **1.3.1 — clean offline replay** | Captured dropdowns start closed; one reconstructed dropdown opens at a time. Search, keyboard controls, viewport-aware positioning and nested-state cleanup. |
| **1.3.0 — recursive exploration** | Follow dependent dropdowns, nested ARIA menus, conditional fields and optional combinations. Export observed branch dependencies and replay them offline. |
| **1.2.0 — deep list traversal** | Scroll overlapping viewports, wait for additional batches, collect virtualized rows, repeatedly check the bottom and report partial results. |
| **1.1.0 — safer capture** | Review candidate menus, intercept supported network writes and dialogs, and inspect an activity report. |

> [!IMPORTANT]
> PageFossil reconstructs **observed and supported** interactions. It is not a complete website clone, a backend database extractor, or a guarantee of exhaustive capture. Use it only on pages you are authorized to archive.

## Why PageFossil?

Modern forms build their dropdown lists **only when you click them**. A browser "Save as", or a plain DOM snapshot, never sees those lists, so the saved copy opens to an empty dropdown. Long lists, search-as-you-type boxes, language menus and popups fare no better.

PageFossil clicks first, then saves. It opens dropdowns **one at a time**, accumulates exposed options across lazy-loaded and virtualized lists, explores supported selection dependencies, records menus and popups, and builds a replayable offline snapshot. The original site's backend and arbitrary JavaScript are not recreated.

<p align="center"><img src="assets/before-after.png" alt="Left: a static snapshot whose dropdown opens empty and loses the star widget and chart. Right: the PageFossil copy with the full list and everything intact." width="100%"></p>

**Typical uses**

- Keep a copy of a **job application form** before it closes, with every option you can choose from.
- Audit or document a form: which fields exist, which are required, what each dropdown allows.
- Hand QA or a translator a faithful offline copy of a page state.
- Collect option lists (countries, degrees, departments) as clean JSON.

---

## Quick start

<p align="center"><img src="assets/readme-pipeline.gif" alt="Animated pipeline: discover, explore, preserve, replay" width="100%"></p>

### 1. Install and open PageFossil

Install the [Chrome extension](#option-b-chrome-extension) (recommended), or use the [bookmarklet](#option-a-bookmarklet-fastest), [browser console](#option-c-browser-console) or [CLI](#option-d-command-line-batch-headless). Open the actual form or webpage you want to archive, dismiss cookie banners manually, and expand any collapsed sections you want included. If the job posting has a separate Apply page, open it first. Pin the extension and click its icon (or use `Alt + Shift + F`).

### 2. Choose capture settings

| Panel setting | Recommended use |
|---|---|
| **Record menus & toggles** | On for menus, accordions and other supported toggles. |
| **Include iframes** | On for accessible same-origin embedded forms. |
| **Embed images / Embed fonts** | On for better offline visual fidelity. |
| **Deep form exploration** | On for nested dropdowns, dependent choices and conditional fields. Default in the browser panel. |
| **Time budget** | Quick (default in panel): 90-second interaction budget, including up to 35 seconds for recursion, and up to 35 seconds for capped-list probing. Quick samples large apparently independent branches; use Balanced or Extended for broader verification. Balanced: 4-minute interaction budget, including up to 2 minutes of recursive exploration. Extended: 10 minutes, including up to 6 minutes of recursive exploration. Packaging and bounded rollback may add time. |
| **Verify all lists (slower)** | Re-scan unchanged custom lists rather than reusing known lists. Use when hidden dependencies may exist; still bounded. |
| **Explore combinations (very slow)** | Optional: turn on when independent selections can interact. Expect many branches and longer captures. |
| **Probe type-ahead (slow)** | On for dropdowns that show results only after typing; samples search queries rather than guaranteeing a full catalog. |
| **Redact my answers** | On before sharing; reduces copied form values but does not remove every possible personal detail. |
| **Review menus first / Block dialogs** | Keep on; inspect proposed interactions before continuing. |
| **Allow POST in deep mode** | Keep off unless an authorized, trusted form requires POST for option lookups. POST can modify data. |
| **While clicking** | Prefer **Read-only (allow only GET)** on sensitive forms; the default write-blocking mode permits POST outside deep exploration. |
| **Output** | Choose **ZIP: page + JSON + CSV** for full structured exports, or **Single HTML file** for the offline page alone. |

### 3. Capture the page

1. Click **Capture this page**. If a review screen appears, untick any risky or unnecessary menus and click **Click the ticked menus** (or **Skip menu recording**).
2. Keep the page open while PageFossil explores available choices. Large school lists and dependent forms may take longer than simple pages. Avoid interacting with the live form. **Finish with results** ends further exploration, attempts to restore selections and exports the observed data; **Cancel** discards the current capture. The time budget bounds interactive scanning, not manual review, browser stalls, rollback or packaging.
3. On the compact finish screen, inspect field/option counts and expand the warnings or page activity rows. The card fits the viewport and scrolls internally when needed. A partial capture is not evidence that every option was found.
4. Click **Download** if the automatic download was blocked. You can also choose **HTML only**, **Preview**, **Copy fields (JSON)** or **Capture again**.

### 4. Access and use your saved page

For a ZIP, extract it first, then double-click `page.html` to open it in Chrome, Edge or another compatible browser. All managed custom dropdowns start closed. Click a field to open its saved list, type to search, use the keyboard, or select a parent value to replay the captured child state. Click outside or press Escape to dismiss. You can fill the offline copy for inspection, but it is **not a live job application and does not submit to the original site**. Recapture any older HTML with v1.3.2 to receive the closed-menu and bounded-exploration fixes.

### Compact results panel (v1.3.2)

<p align="center"><img src="assets/readme-compact-v132.png" alt="PageFossil v1.3.2 results panel on a 500 by 380 viewport, with compact stats and collapsed warnings" width="500"></p>

## Understanding your download

```text
Job Application/
├── page.html                 Offline page and supported interaction replay
├── form-fields.json          Field metadata, options, conditions and warnings
├── form-fields.csv           Spreadsheet-friendly field records
├── dropdowns.json            Captured option lists grouped by field label
├── form-dependencies.json    Observed branches, paths and coverage (deep mode, when present)
└── README.txt                Notes about the exported capture
```

| File | How to access it |
|---|---|
| `page.html` | Open directly in a browser. Use this to inspect the archived form visually. |
| `form-fields.json` | Open in VS Code or a JSON viewer; inspect `fields`, `warnings`, `activity` and `recursive`. |
| `form-fields.csv` | Import into Excel or Google Sheets (UTF-8). Filter by field label, type, required status and conditions. |
| `dropdowns.json` | Open in a JSON viewer or consume from a script. Use the field schema for disambiguation when labels repeat. |
| `form-dependencies.json` | Inspect parent selection paths, nested menus, branch outcomes and coverage. Only included when recursive reports exist. |

**For job forms:** enable deep exploration and, where useful, type-ahead probing. Enable combinations only when needed; keep read-only safeguards active. Check the school/degree/discipline records and warnings after download rather than assuming a silent endpoint proves the full server catalog was exposed.

---

## Install

### Option A: Bookmarklet (fastest)

1. Open the **[bookmarklet installation page](https://abhishek6966.github.io/pagefossil/#install)**. Under the Bookmarklet tab, find **PageFossil ↗ Drag to bookmarks**.
2. Show the bookmarks bar: `Ctrl + Shift + B` on Windows/Linux or `Cmd + Shift + B` on macOS.
3. Drag the blue button onto the bookmarks bar. Do not merely click it on the website.
4. Open the [interactive demo](https://abhishek6966.github.io/pagefossil/demo.html) or an authorized target webpage.
5. Click the saved PageFossil bookmark in the browser bar, then **Capture this page**.

<p align="center"><img src="assets/readme-bookmarklet-install.png" alt="Option A installation panel: blue PageFossil drag button, Copy bookmarklet URL and Download URL controls" width="100%"></p>

**Manual fallback:** Click **Copy bookmarklet URL** on the installation page, or open [dist/bookmarklet.txt](dist/bookmarklet.txt) and copy its complete `javascript:` URL. In Chrome Bookmark Manager (`Ctrl + Shift + O`), add a bookmark named PageFossil, paste the URL into its URL field, and save it to the Bookmarks bar. The link contains the full tool. Some browsers or sites limit bookmarklets; use Option B if installation or execution fails.

**If the website looks like a plain GitHub README:** the repository may be publishing its root instead of `/docs`. Follow [the Pages publishing steps](#enable-the-public-website-and-bookmarklet). Until deployment is corrected, Option B or the manual local bookmarklet method works without GitHub Pages.

<details>
<summary>Build the bookmarklet yourself</summary>

```bash
npm run build
cat dist/bookmarklet.txt        # the full javascript: URL (PowerShell: Get-Content dist/bookmarklet.txt -Raw)
```
</details>

### Option B: Chrome extension

**Recommended: no Node.js, npm or server required.**

1. On GitHub, click **Code → Download ZIP**, or clone the repository. Extract the archive to a permanent local folder. If using the standalone extension ZIP from a release, extract it as well.
2. In Chrome, enter `chrome://extensions/` in the address bar. On Edge use `edge://extensions/`.
3. Switch on **Developer mode**, then click **Load unpacked**.
4. Select the extracted project's `extension/` folder (or the extracted standalone folder that directly contains `manifest.json`). Do not select the ZIP itself.
5. Open the browser's Extensions menu (puzzle icon), pin PageFossil, navigate to the target webpage, and click the PageFossil icon (or press `Alt + Shift + F`).
6. Follow [Quick start](#quick-start). To update later, replace the unpacked files with the new release, click **Reload** on its extension card and refresh the target webpage before capturing again.

The packaged extension can also be built from the project root:

```bash
npm run build
npm run pack:extension
```

The resulting ZIP is `dist/pagefossil-extension.zip`. Loading it unpacked does not require a Chrome Web Store listing.

Designed for Chrome 111+ and compatible Chromium browsers such as Edge and Brave. It uses the `activeTab` permission, so it only touches the tab you click on, and only when you click. To make a store-ready zip: `npm run pack:extension`.

### Option C: Browser console

1. Press `F12`, open the **Console** tab.
2. Review the local source, then paste the contents of [`dist/pagefossil.js`](dist/pagefossil.js) only if you trust it. Do not paste code supplied by unknown parties into DevTools.
3. Press Enter, then **Capture this page**.

### Option D: Command line (batch, headless)

```bash
git clone https://github.com/abhishek6966/pagefossil.git && cd pagefossil
npm install --no-save playwright
npx playwright install chromium

node cli/pagefossil-cli.mjs https://example.com/apply --zip --out saved --recursive --read-only
node cli/pagefossil-cli.mjs https://example.com/apply --zip --combinations --typeahead --redact
node cli/pagefossil-cli.mjs --help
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
| `--network <mode>` | `writes` (default), `strict` or `off`. `--read-only` is the same as `strict` |
| `--allow-dialogs` | Let `confirm` / `alert` / `prompt` / `window.open` through (blocked by default) |
| `--exclude <selector>` | Never click this element or anything inside it (repeatable) |
| `--no-menus`, `--no-images`, `--no-fonts`, `--no-iframes` | Turn parts off |
| `--recursive` | Enable recursive form and nested menu exploration (CLI default is off) |
| `--combinations` | Enable recursive exploration plus bounded independent combinations |
| `--recursive-post` | Permit POST during deep exploration; trusted forms only |
| `--typeahead` | Probe type-ahead dropdowns by typing a to z (slow) |
| `--redact` | Do not copy what was typed into the form |
| `--headed`, `--viewport WxH` | Show the browser / set its size |

---

## The control panel

> The first screenshot is the previous v1.3.1 capture panel, taken in Chromium on the bundled demo. The progress, review and result screenshots are from earlier versions; the animations are explanatory illustrations, not live recordings.

<p align="center">
  <img src="assets/readme-panel-v131.png" alt="PageFossil v1.3.1 panel with deep form exploration settings" width="32%">
  <img src="assets/shot-running.png" alt="PageFossil panel, capturing" width="32%">
  <img src="assets/shot-done.png" alt="PageFossil panel, finished with statistics" width="32%">
</p>

The panel lives in a Shadow DOM, so the page's styles cannot break it and it is never part of the saved copy. When a capture finishes it tries to download automatically. **Browsers sometimes block automatic downloads, so there is always a Download button as well.** Other buttons: HTML only, Preview, Copy fields (JSON), Capture again.

The finish screen tells you what it found, warns by name about any dropdown it could not read, and shows an **activity report**: intercepted requests the page made while PageFossil was clicking, which write requests were blocked, and which dialogs were stopped.

<p align="center"><img src="assets/shot-review.png" alt="The review step: a list of menus with checkboxes; an item that looks like an action is unticked and labelled" width="48%"></p>

The **review step** (on by default in the panel) shows the menus PageFossil is about to click. Anything that looks like an action is unticked and labelled, so you stay in control.

---

## What it handles

The project contains automated tests for these patterns, including the [demo page](docs/demo.html), recursive fixtures and closed-menu regression fixtures. This table describes implemented coverage, not a claim that every browser or live website has been verified. The v1.3.2 targeted browser checks use local fixtures; live job application sites are not verified.

| Pattern | Status |
|---|---|
| Recursive dependent dropdowns and conditional fields | Targeted fixture coverage |
| Nested ARIA menu / tree paths and offline replay | Targeted fixture coverage |
| Search-only unmarked nested menus | New v1.3.2 regression fixture |
| Stalled loading and shared scan deadline | New v1.3.2 regression fixture |
| Compact results on short screens | New v1.3.2 regression fixture |
| Stale dropdown cleanup and single-popup offline behavior | Targeted fixture coverage |
| Delayed list loading and virtualized rows | Targeted fixture coverage (124 and 420 options in regression fixtures) |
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
| Write requests and dialogs from the page blocked while it clicks; action-looking buttons skipped; review step; activity report | Tested (see [Safety](#safety-what-pagefossil-clicks-and-what-it-blocks)) |
| A list the page leaves open is never credited to the next dropdown | Tested |
| The extension, the bookmarklet, the CLI and the ZIP bundle | Tested |
| Real job sites (Greenhouse, Lever, Workday, Oracle, Ashby) and business apps (Jira, Salesforce and similar dashboards) | **Not yet verified.** The demo and the risk fixture reproduce common patterns; please [report results](https://github.com/abhishek6966/pagefossil/issues/new?template=site_report.md). On live business apps, read [Safety](#safety-what-pagefossil-clicks-and-what-it-blocks) first |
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
| `recursiveForms` | `false` (panel defaults on) | Explore supported conditional fields and nested choices |
| `recursiveCombinations` | `false` | Also explore independent choice combinations |
| `recursiveSearch` | `true` | Probe empty type-ahead lists in dependency contexts |
| `recursiveAllowPost` | `false` | Allow POST during branch exploration; trusted forms only |
| `recursiveMaxBranches` | `2000` | Selection attempt limit |
| `recursiveMaxMenuBranches` | `1000` | Nested menu branch limit |
| `recursiveMaxDepth` | `16` | Maximum recursive depth |
| `recursiveMaxMs` | `120000` | Recursive stage budget (2 minutes) |
| `captureMaxMs` | `240000` | Shared interaction budget across the capture (4 minutes) |
| `recursiveContextMaxMs` | `35000` | One contextual option scan |
| `recursiveSearchWaitMs` | `1800` | Exact search result polling window |
| `recursiveVerifyAll` | `false` | Re-scan unchanged custom controls when true |
| `restoreMaxMs` | `12000` | Bounded selection rollback allowance |
| `assetTimeoutMs` / `assetMaxMs` | `10000` / `30000` | Per-asset / shared asset embedding time budget |
| `recursiveMaxBytes` | `40000000` | Approximate graph storage budget |
| `recursiveSettleMs` | `1800` | Wait for conditional state changes |
| `recursiveLoadingMs` | `45000` | Maximum loading wait |
| `typeaheadProbe` | `false` | Type a to z into empty type-ahead dropdowns and merge the results (the original text is put back afterwards) |
| `guardNetwork` | `'writes'` | While clicking: `'writes'` blocks PUT / PATCH / DELETE and `sendBeacon`; `'strict'` allows only GET / HEAD / OPTIONS; `'off'` only logs |
| `blockDialogs` | `true` | Answer `confirm` with "no", ignore `alert`, return `null` from `prompt`, stop `window.open` |
| `reviewCandidates` | `false` (`true` in the panel) | Ask which menus to click before clicking them |
| `excludeSelectors` | `[]` | Never click these elements, or anything inside them |
| `redactValues` | `false` | Do not copy anything you typed into the form |
| `openWaitMs` | `1200` | How long to wait for a list to appear (raised automatically for Workday, Oracle, SuccessFactors) |
| `scrollSteps` | `10000` | Safety ceiling on scroll movements per list (not the normal end condition) |
| `scrollSettleMs` | `300` | Wait after each overlapping viewport scroll for virtualized rows to render |
| `scrollIdleMs` | `4000` | Require this much quiet time at the bottom plus at least three bottom checks |
| `scrollProbeMs` | `1000` | Interval for repeated bottom scroll/wheel events |
| `scrollLoadingMs` | `45000` | Maximum time without progress when a loading indicator remains visible |
| `scrollMaxMs` | `90000` | Maximum time for an individual list traversal (90 seconds), also subject to shared budget |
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
result.schema        // { page, stats, warnings, fields: [...], recursive, activity }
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

**Closed-state offline export (v1.3.1)** — Original transient dropdown menus are excluded from the saved DOM and recursive branch fragments. Captured option data is retained; opening a field recreates a single popup with captured typography and spacing, local search, keyboard navigation and outside-click dismissal. This reproduces captured interactions, not arbitrary live site scripts or server functionality. Regenerate older HTML exports with the updated version.

**Bounded recursive exploration (v1.3.2)** — Exact-label search avoids draining an empty list before selecting a known result. The engine recognizes observed submenu transitions even without explicit ARIA hierarchy hints, reuses known lists in stable contexts, prioritizes newly introduced or changed dependent fields, and prevents independent fields from multiplying into unnecessary combinations by default. Enable Verify all lists or Explore combinations for broader but slower exploration. Unvisited, failed and uncertain branches are reported, not asserted complete. A shared deadline applies inside scroll, search, menu and recursion loops; Finish with results requests early completion and bounded rollback. Asset fetches also have time limits.

**Recursive form exploration (v1.3.0)** — Enabled by default in the browser extension panel. `Deep form exploration` walks selectable native dropdowns, custom listboxes and explicitly identified nested ARIA menu/tree branches, radios, checkboxes and multi-select choices. It tests selections, waits for DOM mutations/loading indicators, detects new or changed fields and options, captures each observed dependency path, and attempts to restore the original selections before moving on. `Explore combinations` also tests bounded combinations of independent controls (can be exponentially slower); without it the engine descends only when a dependency is observed. It probes empty search-only dropdowns with configured letters, but a search-restricted server catalog cannot be proven exhaustive.

- `page.html` replays captured branches and submenu paths offline, preserving common unaffected input values where possible.
- `form-dependencies.json` records states, paths, context-specific options, attempted edges, status, safety limits and warnings. `form-fields.json` and CSV also include changed/new fields with their conditions.
- Deep exploration blocks non-read fetch/XHR and programmatic form submission by default. `Allow POST in deep mode` is an explicit opt-in for trusted forms whose option lookups use POST. Browser-side guards are best effort, not a sandbox; do not run on a sensitive or auto-saving form. No submission or arbitrary Next/Continue buttons are intentionally clicked.
- The default bounds are 2,000 selection attempts, 1,000 nested menu branches, 16 levels, 2 minutes for the recursive stage, and approximately 40 MB of recursive graph data per document. Interactive exploration is also subject to a shared 4-minute budget and individual dropdown limits; the panel offers an extended mode. Reused lists and unvisited branches are reported as uncertain coverage. `observed-paths` means observed branches under the chosen mode, not a proof of a complete backend catalog. `partial` and individual edge outcomes indicate inaccessible, timed-out, skipped or failed branches. Closed shadow roots, cross-origin iframes, CAPTCHA, unrecognized custom widgets, search-only limits, non-reversible widgets, hidden server rules and unvisited multipage forms may not be captured. File inputs are metadata only; the engine never attaches files. Offline fragments reconstruct supported form behavior, not the original backend or arbitrary scripts.
- API: `PageFossil.run({recursiveForms:true, recursiveCombinations:true})`; CLI: `--recursive` or `--combinations`. `recursiveMaxBranches`, `recursiveMaxDepth`, `recursiveMaxMs`, `recursiveMaxBytes`, `recursiveSettleMs`, `recursiveLoadingMs`, `recursiveSearch`, and `recursiveAllowPost` can be configured via the API or `PAGEFOSSIL_CONFIG`. Legacy API/CLI captures stay non-recursive unless opted in.

**Deep dropdown traversal (v1.2.0):** PageFossil reads the list from top to bottom with overlapping viewport steps, accumulates unique visible option labels, and repeatedly triggers scroll and wheel events at the bottom. New options, changed rendered rows, changed geometry, and loading indicators restart the completion check. It waits through delayed batches before moving to the next field. `form-fields.json` includes `optionCapture` for custom dropdowns (`observed-end`, `partial`, `search-probed`, or `not-captured`). Partial results are retained and warnings explain safety limits, stalled scrolling, disappearing lists, or an unmet reported ARIA count. `observed-end` is an observed UI endpoint, not proof of an entire server-side catalog. Search-only, query-capped, inaccessible, or very slow unmarked lists may still require site-specific handling; optional type-ahead probing samples configured queries rather than proving catalog completeness. The HTML, CSV and dropdown JSON use the captured options.

```mermaid
flowchart LR
  A[Live page] --> B["Engine<br/>opens each dropdown,<br/>one at a time"]
  B --> C["Reads exposed options<br/>scrolls long lists,<br/>types into search boxes"]
  A --> D["Watches the DOM while it<br/>clicks / hovers menus"]
  C --> E[Form fields]
  D --> F[Snapshot]
  C --> R[Recursive dependency graph]
  R --> E
  R --> F
  E --> F
  F --> G["page.html<br/>CSS + fonts + images inline<br/>+ small replay script"]
  E --> H["form-fields.json / .csv<br/>dropdowns.json"]
  R --> I["form-dependencies.json"]
```

0. **Guard.** Because clicking runs the page's own code, PageFossil first logs intercepted requests, applies the configured network and dialog guards, and attempts to restore state when it finishes.
1. **Engine.** Finds comboboxes and listbox buttons, opens each with a series of strategies (click, pointer events, <kbd>ArrowDown</kbd>, toggle button, <kbd>Enter</kbd>) and **makes sure the previous list is closed before the next one opens**, so options are never attributed to the wrong dropdown. It steps through long lists so virtualized and infinite-scroll lists are traversed to an observed endpoint or reported limit.
2. **Menu recorder.** For menus that are not ARIA dropdowns, it watches exactly which attributes and nodes change when the menu opens (by click, or by hover) and stores that. Effects that repeat for many triggers are treated as page-wide noise and dropped.
3. **Snapshot.** Clones the DOM, keeps open shadow roots, turns same-origin iframes into `srcdoc`, canvases into images, copies your typed values (unless redacted), inlines CSS (with media queries preserved), fonts and images, and makes every URL absolute.
4. **Replay script.** A small script is embedded in the file. It shows the captured options when you click a dropdown (with filtering and keyboard support), replays recorded menus, and lets "Not now" close popups, all without the original site's JavaScript.

The in-browser code is plain JavaScript with **no runtime dependencies** (the CLI needs Playwright), split into small modules in [`src/`](src/) and concatenated by `npm run build`.

---

## Safety: what PageFossil clicks, and what it blocks

To read a dropdown, PageFossil has to open it. **That runs the page's own code**: a menu that lazy-loads its options sends a request, a field that saves on blur sends a save, a "Close" button shows a confirm dialog. On a dashboard (Jira, Salesforce, an admin console) that matters, so PageFossil limits what a click can do.

The project includes a purpose-built test page ([`tests/fixtures/risky-dashboard.html`](tests/fixtures/risky-dashboard.html)) with a "Close case" button next to a menu, a menu that sends telemetry when opened, lists that load from an API, and fields that save on blur. Before the guards, a capture sent `POST /api/close` (after a confirm) and two `PATCH` saves. With the defaults it sends none of them.

| Protection | Default | Change it |
|---|---|---|
| Menus it only *guessed* from class names are skipped when their label sounds like an action (Save, Delete, Close, Run, Sign out, Approve, ...) | on | tick them in the review step, or `extraTriggers` |
| **Review step**: you tick which menus may be clicked | on in the panel | untick "Review menus first" |
| Write requests blocked: `PUT`, `PATCH`, `DELETE`, `sendBeacon` | `guardNetwork: 'writes'` | `'strict'` blocks everything except GET; `'off'` only logs |
| Dialogs: `confirm` answers no, `alert` ignored, `prompt` returns null, `window.open` stopped | on | `blockDialogs: false` |
| `excludeSelectors`: elements it must never click | none | `excludeSelectors: ['#delete', '.danger']` |
| A list the page leaves open is never credited to the next dropdown | always | |
| Type-ahead probing restores the field's original text | always (the probe itself is opt-in) | |
| It never clicks "the first button on the page" to open something | always | |
| **Activity report**: intercepted requests and dialogs, in the panel and in `form-fields.json` | always | |

**What this does not guarantee**

- In the default mode **`POST` requests are allowed**, because many apps read data with `POST` (GraphQL, Salesforce Aura). A `POST` that writes goes through, and the activity report shows it. If the lists you need load with `GET`, use **`'strict'`**. If the app reads with `POST`, strict mode can leave its dropdowns empty.
- Code that saved a reference to the original `fetch` before PageFossil ran, Web Workers, service workers and WebSockets are outside its reach.
- A `GET` request that has side effects, and JavaScript navigation (the browser asks before leaving), are not blocked.
- Scrolling the page to load lazy content is also a page action. It can load more records (reads).
- Anything you leave ticked in the review step will be clicked.
- Blocked writes can make an app show an error message while it is being captured. That is the guard working.
- **Not tested on real Jira or Salesforce.** The fixture reproduces the patterns, not those products.

**Recommended on business apps:** use a sandbox or read-only account, keep the review step on, use `'strict'` where lists load via `GET`, and read the activity report afterwards. Do not run it on production records you cannot afford to touch.

---

## Limits and troubleshooting

<details>
<summary><b>No file was downloaded</b></summary>

Browsers can silently block automatic downloads, especially after several in a row. Press the **Download** button in the panel (a real click is always allowed). If you see a blocked-download icon in the address bar, choose "Always allow".
</details>

<details>
<summary><b>A dropdown came back empty or incomplete</b></summary>

The panel names it. Usual causes: it is **disabled**, it **depends on another field** (enable deep exploration, or choose the parent value first and capture that context), or it **loads results as you type** (turn on *Probe type-ahead*). If your page uses an unusual widget, add its trigger with `extraTriggers`.
</details>

<details>
<summary><b>An iframe is missing</b></summary>

Only **same-origin** iframes can be read by page scripts. Cross-origin ones (embedded job boards, payment forms) are kept as normal iframes that work online, and PageFossil warns you. To capture one, run PageFossil inside that frame (in DevTools, pick the frame in the console's context menu, then paste the script).
</details>

<details>
<summary><b>The saved page does not submit or validate</b></summary>

By design. The saved copy does not run the site's own JavaScript. Supported dropdowns, conditional fields, menus and popups are replayed from what was recorded. Other behaviors may be static, incomplete or require the original website.
</details>

<details>
<summary><b>A site blocks the bookmarklet</b></summary>

Some security policies block `javascript:` bookmarks. Use the extension (Option B), which injects the script in a way those policies allow.
</details>

<details>
<summary><b>All dropdowns overlap in an older downloaded HTML</b></summary>

Install v1.3.4, reload the extension and refresh the original webpage. Capture again: the new snapshot excludes tracked temporary listboxes and reconstructs dropdowns on demand. Existing HTML files do not update automatically. If a new capture still overlaps, report the site and a redacted example via the issue template.
</details>

**Known limits:** deep exploration captures observed dependency paths within configured bounds; server-side search lists may be incomplete; closed shadow roots and inaccessible cross-origin frames are not fully captured; arbitrary multi-page workflows and original server validation are not recreated. A selected value shown as plain text in a custom widget may not be cleared by *Redact*; passwords are never copied.

---

## Privacy and responsible use

- **Everything runs inside your browser tab.** PageFossil itself makes no analytics or upload requests; the only requests it makes are fetches of the page's own fonts and images so they can be embedded. The page you click may make its own requests, which is what the [Safety](#safety-what-pagefossil-clicks-and-what-it-blocks) guards and the activity report are for.
- Saved files can contain **personal data you typed**. Use *Redact my answers* before sharing a capture.
- PageFossil does not log in, solve CAPTCHAs or bypass paywalls, and it never submits a form on purpose. It does click things, though, and a page's own code runs when it does: read [Safety](#safety-what-pagefossil-clicks-and-what-it-blocks). Use it on pages you are allowed to keep a copy of, and respect each site's terms of service.

---

## Project layout

```
pagefossil/
├── src/              source modules, concatenated into one script by the build
│   ├── 00-header.js  config, helpers, run context
│   ├── 10-zip.js     ZIP writer + CSV
│   ├── 20-engine.js  dropdown + menu capture
│   ├── 25-guard.js   blocks writes / dialogs while clicking, logs requests
│   ├── 30-schema.js  form field extraction
│   ├── 35-recursive.js  recursive exploration and conditional state graph
│   ├── 40-snapshot.js  clone, inline, assemble
│   ├── 45-behavior.js  script embedded in saved pages
│   ├── 50-ui.js      control panel (Shadow DOM)
│   └── 60-run.js, 90-footer.js
├── dist/             pagefossil.js, bookmarklet.txt   (built)
├── extension/        Chrome / Edge / Brave extension (Manifest V3)
├── cli/              pagefossil-cli.mjs (Playwright)
├── docs/             GitHub Pages site + demo page
├── tests/            unit + end-to-end tests (+ fixtures/risky-dashboard.html, the safety test page)
├── scripts/          build, make-assets, set-repo, pack-extension
└── assets/           README animations, illustrations and UI screenshots
```

## Development

```bash
git clone https://github.com/abhishek6966/pagefossil.git && cd pagefossil
npm run build                      # src/*.js  ->  dist/, extension/, docs/
npm run test:unit                  # fast, no browser
npm install --no-save playwright
npx playwright install chromium
npm test                           # all discovered tests, including recursive / closed-state tests
node --test tests/recursive.test.mjs tests/closed-snapshot.test.mjs
node scripts/make-assets.mjs       # regenerate README screenshots
```

Open [`docs/demo.html`](docs/demo.html) in a browser to try every supported pattern by hand.

## Publishing your copy on GitHub

This repository already contains the MIT license, contribution and security policies, issue/PR templates, GitHub Actions workflow, demo site and release packaging scripts. No repository has been created or pushed by this project bundle.

### Update the existing repository

The official repository is [abhishek6966/pagefossil](https://github.com/abhishek6966/pagefossil). Clone it first, then copy the updated project files into the cloned directory (including hidden configuration files, but preserving the clone's `.git` directory). This keeps the existing commit history intact. Node.js 18+ and Git are needed for these commands.

```bash
git clone https://github.com/abhishek6966/pagefossil.git
cd pagefossil
# Copy the updated project files here, then run:
npm run build
npm run test:unit
git status
git add .
git commit -m "Update PageFossil to v1.3.4"
git push origin main
```

All official repository URLs are already configured in this bundle. Keep the documentation animation files in `assets/` so relative image links render on GitHub. If you already have a local clone, use it instead of cloning again; pull the latest changes before copying the updated files. Review `git status` before committing and never overwrite `.git`.

### Enable the public website and bookmarklet

Go to **Settings → Pages → Build and deployment → Deploy from a branch → `main` → `/docs` → Save**. Do not choose `/ (root)`: the designed site is in `docs/index.html`, not the root README. After the Pages deployment succeeds, open the following links:

- [Official website](https://abhishek6966.github.io/pagefossil/)
- [Option A bookmarklet installation](https://abhishek6966.github.io/pagefossil/#install)
- [Full video demo](https://abhishek6966.github.io/pagefossil/#watch)
- [Interactive demo](https://abhishek6966.github.io/pagefossil/demo.html)

The `docs/.nojekyll` file enables direct static hosting. GitHub Pages is optional for extension installation. If the site still shows the README, check the latest Pages deployment and confirm the source folder before refreshing.

### Publish an extension release

```bash
npm run pack:extension
git tag v1.3.4
git push origin v1.3.4
```

On GitHub, open **Releases → Draft a new release**, select the tag and attach `dist/pagefossil-extension.zip` (the built ZIP is ignored by Git by design). Add release notes from [CHANGELOG.md](CHANGELOG.md). Optionally upload `assets/social-preview.png` in the repository's social preview settings and add topics such as `web-archiving`, `chrome-extension`, `form-extraction`, `offline-html`, `dropdown`.

## Roadmap

- [ ] Verified profiles for common job-application systems and business apps, from community reports
- [ ] "Pick mode": click only the elements you point at, instead of detecting menus
- [x] Recursive capture for supported dependent dropdowns (v1.3.0)
- [x] Closed-state offline dropdown replay (v1.3.1)
- [x] Compact results and bounded nested exploration (v1.3.2)
- [ ] More site-specific verification and coverage diagnostics
- [ ] Firefox and Safari extension builds
- [ ] Optional compression for the ZIP bundle
- [ ] Capture several steps of a multi-page application into one bundle

Ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Free to use, change and share.

<div align="center"><sub>PageFossil keeps a page the way a fossil keeps a shell: every part, in place.</sub></div>
