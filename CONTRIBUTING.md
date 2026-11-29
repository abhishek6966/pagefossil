# Contributing to PageFossil

Thanks for helping. The most useful contribution is a **report from a real site**: tell us which page worked, which dropdown did not, and what widget it uses.

## Ground rules

- **Plain JavaScript, no runtime dependencies.** The tool must stay one self-contained script that can be pasted into a console or a bookmark.
- **Be honest about what is verified.** If a behaviour is not covered by a test, do not claim it in the README.
- **Privacy first.** No analytics, no network requests other than fetching the page's own assets for embedding.
- **Clicking must stay safe.** Any new click or typing behaviour has to keep `tests/fixtures/risky-dashboard.html` passing: no write request, dialog or changed value may escape the guards. Add a case to that fixture when you add a new way of clicking.

## Set up

```bash
git clone https://github.com/YOUR_USERNAME/pagefossil.git && cd pagefossil
npm run build                       # src/*.js -> dist/pagefossil.js (+ extension/ and docs/ copies)
npm run test:unit
npm i -D playwright && npx playwright install chromium
npm test                            # includes end-to-end tests
```

Edit files in `src/`, never the generated copies (`dist/`, `extension/pagefossil.js`, `docs/pagefossil.js`). Run `npm run build` and commit the result; CI checks that the generated files are up to date.

## Teaching PageFossil a new widget

1. **Reproduce it** in [`docs/demo.html`](docs/demo.html): add the smallest markup + script that behaves like the real widget.
2. **Write a failing test** in `tests/e2e.test.mjs` (what should be captured, what should work in the saved file).
3. **Fix it** in the right module:
   - opening / reading a dropdown: `src/20-engine.js` (add a strategy, or a selector to `LIST_SEL` / `OPTION_SEL`)
   - a field label or type: `src/30-schema.js`
   - something missing from the saved file: `src/40-snapshot.js`
   - something that should work in the saved file: `src/45-behavior.js` (this function is stringified and embedded, so it must not use outer variables)
4. For a site that just needs more patience, add an entry to `PROFILES` in `src/00-header.js`.
5. Run `npm test`, then `node scripts/make-assets.mjs` if you changed the panel (screenshots are generated from the real tool).

## Pull requests

- One topic per pull request, with a short description of the page or widget that motivated it.
- Update `CHANGELOG.md` under an "Unreleased" heading.
- Keep the panel accessible (keyboard, labels, contrast) and the UI text in plain sentence case.

## Reporting a bug

Use the issue templates. Please include the page type (or a minimal HTML example), the browser, the panel's final statistics and the warnings it listed. **Do not attach saved files that contain personal data.**
