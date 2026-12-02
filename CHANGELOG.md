# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## 1.3.4 — Targeted catalog reuse

- Reuse observed custom catalogs by field and dependency context; invalidate only changed, new, replaced or re-enabled controls in targeted mode.
- Track mutations to owned lists and ignore transient menu/focus changes; retain conservative network-driven rechecks outside Quick mode and full verification opt-ins.
- Reduce repeated option DOM reads, skip option subtrees in scroll-container detection, and tolerate list padding/borders in the fully mounted jump heuristic.
- Probe only the configured suspected cap (default 500) unless an explicit total confirms it; report uncertainty rather than claiming universal server coverage.
- Add catalog reuse/rescan counters and a regression for unrelated form changes with dependent child catalogs.

## 1.3.3 — Quick capture

- Add a default Quick panel preset (90-second shared interaction budget, 35-second recursion and capped-search allowances).
- Bulk-read contiguous mounted rows and jump to the pagination boundary; preserve overlapping steps for virtual lists.
- Reduce repeated option-node traversal and use bounded type-ahead probing for suspiciously large result sets, with partial-coverage reporting.
- Sample large apparently independent dependency paths in Quick mode only; keep Balanced and Extended modes for deeper exploration.
- Read previously saved legacy flat catalogs directly without recapturing their dropdowns; mark as unverified.
- Bound menu-review waiting and report candidate truncation. Preserve existing offline replay and compact UI.
- Update documentation and generated extension/bookmarklet artifacts.

## [1.3.2] - 2026-12-01

- Compact, viewport-constrained results card with collapsible warnings and activity, smaller stats and retained download actions.
- Shared interactive deadlines across list traversal, type-ahead search, nested menus and recursive stages; bounded rollback and asset fetches.
- Exact-label search selection, observed implicit submenu paths, and targeted dependency exploration with optional full verification.
- Balanced and extended capture budgets; Finish with results exports partial data without waiting for every branch.
- New regression fixture for delayed search-only nested choices, deadline enforcement and short-screen results.

## [1.3.1] - 2026-11-29

- Separate captured option data from the original live dropdown DOM. Remove tracked popup/listbox shells from saved HTML and conditional state fragments even if the source page ignores close events.
- Normalize managed controls to their closed state; keep native selects, persistent lists and unrelated page menus intact.
- Recreate only one dropdown on demand, with captured menu typography/spacing, viewport-aware positioning, search and keyboard dismissal.
- Prevent the generic menu recorder from replaying captured dropdown surfaces twice.
- Add offline Chromium regression fixtures for stubborn inline/portaled menus and conditional state replacement.

## [1.3.0] - 2026-11-29

- Added deep recursive form exploration, conditional state graph, nested ARIA menu paths and context-aware options.
- Added offline branch replay, condition-aware JSON/CSV, and `form-dependencies.json`.
- Added bounded combination exploration, selection restoration, coverage warnings and stricter branch request guards.
- Added Chromium regression tests for delayed cascading fields and nested custom menus.

## [1.2.0] - 2026-11-29

- Replaced the 60-step / 400 ms early exit with deep, overlapping list traversal and repeated bottom scroll/wheel probes.
- Wait for delayed batches and active loading indicators; rediscover scroll containers while traversing.
- Preserve partial options and report safety limits and incomplete ARIA counts in the schema and warnings.
- Apply the same traversal to optional type-ahead results; mark these as search-probed, not exhaustive.
- Added Chromium regression coverage for delayed pagination, virtualized lists, offline playback of captured options and partial capture warnings.

## [1.1.0] - 2026-11-28

Safety release: clicking must never quietly change data.

### Added
- **Guard** (`src/25-guard.js`): while PageFossil clicks, write requests (`PUT`, `PATCH`, `DELETE`, `sendBeacon`) are blocked, `confirm` / `alert` / `prompt` / `window.open` are stopped, and every request the page makes is logged. Modes: `writes` (default), `strict`, `off`.
- **Review step** in the panel: tick which menus may be clicked. Menus guessed from class names whose label sounds like an action are skipped and shown unticked.
- **Activity report** in the panel and in `form-fields.json`.
- Options `guardNetwork`, `blockDialogs`, `reviewCandidates`, `excludeSelectors`; CLI flags `--network`, `--read-only`, `--allow-dialogs`, `--exclude`.
- Safety test fixture (`tests/fixtures/risky-dashboard.html`) and 11 new tests.

### Fixed
- A list the page left open could be credited to the next dropdown, giving it the wrong options.
- One open strategy could fall back to clicking the first button anywhere on the page.
- Type-ahead probing left the field empty instead of restoring its original text.
- README and site claimed PageFossil "does not submit forms"; replaced with an accurate Safety section.

## [1.0.0] - 2026-11-24

First public release.

### Added
- Control panel (Shadow DOM) with options, live progress, cancel, statistics and warnings per field.
- Dropdown engine that opens every dropdown **one at a time**, closes the previous one first, and tries several open strategies.
- Full-list reading for virtualized and infinite-scroll lists.
- Optional type-ahead probing (types a to z into empty search dropdowns).
- Menu recorder for click menus, hover menus, accordions and popups, replayed in the saved file.
- Form field export: label, type, required flag, section and all options, as JSON and CSV, plus `dropdowns.json`.
- ZIP bundle (page + JSON + CSV) built in the browser with a dependency-free writer.
- Open Shadow DOM, same-origin iframes (as `srcdoc`) and `<canvas>` capture.
- Embedded images (using `currentSrc`) and fonts; stylesheets keep their media conditions.
- `redactValues` option; passwords are never copied.
- Chrome / Edge / Brave extension (Manifest V3), bookmarklet, console script and Playwright CLI.
- GitHub Pages site with a live bookmarklet builder, and a demo / test-bench page.
- Unit and end-to-end test suites.
