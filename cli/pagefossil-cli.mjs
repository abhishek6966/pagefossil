#!/usr/bin/env node
// PageFossil CLI: capture one or many pages headlessly (needs Playwright).
//
//   npx pagefossil https://example.com/apply --out ./saved
//   npx pagefossil --urls urls.txt --zip
//
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const HELP = `
PageFossil CLI - save pages as one offline HTML file, every dropdown included.

Usage
  pagefossil <url> [<url> ...] [options]
  pagefossil --urls urls.txt [options]

Options
  --out <dir>          Where to write results (default: ./pagefossil-out)
  --urls <file>        Text file with one URL per line (lines starting with # are ignored)
  --zip                Also write a .zip bundle next to each folder
  --click <selector>   Click this CSS selector before capturing (repeatable): cookie banners, "Apply" buttons...
  --wait <ms>          Extra wait after the page loads (default: 2500)
  --auth <file>        Playwright storage-state JSON (a logged-in session)
  --viewport <WxH>     Browser size (default: 1366x900)
  --headed             Show the browser window
  --network <mode>     While clicking: writes (default: blocks PUT/PATCH/DELETE + beacons), strict (allow only GET), off (log only)
  --read-only          Same as --network strict
  --allow-dialogs      Let the page's confirm/alert/prompt/window.open through (default: blocked)
  --exclude <selector> Never click this element or anything inside it (repeatable)
  --no-menus           Do not record click/hover menus
  --no-images          Do not embed images
  --no-fonts           Do not embed fonts
  --no-iframes         Do not capture iframes
  --recursive          Explore conditional and nested form options (read-only selection guard)
  --combinations       Also explore independent choice combinations (bounded, slow)
  --verify-all         Re-scan unchanged custom lists (slower)
  --extended           Extended interactive budget (10 min; recursive 6 min)
  --recursive-post     Allow POST during recursive selection (trusted forms only)
  --typeahead          Probe type-ahead dropdowns by typing a-z (slow)
  --redact             Do not copy anything typed into the form
  --version            Print version
  -h, --help           This help

Needs Playwright:  npm i -D playwright && npx playwright install chromium
`;

function parse(argv) {
  const o = { urls: [], out: 'pagefossil-out', click: [], wait: 2500, viewport: '1366x900', cfg: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === '-h' || a === '--help') o.help = true;
    else if (a === '--version') o.version = true;
    else if (a === '--out') o.out = next();
    else if (a === '--urls') o.urlsFile = next();
    else if (a === '--zip') o.zip = true;
    else if (a === '--click') o.click.push(next());
    else if (a === '--wait') o.wait = +next();
    else if (a === '--auth') o.auth = next();
    else if (a === '--viewport') o.viewport = next();
    else if (a === '--headed') o.headed = true;
    else if (a === '--network') o.cfg.guardNetwork = next();
    else if (a === '--read-only') o.cfg.guardNetwork = 'strict';
    else if (a === '--allow-dialogs') o.cfg.blockDialogs = false;
    else if (a === '--exclude') (o.cfg.excludeSelectors = o.cfg.excludeSelectors || []).push(next());
    else if (a === '--no-menus') o.cfg.recordToggles = false;
    else if (a === '--no-images') o.cfg.inlineImages = false;
    else if (a === '--no-fonts') o.cfg.inlineFonts = false;
    else if (a === '--no-iframes') o.cfg.includeIframes = false;
    else if (a === '--recursive') o.cfg.recursiveForms = true;
    else if (a === '--combinations') { o.cfg.recursiveForms = true; o.cfg.recursiveCombinations = true; }
    else if (a === '--verify-all') { o.cfg.recursiveForms = true; o.cfg.recursiveVerifyAll = true; }
    else if (a === '--extended') Object.assign(o.cfg,{captureMaxMs:600000,recursiveMaxMs:360000,recursiveContextMaxMs:90000,scrollMaxMs:180000});
    else if (a === '--recursive-post') o.cfg.recursiveAllowPost = true;
    else if (a === '--typeahead') o.cfg.typeaheadProbe = true;
    else if (a === '--redact') o.cfg.redactValues = true;
    else if (a.startsWith('-')) { console.error('Unknown option: ' + a); process.exit(2); }
    else o.urls.push(a);
  }
  return o;
}

function loadPlaywright() {
  for (const name of ['playwright', 'playwright-core']) {
    try { return require(name); } catch (e) { /* try next */ }
  }
  console.error('Playwright is not installed.\n  npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const slug = s => s.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'page';

async function main() {
  const o = parse(process.argv.slice(2));
  const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'));
  if (o.version) { console.log(pkg.version); return; }
  if (o.urlsFile) {
    o.urls.push(...readFileSync(o.urlsFile, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')));
  }
  if (o.help || !o.urls.length) { console.log(HELP); process.exit(o.help ? 0 : 2); }

  const script = readFileSync(join(here, '..', 'dist', 'pagefossil.js'), 'utf8');
  const { chromium } = loadPlaywright();
  const [vw, vh] = o.viewport.split('x').map(Number);
  const browser = await chromium.launch({ headless: !o.headed });
  const context = await browser.newContext({
    viewport: { width: vw || 1366, height: vh || 900 },
    ...(o.auth ? { storageState: resolve(o.auth) } : {}),
  });
  mkdirSync(o.out, { recursive: true });

  let failures = 0;
  for (const [n, url] of o.urls.entries()) {
    const label = `[${n + 1}/${o.urls.length}] ${url}`;
    const page = await context.newPage();
    try {
      console.log(label);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(o.wait);
      for (const sel of o.click) {
        try { await page.click(sel, { timeout: 5000 }); await page.waitForTimeout(600); }
        catch (e) { console.warn(`  could not click "${sel}" (skipped)`); }
      }
      await page.evaluate(() => { window.__PAGEFOSSIL_NO_UI = true; });
      await page.addScriptTag({ content: script });
      // Capture once, keep the full result inside the page, and bring back only plain data.
      const result = await page.evaluate(async cfg => {
        const r = await window.PageFossil.run(Object.assign({ consoleLog: false }, cfg));
        window.__pfLast = r;
        return { html: r.html, schema: r.schema, csv: r.csv, dropdowns: r.dropdowns, baseName: r.baseName, stats: r.stats, warnings: r.warnings, activity: r.activity };
      }, o.cfg);
      const zipB64 = o.zip ? await page.evaluate(() => window.PageFossil.zipBase64(window.__pfLast)) : null;

      const dir = join(o.out, `${String(n + 1).padStart(2, '0')}-${slug(url)}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'page.html'), result.html);
      writeFileSync(join(dir, 'form-fields.json'), JSON.stringify(result.schema, null, 2));
      writeFileSync(join(dir, 'form-fields.csv'), result.csv);
      writeFileSync(join(dir, 'dropdowns.json'), JSON.stringify(result.dropdowns, null, 2));
      if(result.schema.recursive?.length) writeFileSync(join(dir,'form-dependencies.json'),JSON.stringify(result.schema.recursive,null,2));
      if (zipB64) writeFileSync(dir + '.zip', Buffer.from(zipB64, 'base64'));
      const s = result.stats;
      console.log(`  saved ${dir}  (${s.dropdowns - s.dropdownsEmpty}/${s.dropdowns} dropdowns, ${s.options} options, ${s.fields} fields, ${s.toggles} menus, ${Math.round(result.html.length / 1024)} KB)`);
      const a = result.activity;
      console.log(`  page activity while clicking: ${a.reads} read(s), ${a.writesAllowed} write(s) let through, ${a.blocked} blocked, ${a.dialogs.length} dialog(s) stopped  [network: ${a.network}]`);
      a.blockedRequests.slice(0, 5).forEach(r => console.log('    blocked ' + r.request));
      a.allowedWrites.slice(0, 5).forEach(r => console.log('    let through ' + r.request));
      result.warnings.slice(0, 5).forEach(w => console.log('  ! ' + w));
    } catch (e) {
      failures++;
      console.error('  failed: ' + (e && e.message ? e.message.split('\n')[0] : e));
    } finally {
      await page.close();
    }
  }
  await browser.close();
  if (failures) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
