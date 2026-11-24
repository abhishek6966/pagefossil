# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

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
