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
    quickCapture: false,      // panel defaults to Quick; API retains exhaustive defaults
    quickBranchSamples: 3,    // no-dependency samples before deferring large flat catalogs
    suspiciousListCount: 500, // probe an exact configured cap when no explicit total confirms it
    cappedSearchMaxMs: 60000, // per-catalog search recovery budget
    inlineImages: true,       // embed <img> files as data URIs
    inlineFonts: true,        // embed web fonts so the page looks right offline
    inlineCssImages: false,   // also embed CSS background images (bigger files)
    maxAssetBytes: 3e6,       // skip single assets larger than this
    openWaitMs: 1200,         // how long to wait for a dropdown list to appear
    scrollSteps: 10000,       // safety ceiling, not a normal stopping condition
    scrollSettleMs: 300,      // let virtualized rows render after each overlapping scroll
    scrollIdleMs: 4000,       // quiet time at the bottom before declaring an observed end
    scrollProbeMs: 1000,      // re-trigger bottom loading while waiting
    scrollLoadingMs: 45000,   // maximum wait without progress while a loading indicator is active
    scrollMaxMs: 90000,       // per-list safety ceiling (90 seconds)
    captureMaxMs: 240000,     // shared interactive exploration budget (4 minutes)
    restoreMaxMs: 12000,      // separate rollback allowance per active branch
    assetTimeoutMs: 10000,    // per asset, including response body
    assetMaxMs: 30000,        // shared asset embedding budget
    preScroll: true,          // scroll the page once so lazy content loads
    recordToggles: true,      // record click / hover menus that are not ARIA dropdowns
    maxToggles: 60,           // how many such candidates to test
    extraTriggers: [],        // extra CSS selectors for menus the script misses
    excludeSelectors: [],     // never click these (or anything inside them)
    guardNetwork: 'writes',   // while clicking: 'writes' blocks PUT/PATCH/DELETE + beacons, 'strict' blocks every non-GET, 'off' only logs
    blockDialogs: true,       // answer confirm()/alert()/prompt() with "no" and stop window.open() while clicking
    reviewCandidates: false,  // the panel asks you to tick the menus to click (always on in the panel unless configured)
    recursiveForms: false,    // enabled by default in the extension panel; opt in via API/CLI
    recursiveCombinations: false, // exhaustive cross-product is expensive; default explores dependency paths
    recursiveSearch: true,    // probe empty type-ahead menus in each dependency context
    recursiveAllowPost: false, // branch exploration blocks non-read requests unless explicitly enabled
    recursiveMaxBranches: 2000,
    recursiveMaxMenuBranches: 1000,
    recursiveMaxDepth: 16,
    recursiveMaxMs: 120000,    // shared recursive stage budget (2 minutes)
    recursiveSearchWaitMs: 1800, // exact type-ahead result polling
    recursiveContextMaxMs: 35000, // one contextual option scan
    recursiveVerifyAll: false, // opt in to re-scan unchanged custom controls
    recursiveMaxBytes: 40000000, // graph storage budget
    recursiveSettleMs: 1800,
    recursiveLoadingMs: 45000,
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

  // Buttons whose label sounds like they DO something (save, delete, close, run...) are never clicked to "see what opens".
  const ACTION_RE = /\b(delet|remov|clos|cancel|submit|sav|send|confirm|approv|reject|archiv|merg|resolv|apply|pay|purchas|buy|order|checkout|sign ?out|log ?out|unsubscrib|publish|post|reset|clear|discard|revok|deactivat|disabl|terminat|transfer|accept|declin|escalat|invit|upload|restart|deploy|execut|run|sync|refresh|retry|stop|start)/i;
  function candidateLabel(el) {
    if (!el || !el.getAttribute) return '';
    return String(el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  function looksLikeAction(el) {
    if (!el || !el.getAttribute) return false;
    const type = String(el.getAttribute('type') || '').toLowerCase();
    if (type === 'submit' || type === 'reset') return true;
    return ACTION_RE.test(candidateLabel(el));
  }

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
      cfg, hooks, cancelled: false, finishRequested: false, scanDeadline: Date.now() + Math.max(1, cfg.captureMaxMs), stageDeadline: Infinity, restoreDeadline: 0, assetDeadline: 0, disposers: [], cache: new Map(),
      stats: { dropdowns: 0, dropdownsEmpty: 0, options: 0, toggles: 0, fields: 0, images: 0, imagesInlined: 0,
               fonts: 0, iframes: 0, iframesSkipped: 0, shadowRoots: 0, canvases: 0 },
      warnings: [], fields: [], recursive: [], pageUrl: '',
      activity: { requests: [], dialogs: [] },          // what the PAGE did while we were clicking
      nativeFetch: (root.fetch || (() => Promise.reject(new Error('no fetch')))).bind(root),   // kept before any guard is installed
    };
    ctx.log = m => {
      try { hooks.log && hooks.log(m); } catch (e) {}
      if (cfg.consoleLog && typeof console !== 'undefined') console.log('%c[PageFossil]%c ' + m, 'color:#2a55f5;font-weight:bold', '');
    };
    ctx.warn = m => { ctx.warnings.push(m); ctx.log('Warning: ' + m); };
    ctx.progress = (f, label) => { try { hooks.progress && hooks.progress(Math.max(0, Math.min(1, f)), label || ''); } catch (e) {} };
    ctx.check = () => { if (ctx.cancelled) throw new Error('cancelled'); };
    ctx.scanExpired = () => { ctx.check(); return ctx.restoreDeadline ? Date.now() >= ctx.restoreDeadline : ctx.finishRequested || Date.now() >= Math.min(ctx.scanDeadline, ctx.stageDeadline); };
    ctx.fetchAsset = async (url, read) => {
      ctx.check();
      if (!ctx.assetDeadline) ctx.assetDeadline = Date.now() + cfg.assetMaxMs;
      const time = Math.min(cfg.assetTimeoutMs, ctx.assetDeadline - Date.now());
      if (time <= 0) throw new Error('asset-budget');
      const controller = new AbortController();
      let timer;
      try { return await Promise.race([
        (async () => { const r = await ctx.nativeFetch(url, {signal: controller.signal}); if (!r.ok) throw new Error('asset-response'); return await read(r); })(),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('asset-timeout')); }, time); })
      ]); } finally { clearTimeout(timer); }
    };
    ctx.sleep = async ms => { ctx.check(); await sleepRaw(ms); ctx.check(); };
    ctx.dispose = () => { ctx.disposers.splice(0).forEach(fn => { try { fn(); } catch (e) {} }); };
    ctx.fetchData = url => {
      if (ctx.cache.has(url)) return ctx.cache.get(url);
      const p = (async () => {
        try {
          const b = await ctx.fetchAsset(url, r => r.blob());
          if (b.size > cfg.maxAssetBytes) return null;
          return await new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(b); });
        } catch (e) { return null; }
      })();
      ctx.cache.set(url, p);
      return p;
    };
    return ctx;
  }
