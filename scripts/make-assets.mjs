// Regenerates every image used in the README and the website, from the real tool.
//   node scripts/make-assets.mjs        (needs Playwright + Chromium)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO = pathToFileURL(join(root, 'docs/demo.html')).href;
const SCRIPT = readFileSync(join(root, 'dist/pagefossil.js'), 'utf8');
const out = n => join(root, 'assets', n);
mkdirSync(join(root, 'assets'), { recursive: true });

const browser = await chromium.launch();

/* ---------------------------------------------------------------- real screenshots */
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(DEMO);
  await page.click('#notnow');
  await page.addScriptTag({ content: SCRIPT });
  await page.waitForSelector('#go');
  const clip = { x: 500, y: 150, width: 780, height: 650 };
  await page.screenshot({ path: out('shot-panel.png'), clip });

  await page.check('#o-typeahead');
  await page.click('#go');
  await page.waitForTimeout(9000);
  await page.screenshot({ path: out('shot-running.png'), clip });

  // the review step: you tick which menus may be clicked
  await page.waitForSelector('#view-review:visible', { timeout: 120000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: out('shot-review.png'), clip });
  await page.click('#review-go');

  await page.waitForSelector('#dl:visible', { timeout: 120000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: out('shot-done.png'), clip });

  // keep the captured HTML for the saved-page screenshots
  await page.evaluate(() => { window.__keep = true; });
  await ctx.close();
}

// capture again (API only) so we can open the result offline
let saved;
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(DEMO);
  await page.evaluate(() => { window.__PAGEFOSSIL_NO_UI = true; });
  await page.addScriptTag({ content: SCRIPT });
  saved = await page.evaluate(async () => (await window.PageFossil.run({ consoleLog: false, typeaheadProbe: true, typeaheadLetters: 'aeiou' })).html);
  // a plain static snapshot for the before/after picture: what you get from the DOM alone
  var plain = await page.evaluate(() => {
    const c = document.documentElement.cloneNode(true);
    c.querySelectorAll('script').forEach(s => s.remove());
    return '<!DOCTYPE html>' + c.outerHTML;
  });
  await page.close();
}
const tmp = join(root, 'assets', '.tmp');
mkdirSync(tmp, { recursive: true });
writeFileSync(join(tmp, 'saved.html'), saved);
writeFileSync(join(tmp, 'plain.html'), plain.replace('<base', '<base data-x'));

const offline = await browser.newContext({ viewport: { width: 1100, height: 720 }, deviceScaleFactor: 2, offline: true });
async function dropdownShot(file, name, openId) {
  const p = await offline.newPage();
  await p.goto(pathToFileURL(join(tmp, file)).href);
  await p.click('#notnow');
  await p.evaluate(() => { document.getElementById('newsletter').hidden = true; });   // same view in both shots
  await p.locator('#' + openId).scrollIntoViewIfNeeded();
  await p.evaluate(id => { const e = document.getElementById(id); window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 220); }, openId);
  await p.click('#' + openId, { force: true });
  await p.waitForTimeout(400);
  await p.screenshot({ path: out(name), clip: { x: 120, y: 60, width: 860, height: 600 } });
  await p.close();
}
await dropdownShot('saved.html', 'shot-saved-dropdown.png', 'uni');
await dropdownShot('plain.html', 'shot-plain-dropdown.png', 'uni');

/* ---------------------------------------------------------------- designed images (HTML -> PNG) */
const FONT = `font-family: Georgia, 'Iowan Old Style', 'Palatino Linotype', Palatino, 'DejaVu Serif', serif;`;
const SANS = `font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;`;
const LOGO = `<svg viewBox="0 0 32 32" width="SIZE" height="SIZE"><rect width="32" height="32" rx="8" fill="#2a55f5"/><path d="M16 16a1.5 1.5 0 0 1 3 0a3.5 3.5 0 0 1-7 0a5.5 5.5 0 0 1 11 0a7.5 7.5 0 0 1-15 0" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/><circle cx="23.2" cy="9.2" r="1.7" fill="#f5b93a"/></svg>`;
const spiralBg = `<svg viewBox="0 0 32 32" style="position:absolute;right:-120px;top:-110px;width:760px;height:760px;opacity:.07"><path d="M16 16a1.5 1.5 0 0 1 3 0a3.5 3.5 0 0 1-7 0a5.5 5.5 0 0 1 11 0a7.5 7.5 0 0 1-15 0" fill="none" stroke="#fff" stroke-width=".5" stroke-linecap="round"/></svg>`;

async function render(name, w, h, html) {
  const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await p.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0">${html}</body>`);
  await p.waitForTimeout(150);
  await p.screenshot({ path: out(name) });
  await p.close();
}

const optionRows = ['Amsterdam', 'Athens', 'Barcelona', 'Berlin', 'Bratislava'].map((t, i) =>
  `<div style="padding:9px 14px;${i === 3 ? 'background:#e8f0fe;' : ''}">${t}</div>`).join('');

await render('banner.png', 1600, 560, `
<div style="position:relative;width:1600px;height:560px;overflow:hidden;background:linear-gradient(135deg,#0b1626 0%,#10243d 60%,#14305a 100%);color:#eef2f5;${SANS}">
  ${spiralBg}
  <div style="position:absolute;left:96px;top:92px;width:760px">
    <div style="display:flex;align-items:center;gap:22px">${LOGO.replaceAll('SIZE', '92')}
      <div style="${FONT}font-weight:700;font-size:104px;letter-spacing:-1px;line-height:1">PageFossil</div></div>
    <div style="${FONT}font-size:40px;line-height:1.25;margin-top:34px;color:#dbe4ee">Fossilize any web page.<br><span style="color:#f5b93a">Every dropdown included.</span></div>
    <div style="display:flex;gap:12px;margin-top:38px;font-size:20px;font-weight:600">
      ${['Bookmarklet', 'Chrome extension', 'Command line'].map(t => `<span style="padding:9px 18px;border:1.5px solid rgba(238,242,245,.35);border-radius:99px">${t}</span>`).join('')}
    </div>
  </div>
  <!-- floating browser card -->
  <div style="position:absolute;right:96px;top:70px;width:560px;height:420px;background:#fff;border-radius:18px;box-shadow:0 40px 90px rgba(0,0,0,.5);overflow:hidden;color:#0e1b2c">
    <div style="height:44px;background:#e9eef3;display:flex;align-items:center;gap:8px;padding:0 16px"><i style="width:12px;height:12px;border-radius:9px;background:#ff6b5f"></i><i style="width:12px;height:12px;border-radius:9px;background:#f5c14b"></i><i style="width:12px;height:12px;border-radius:9px;background:#5ac05a"></i>
      <span style="margin-left:14px;flex:1;background:#fff;border-radius:7px;padding:5px 12px;font-size:14px;color:#5a6b80">careers.acme.com/apply</span></div>
    <div style="padding:22px 26px">
      <div style="${FONT}font-weight:700;font-size:24px">Product Designer</div>
      <div style="font-size:13px;font-weight:600;margin:16px 0 6px">Current city <span style="color:#c0392b">*</span></div>
      <div style="border:1.5px solid #2a55f5;border-radius:9px;padding:10px 14px;font-size:15px;display:flex;justify-content:space-between;color:#5a6b80"><span>Select city</span><span>&#9662;</span></div>
      <div style="margin-top:6px;border:1px solid #b8c4d0;border-radius:9px;box-shadow:0 14px 30px rgba(14,27,44,.18);font-size:15px;overflow:hidden">${optionRows}
        <div style="padding:9px 14px;color:#5a6b80;font-size:13px;background:#f6f8fa">+ 40 more options, all saved</div></div>
    </div>
  </div>
  <div style="position:absolute;right:60px;bottom:38px;display:flex;gap:10px;font:600 17px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">
    ${['page.html', 'form-fields.csv', 'dropdowns.json'].map(t => `<span style="background:#f5b93a;color:#0e1b2c;padding:8px 14px;border-radius:9px">${t}</span>`).join('')}</div>
</div>`);

const shot = f => 'data:image/png;base64,' + readFileSync(out(f)).toString('base64');
await render('how-it-works.png', 1600, 620, `
<div style="width:1600px;height:620px;background:#eef2f5;color:#0e1b2c;${SANS};position:relative">
  ${[
    ['1', 'Open the page', 'Go to the application or form you want to keep. Expand anything that is collapsed.', 'shot-panel.png'],
    ['2', 'Click PageFossil', 'Bookmarklet, extension or console. It opens each dropdown, one at a time, and reads every option.', 'shot-running.png'],
    ['3', 'Keep one file', 'Download a ZIP: the page as one offline HTML file, plus every field and option as JSON and CSV.', 'shot-done.png'],
  ].map((s, i) => `
    <div style="position:absolute;left:${48 + i * 520}px;top:40px;width:490px">
      <div style="display:flex;align-items:center;gap:14px"><span style="${FONT}font-size:44px;font-weight:700;color:#2a55f5">${s[0]}</span><span style="${FONT}font-size:30px;font-weight:700">${s[1]}</span></div>
      <p style="margin:8px 0 16px;font-size:17px;line-height:1.45;color:#33445a;height:74px">${s[2]}</p>
      <div style="height:400px;border-radius:14px;border:1px solid #c9d3dd;background:#fff;overflow:hidden;box-shadow:0 14px 40px rgba(14,27,44,.12)">
        <img src="${shot(s[3])}" style="width:490px;height:400px;object-fit:cover;object-position:${i === 0 ? '100% 100%' : '100% 100%'}"></div>
    </div>`).join('')}
  <div style="position:absolute;left:537px;top:268px;font-size:34px;line-height:1;color:#2a55f5;background:#eef2f5;padding:4px 0">&rarr;</div>
  <div style="position:absolute;left:1057px;top:268px;font-size:34px;line-height:1;color:#2a55f5;background:#eef2f5;padding:4px 0">&rarr;</div>
</div>`);

await render('before-after.png', 1600, 700, `
<div style="width:1600px;height:700px;background:#0e1b2c;color:#eef2f5;${SANS};position:relative">
  ${[['A typical static snapshot', 'The dropdown opens to nothing: its list was never in the file.', 'shot-plain-dropdown.png', '#c0392b'],
     ['Saved with PageFossil', 'Every option is in the file and works offline.', 'shot-saved-dropdown.png', '#f5b93a']].map((s, i) => `
    <div style="position:absolute;left:${48 + i * 780}px;top:34px;width:724px">
      <div style="display:flex;align-items:center;gap:12px"><i style="width:14px;height:14px;border-radius:9px;background:${s[3]}"></i><span style="${FONT}font-size:30px;font-weight:700">${s[0]}</span></div>
      <p style="margin:6px 0 16px;font-size:17px;color:#b9c6d4">${s[1]}</p>
      <div style="height:520px;border-radius:14px;overflow:hidden;border:2px solid ${s[3]};background:#fff"><img src="${shot(s[2])}" style="width:724px;height:520px;object-fit:cover;object-position:0 0"></div>
    </div>`).join('')}
</div>`);

await render('social-preview.png', 1280, 640, `
<div style="position:relative;width:1280px;height:640px;overflow:hidden;background:linear-gradient(135deg,#0b1626 0%,#10243d 60%,#14305a 100%);color:#eef2f5;${SANS}">
  ${spiralBg}
  <div style="position:absolute;left:80px;top:150px">
    <div style="display:flex;align-items:center;gap:22px">${LOGO.replaceAll('SIZE', '96')}<div style="${FONT}font-weight:700;font-size:112px;letter-spacing:-1px;line-height:1">PageFossil</div></div>
    <div style="${FONT}font-size:44px;line-height:1.25;margin-top:34px;color:#dbe4ee">Fossilize any web page.<br><span style="color:#f5b93a">Every dropdown included.</span></div>
    <div style="margin-top:34px;font-size:22px;color:#9fb1c6">Open source &middot; bookmarklet &middot; Chrome extension &middot; CLI</div>
  </div>
</div>`);

copyFileSync(out('banner.png'), join(root, 'docs/assets/banner.png'));
for (const f of ['shot-panel.png', 'shot-running.png', 'shot-review.png', 'shot-done.png', 'shot-saved-dropdown.png', 'shot-plain-dropdown.png', 'how-it-works.png', 'before-after.png', 'social-preview.png']) {
  copyFileSync(out(f), join(root, 'docs/assets', f));
}
await browser.close();
console.log('assets written to assets/ and docs/assets/');
