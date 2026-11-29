// End-to-end tests: drive a real browser against the bundled demo page.
// Needs Playwright (npm i -D playwright && npx playwright install chromium). Skipped when it is missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let chromium = null;
for (const n of ['playwright', 'playwright-core']) { try { ({ chromium } = require(n)); break; } catch (e) { /* next */ } }
const skip = chromium ? false : 'Playwright is not installed';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO = pathToFileURL(join(root, 'docs/demo.html')).href;
const SCRIPT = readFileSync(join(root, 'dist/pagefossil.js'), 'utf8');

let browser;
test.before(async () => { if (!skip) browser = await chromium.launch(process.env.PAGEFOSSIL_TEST_CHROMIUM ? { executablePath: process.env.PAGEFOSSIL_TEST_CHROMIUM } : {}); });
test.after(async () => { if (browser) await browser.close(); });

async function openDemo(ctx) {
  const page = await (ctx || browser).newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto(DEMO);
  return page;
}
async function capture(page, cfg) {
  await page.evaluate(() => { window.__PAGEFOSSIL_NO_UI = true; });
  await page.addScriptTag({ content: SCRIPT });
  return page.evaluate(async c => {
    const r = await window.PageFossil.run(Object.assign({ consoleLog: false }, c));
    return { html: r.html, schema: r.schema, dropdowns: r.dropdowns, stats: r.stats, warnings: r.warnings, csv: r.csv, activity: r.activity };
  }, cfg || {});
}

let main;     // one shared capture of the demo
test('captures every dropdown, menu, iframe, shadow root and canvas', { skip, timeout: 180000 }, async () => {
  const page = await openDemo();
  main = await capture(page);
  await page.close();
  const d = main.dropdowns;
  assert.equal(d['Country'].length, 47);
  assert.equal(d['Current city'].length, 45);
  assert.equal(d['Experience level'].length, 5);
  assert.equal(d['University (long list, loads as you scroll)'].length, 120, 'lazy list fully read');
  assert.equal(main.stats.iframes, 1);
  assert.equal(main.stats.shadowRoots, 1);
  assert.equal(main.stats.canvases, 1);
  assert.equal(main.stats.toggles, 4);
  assert.ok(main.warnings.some(w => /Current employer/.test(w)), 'type-ahead dropdown is reported, not silently dropped');
});

test('form schema: labels, required flags, radio groups, iframe fields', { skip }, () => {
  const byLabel = Object.fromEntries(main.schema.fields.map(f => [f.label, f]));
  assert.equal(byLabel['First name'].required, true);
  assert.equal(byLabel['Phone'].required, false);
  assert.equal(byLabel['Current city'].required, true, 'asterisk in the label means required');
  assert.equal(byLabel['Experience level'].label, 'Experience level', 'own button text is not part of the label');
  assert.equal(byLabel['Are you authorized to work in the EU?'].type, 'radio-group');
  assert.deepEqual(byLabel['Are you authorized to work in the EU?'].options, ['Yes', 'Yes, with sponsorship', 'No']);
  assert.equal(byLabel['How did you hear about us?'].frame, 'iframe 1');
  assert.ok(main.csv.includes('"Country"'));
});

test('saved file works offline without the original JavaScript', { skip, timeout: 120000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pagefossil-'));
  const file = join(dir, 'saved.html');
  writeFileSync(file, main.html);
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, offline: true });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(pathToFileURL(file).href);

  assert.ok(await p.isVisible('#newsletter'));
  await p.click('#notnow');
  assert.ok(!(await p.isVisible('#newsletter')), '"Not now" closes the popup');

  await p.click('#loc', { force: true });
  assert.equal(await p.locator('.dd-popup [data-dd-opt]').count(), 45);
  await p.locator('.dd-popup [data-dd-opt]', { hasText: 'Berlin' }).click();
  assert.match(await p.locator('#loc').evaluate(el => el.closest('.select__control').textContent), /Berlin/);

  await p.click('#uni', { force: true });
  assert.equal(await p.locator('.dd-popup [data-dd-opt]').count(), 120);
  assert.equal(await p.locator('.dd-popup').count(), 1, 'only one list open at a time');
  await p.click('#exp-btn');
  assert.equal(await p.locator('.dd-popup').count(), 1, 'opening another closes the previous one');
  assert.equal(await p.locator('.dd-popup [data-dd-opt]').count(), 5);

  await p.hover('#lang > button');
  assert.ok(await p.isVisible('.lang-menu'), 'hover menu replays');
  await p.mouse.move(600, 500);
  assert.ok(!(await p.isVisible('.lang-menu')));
  await p.click('#help-btn');
  assert.ok(await p.isVisible('#help-panel'), 'click menu replays');
  await p.click('.faq button >> nth=0');
  assert.ok(await p.isVisible('#a1'), 'accordion replays');

  assert.equal(await p.locator('#country option').count(), 47);
  assert.equal(await p.locator('star-rating').evaluate(el => el.shadowRoot.querySelectorAll('button').length), 5);
  assert.equal(await p.locator('canvas').count(), 0);
  assert.equal(await p.frameLocator('#referral').locator('#src option').count(), 5);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('type-ahead probing finds options that only appear after typing', { skip, timeout: 180000 }, async () => {
  const page = await openDemo();
  const r = await capture(page, { typeaheadProbe: true, typeaheadLetters: 'aeiou', recordToggles: false });
  await page.close();
  const emp = r.dropdowns['Current employer (type to search)'];
  assert.ok(emp && emp.length > 10, 'got ' + (emp && emp.length) + ' employers');
  assert.ok(!r.warnings.some(w => /Current employer/.test(w)));
});

test('redactValues keeps what you typed out of the saved file', { skip, timeout: 180000 }, async () => {
  const typed = async redact => {
    const page = await openDemo();
    await page.fill('#first', 'Ada Lovelace'); await page.fill('#cover', 'My secret cover letter');
    const r = await capture(page, { redactValues: redact, recordToggles: false });
    await page.close();
    return r;
  };
  const kept = await typed(false), redacted = await typed(true);
  assert.ok(kept.html.includes('Ada Lovelace') && kept.html.includes('My secret cover letter'));
  assert.ok(!redacted.html.includes('Ada Lovelace') && !redacted.html.includes('My secret cover letter'));
  assert.ok(!JSON.stringify(redacted.schema).includes('Ada Lovelace'));
});

test('cross-origin iframes are reported instead of silently lost', { skip, timeout: 120000 }, async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.route('http://one.test/**', r => r.fulfill({ contentType: 'text/html', body: '<title>Host</title><h1>Host</h1><iframe src="http://two.test/form"></iframe>' }));
  await page.route('http://two.test/**', r => r.fulfill({ contentType: 'text/html', body: '<select><option>A</option></select>' }));
  await page.goto('http://one.test/');
  const r = await capture(page, { recordToggles: false });
  assert.equal(r.stats.iframesSkipped, 1);
  assert.ok(r.warnings.some(w => /Cross-origin iframe/.test(w)));
  assert.ok(r.html.includes('http://two.test/form'), 'kept as a normal iframe so it still works online');
  await ctx.close();
});

test('panel: capture, automatic download and ZIP bundle', { skip, timeout: 180000 }, async () => {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(DEMO);
  await page.click('#notnow');
  await page.addScriptTag({ content: SCRIPT });
  await page.waitForSelector('#go');
  await page.uncheck('#o-menus');
  const dl = page.waitForEvent('download', { timeout: 120000 });
  await page.click('#go');
  const d = await dl;
  assert.match(d.suggestedFilename(), /\.zip$/);
  await page.waitForSelector('#dl:visible');
  assert.match(await page.locator('#stats').innerText(), /170/);
  const dl2 = page.waitForEvent('download');
  await page.click('#dl-html');
  assert.match((await dl2).suggestedFilename(), /\.html$/);
  await ctx.close();
});

test('panel: cancel stops the run and leaves the page usable', { skip, timeout: 120000 }, async () => {
  const page = await openDemo();
  await page.click('#notnow');
  await page.addScriptTag({ content: SCRIPT });
  await page.click('#go');
  await page.waitForTimeout(1500);
  await page.click('#cancel');
  await page.waitForSelector('#go:visible', { timeout: 20000 });
  await page.click('#first');                                 // page still responds, no leftover guards
  await page.fill('#first', 'still works');
  assert.equal(await page.inputValue('#first'), 'still works');
  // the temporary "don't navigate away" guard must be gone again
  const guardLeft = await page.evaluate(() => {
    const a = document.createElement('a'); a.href = 'https://example.com/elsewhere'; document.body.appendChild(a);
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    a.addEventListener('click', e => e.preventDefault());       // stop the real navigation ourselves, after the guard had its chance
    const before = ev.defaultPrevented; a.dispatchEvent(ev); a.remove();
    return before;
  });
  assert.equal(guardLeft, false);
  await page.close();
});

test('bookmarklet: dist/bookmarklet.txt runs on a page and opens the panel', { skip, timeout: 60000 }, async () => {
  const href = readFileSync(join(root, 'dist/bookmarklet.txt'), 'utf8');
  assert.ok(href.startsWith('javascript:'));
  const page = await openDemo();
  await page.evaluate(h => { location.href = h; }, href);
  await page.waitForSelector('#go', { timeout: 10000 });
  assert.ok(await page.isVisible('#go'));
  await page.close();
});

test('CLI: captures a page and writes files and a valid ZIP', { skip, timeout: 180000 }, async () => {
  const { spawnSync } = await import('node:child_process');
  const { existsSync, readdirSync } = await import('node:fs');
  const out = mkdtempSync(join(tmpdir(), 'pagefossil-cli-'));
  const r = spawnSync(process.execPath, [join(root, 'cli/pagefossil-cli.mjs'), DEMO, '--out', out, '--zip', '--click', '#notnow', '--wait', '300', '--no-menus'],
    { encoding: 'utf8', env: process.env, timeout: 170000 });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const dirs = readdirSync(out).filter(n => !n.endsWith('.zip'));
  assert.equal(dirs.length, 1);
  for (const f of ['page.html', 'form-fields.json', 'form-fields.csv', 'dropdowns.json']) assert.ok(existsSync(join(out, dirs[0], f)), f);
  assert.ok(readdirSync(out).some(n => n.endsWith('.zip')));
  const dd = JSON.parse(readFileSync(join(out, dirs[0], 'dropdowns.json'), 'utf8'));
  assert.equal(dd['Current city'].length, 45);
});

test('extension: one click injects the panel (loaded unpacked in Chromium)', { skip, timeout: 120000 }, async (t) => {
  const { createServer } = await import('node:http');
  const { cpSync, mkdtempSync: mk, readFileSync: rf, writeFileSync: wf } = await import('node:fs');
  // test copy of the extension that is allowed to run on localhost without a toolbar click
  const dir = mk(join(tmpdir(), 'pagefossil-ext-'));
  cpSync(join(root, 'extension'), dir, { recursive: true });
  const m = JSON.parse(rf(join(dir, 'manifest.json'), 'utf8')); m.host_permissions = ['http://localhost/*'];
  wf(join(dir, 'manifest.json'), JSON.stringify(m));
  const server = createServer((q, s) => { s.setHeader('content-type', 'text/html'); s.end(rf(join(root, 'docs/demo.html'))); });
  await new Promise(r => server.listen(0, r));
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'pagefossil-prof-')), {
      channel: 'chromium', headless: true, args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir] });
    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    const page = await ctx.newPage();
    await page.goto('http://localhost:' + server.address().port + '/');
    await sw.evaluate(async () => { const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); await fossilize(tab); });
    await page.waitForSelector('#go', { timeout: 10000 });
    assert.ok(await page.isVisible('#go'));
  } catch (e) {
    if (/serviceworker|Timeout|channel|Executable|launch/i.test(String(e && e.message)) && !ctx) { t.skip('Chromium could not load extensions here: ' + e.message.split('\n')[0]); return; }
    throw e;
  } finally { if (ctx) await ctx.close(); server.close(); }
});


/* ------------------------------------------------------------------ *
 * SAFETY: clicking must never quietly change data
 * ------------------------------------------------------------------ */
const RISKY = readFileSync(join(root, 'tests/fixtures/risky-dashboard.html'), 'utf8');

async function riskyRun(cfg, { accept = true } = {}) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const reached = [], dialogs = [];
  await page.route('http://app.test/api/**', async r => {
    const q = r.request(), u = new URL(q.url());
    reached.push(q.method() + ' ' + u.pathname + u.search);
    const body = /statuses/.test(u.pathname) ? ['Open', 'In progress', 'Resolved'] : /search/.test(u.pathname) ? ['Acme Corp', 'Berlin', 'Bonn'] : {};
    await r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route('http://app.test/', r => r.fulfill({ contentType: 'text/html', body: RISKY }));
  page.on('dialog', async d => { dialogs.push(d.message()); if (accept) await d.accept(); else await d.dismiss(); });
  await page.goto('http://app.test/');
  const res = await capture(page, cfg);
  const state = await page.evaluate(() => ({ closeClicked: window.__closeClicked, city: document.getElementById('lookup').value, acct: document.getElementById('acct').value }));
  await ctx.close();
  return { res, reached, dialogs, state };
}

test('safety: by default writes and dialogs are blocked and action-looking buttons are not clicked', { skip, timeout: 120000 }, async () => {
  const { res, reached, dialogs, state } = await riskyRun({});       // the "user" would click OK on every dialog
  assert.equal(state.closeClicked, false, '"Close case" must not be clicked');
  assert.equal(dialogs.length, 0, 'no dialog may reach the user');
  assert.ok(!reached.some(r => /close/.test(r)), 'POST /api/close never reaches the server');
  assert.ok(!reached.some(r => r.startsWith('PATCH')), 'blur-autosave PATCH never reaches the server');
  assert.ok(res.activity.blockedRequests.some(r => r.request.startsWith('PATCH')), 'the blocked PATCH is reported');
  assert.ok(reached.includes('GET /api/statuses'), 'reads still work, so lazy dropdowns still fill');
  assert.deepEqual(Object.values(res.dropdowns).find(o => o.includes('In progress')), ['Open', 'In progress', 'Resolved']);
  assert.deepEqual([state.acct, state.city], ['Acme Corp', 'Berlin'], 'field values untouched');
  assert.ok(res.activity.allowedWrites.some(r => /telemetry/.test(r.request)), 'a POST that was let through is shown, not hidden');
});

test('safety: strict mode blocks every non-GET request and lazy dropdowns still load', { skip, timeout: 120000 }, async () => {
  const { res, reached } = await riskyRun({ guardNetwork: 'strict' });
  assert.ok(!reached.some(r => !r.startsWith('GET')), 'only GET requests reach the server: ' + reached.join(', '));
  assert.ok(res.activity.blockedRequests.some(r => /telemetry/.test(r.request)));
  assert.ok(Object.values(res.dropdowns).some(o => o.includes('Resolved')));
});

test('safety: with the guards off it only logs (and says what the page did)', { skip, timeout: 120000 }, async () => {
  const { res, reached } = await riskyRun({ guardNetwork: 'off', blockDialogs: false });
  assert.ok(reached.some(r => r.startsWith('PATCH')), 'writes are allowed in "off" mode');
  assert.equal(res.activity.blocked, 0);
  assert.ok(res.activity.writesAllowed >= 1);
});

test('safety: excludeSelectors keeps a menu from being clicked at all', { skip, timeout: 120000 }, async () => {
  const { reached } = await riskyRun({ excludeSelectors: ['#actions'] });
  assert.ok(!reached.some(r => /telemetry/.test(r)), 'the excluded button was never clicked');
});

test('safety: type-ahead probing puts the original value back', { skip, timeout: 120000 }, async () => {
  const { res, state, reached } = await riskyRun({ typeaheadProbe: true, typeaheadLetters: 'be' });
  assert.equal(state.city, 'Berlin', 'the field is not left emptied or half-typed');
  assert.ok(reached.some(r => r.includes('search?q=b')), 'the probe really ran');
  assert.ok(res.dropdowns['lookup'] && res.dropdowns['lookup'].length > 0);
});

test('safety: a list the page leaves open is not credited to the next dropdown', { skip, timeout: 120000 }, async () => {
  const { res } = await riskyRun({});                                 // the fixture never closes the Account list
  assert.ok(!('lookup' in res.dropdowns), 'City must not inherit the Account options');
  assert.ok(res.warnings.some(w => /lookup/.test(w)), 'it is reported as empty instead');
});

test('panel: review step lists menus, flags actions, and the run respects your ticks', { skip, timeout: 180000 }, async () => {
  const page = await openDemo();
  await page.click('#notnow');
  await page.addScriptTag({ content: SCRIPT });
  await page.waitForSelector('#go');
  assert.ok(await page.isChecked('#o-review'), 'review is on by default in the panel');
  await page.click('#go');
  await page.waitForSelector('#view-review:visible', { timeout: 90000 });
  const rows = await page.locator('#review-list li').evaluateAll(li => li.map(l => ({ text: l.textContent, ticked: l.querySelector('input').checked })));
  const close = rows.find(r => /Close application/.test(r.text));
  assert.ok(close && !close.ticked && /looks like an action/.test(close.text), 'the action button is listed, unticked and labelled');
  assert.ok(rows.find(r => /Help/.test(r.text)).ticked);
  await page.click('#review-go');
  await page.waitForSelector('#dl:visible', { timeout: 120000 });
  assert.equal(await page.evaluate(() => window.__closed || false), false, 'the demo\'s "Close application" was never clicked');
  assert.match(await page.locator('#stats').innerText(), /4\s+menus recorded/);
  assert.ok(await page.isVisible('#activity'));
  assert.match(await page.locator('#activity').innerText(), /Activity while PageFossil clicked/);
  await page.close();
});

test('panel: "Skip menu recording" records no menus', { skip, timeout: 180000 }, async () => {
  const page = await openDemo();
  await page.click('#notnow');
  await page.addScriptTag({ content: SCRIPT });
  await page.waitForSelector('#go');
  await page.click('#go');
  await page.waitForSelector('#view-review:visible', { timeout: 90000 });
  await page.click('#review-skip');
  await page.waitForSelector('#dl:visible', { timeout: 120000 });
  assert.match(await page.locator('#stats').innerText(), /0\s+menus recorded/);
  await page.close();
});

test('CLI: --read-only means only GET requests reach the server, and the run says what was blocked', { skip, timeout: 180000 }, async () => {
  const { createServer } = await import('node:http');
  const { spawn } = await import('node:child_process');
  const seen = [];
  const server = createServer((q, s) => {
    if (q.url.startsWith('/api/')) {
      seen.push(q.method + ' ' + q.url.split('?')[0]);
      s.setHeader('content-type', 'application/json');
      s.end(/statuses/.test(q.url) ? '["Open","In progress","Resolved"]' : /search/.test(q.url) ? '["Acme Corp","Berlin"]' : '{}');
      return;
    }
    s.setHeader('content-type', 'text/html'); s.end(RISKY);
  });
  await new Promise(r => server.listen(0, r));
  const out = mkdtempSync(join(tmpdir(), 'pagefossil-cli-ro-'));
  // async spawn: the server above lives in THIS process, so it must keep answering while the CLI runs
  const run = await new Promise(resolve => {
    const child = spawn(process.execPath, [join(root, 'cli/pagefossil-cli.mjs'), 'http://localhost:' + server.address().port + '/', '--out', out, '--read-only', '--wait', '300'], { env: process.env });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; }); child.stderr.on('data', d => { stderr += d; });
    child.on('close', status => resolve({ status, stdout, stderr }));
  });
  server.close();
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.ok(seen.length > 0, 'the page did load its lists');
  assert.ok(!seen.some(s => !s.startsWith('GET')), 'only GET reached the server: ' + seen.join(', '));
  assert.match(run.stdout, /blocked/);
  assert.match(run.stdout, /\[network: strict\]/);
});

// Regression: delayed wheel-only pagination, initial loading, and >60 virtual scroll steps.
const INFINITE = readFileSync(join(root, 'tests/fixtures/infinite-dropdown.html'), 'utf8');
test('deep dropdown traversal captures delayed batches and every recycled row', { skip, timeout: 120000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(INFINITE);
    const r = await capture(page, { preScroll: false, recordToggles: false, inlineImages: false, inlineFonts: false,
      scrollSettleMs: 70, scrollIdleMs: 1800, scrollProbeMs: 400, scrollLoadingMs: 7000, openWaitMs: 500 });
    assert.deepEqual(r.dropdowns.School, Array.from({ length: 124 }, (_, i) => 'School ' + String(i + 1).padStart(3, '0')));
    assert.deepEqual(r.dropdowns.Discipline, Array.from({ length: 420 }, (_, i) => 'Discipline ' + String(i + 1).padStart(3, '0')));
    assert.deepEqual(r.dropdowns.Degree, ['Bachelor', 'Master', 'Doctorate']);
    const discipline = r.schema.fields.find(f => f.label === 'Discipline');
    assert.equal(discipline.optionCapture.status, 'observed-end');
    assert.ok(discipline.optionCapture.scrollSteps > 60);
    assert.ok(r.csv.includes('School 124'));
    assert.deepEqual(r.warnings, []);
    await page.setContent(r.html);
    await page.click('#schools');
    assert.equal(await page.locator('.dd-popup [data-dd-opt]').count(), 124);
    await page.keyboard.press('Escape');
    await page.click('#virtual');
    assert.equal(await page.locator('.dd-popup [data-dd-opt]').count(), 420);
  } finally { await page.close(); }
});

test('deep dropdown traversal preserves partial options and warns at safety limit', { skip, timeout: 30000 }, async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(INFINITE);
    const r = await capture(page, { preScroll: false, recordToggles: false, scrollSteps: 2, scrollSettleMs: 70,
      scrollIdleMs: 700, scrollProbeMs: 200, scrollLoadingMs: 5000, openWaitMs: 500 });
    const d = r.schema.fields.find(f => f.label === 'Discipline');
    assert.ok(d.options.length > 0 && d.options.length < 420);
    assert.equal(d.optionCapture.status, 'partial');
    assert.equal(d.optionCapture.reason, 'safety-limit');
    assert.ok(r.warnings.some(w => w.includes('Partial dropdown "Discipline"')));
  } finally { await page.close(); }
});
