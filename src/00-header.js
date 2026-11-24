/*!
 * PageFossil v__VERSION__
 * Save any web page, including every dropdown's full option list, as one offline HTML file.
 * MIT License. https://github.com/abhishek6966/pagefossil
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : globalThis;

  // Running the script twice just re-opens the panel.
  if (root.PageFossil && root.PageFossil.version) {
    if (!root.__PAGEFOSSIL_NO_UI && typeof root.PageFossil.open === 'function') root.PageFossil.open();
    return;
  }

  const VERSION = '__VERSION__';

  /* ------------------------------------------------------------------ *
   * Defaults. Every option can be overridden from the panel, from
   * window.PAGEFOSSIL_CONFIG (set before loading) or PageFossil.run({...}).
   * ------------------------------------------------------------------ */
  const DEFAULTS = {
    inlineImages: true,       // embed <img> files as data URIs
    inlineFonts: true,        // embed web fonts so the page looks right offline
    inlineCssImages: false,   // also embed CSS background images (bigger files)
    maxAssetBytes: 3e6,       // skip single assets larger than this
    openWaitMs: 1200,         // how long to wait for a dropdown list to appear
    scrollSteps: 60,          // max scroll passes through a long list
    preScroll: true,          // scroll the page once so lazy content loads
    recordToggles: true,      // record click / hover menus that are not ARIA dropdowns
    maxToggles: 60,           // how many such candidates to test
    extraTriggers: [],        // extra CSS selectors for menus the script misses
    typeaheadProbe: false,    // type a..z into empty type-ahead dropdowns (slow)
    typeaheadLetters: 'abcdefghijklmnopqrstuvwxyz',
    includeIframes: true,     // snapshot same-origin iframes too
    shadowDom: true,          // keep open shadow roots
    redactValues: false,      // do not copy anything you typed into the form
    output: 'zip',            // 'zip' (page + JSON + CSV) or 'html'
    autoDownload: true,       // try to download automatically when finished
    consoleLog: true,         // mirror progress to the browser console
  };

  // Small per-site hints. Heavy single-page apps just need more patience.
  const PROFILES = [
    { name: 'Workday',            match: /myworkdayjobs\.com|\.workday\.com/i, config: { openWaitMs: 1800 } },
    { name: 'Oracle Cloud HCM',   match: /oraclecloud\.com/i,                  config: { openWaitMs: 1800 } },
    { name: 'SAP SuccessFactors', match: /successfactors\.(com|eu)/i,          config: { openWaitMs: 1800 } },
  ];

  /* ------------------------------------------------------------------ *
   * Tiny helpers
   * ------------------------------------------------------------------ */
  const sleepRaw = ms => new Promise(r => setTimeout(r, ms));
  const abs = (u, base) => { try { return new URL(u, base).href; } catch (e) { return u; } };
  const txt = el => ((el && (el.innerText || el.textContent)) || '').trim();
  const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || (el.getClientRects && el.getClientRects().length)));
  const fixUrls = (css, base) => css.replace(/url\((['"]?)(?!data:|https?:|#|blob:)([^'")]+)\1\)/g, (m, q, u) => 'url("' + abs(u, base) + '")');

  function profileConfig() {
    try { for (const p of PROFILES) if (p.match.test(root.location.hostname)) return p.config; } catch (e) {}
    return {};
  }

  // Run fn over items, n at a time.
  async function pool(items, n, fn) {
    let i = 0;
    const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) { const k = i++; await fn(items[k], k); }
    });
    await Promise.all(workers);
  }

  // One "context" per capture run: config, progress, cancel, asset cache.
  function makeCtx(cfg, hooks) {
    hooks = hooks || {};
    const ctx = {
      cfg, hooks, cancelled: false, disposers: [], cache: new Map(),
      stats: { dropdowns: 0, dropdownsEmpty: 0, options: 0, toggles: 0, fields: 0, images: 0, imagesInlined: 0,
               fonts: 0, iframes: 0, iframesSkipped: 0, shadowRoots: 0, canvases: 0 },
      warnings: [], fields: [], pageUrl: '',
    };
    ctx.log = m => {
      try { hooks.log && hooks.log(m); } catch (e) {}
      if (cfg.consoleLog && typeof console !== 'undefined') console.log('%c[PageFossil]%c ' + m, 'color:#2a55f5;font-weight:bold', '');
    };
    ctx.warn = m => { ctx.warnings.push(m); ctx.log('Warning: ' + m); };
    ctx.progress = (f, label) => { try { hooks.progress && hooks.progress(Math.max(0, Math.min(1, f)), label || ''); } catch (e) {} };
    ctx.check = () => { if (ctx.cancelled) throw new Error('cancelled'); };
    ctx.sleep = async ms => { ctx.check(); await sleepRaw(ms); ctx.check(); };
    ctx.dispose = () => { ctx.disposers.splice(0).forEach(fn => { try { fn(); } catch (e) {} }); };
    ctx.fetchData = url => {
      if (ctx.cache.has(url)) return ctx.cache.get(url);
      const p = (async () => {
        try {
          const r = await fetch(url);
          if (!r.ok) return null;
          const b = await r.blob();
          if (b.size > cfg.maxAssetBytes) return null;
          return await new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(b); });
        } catch (e) { return null; }
      })();
      ctx.cache.set(url, p);
      return p;
    };
    return ctx;
  }
