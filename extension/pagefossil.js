/*!
 * PageFossil v1.3.4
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

  const VERSION = '1.3.4';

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


  /* ------------------------------------------------------------------ *
   * Minimal ZIP writer ("store" method, no compression, UTF-8 names).
   * ------------------------------------------------------------------ */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  // files: [{ name: 'a/b.txt', data: string | Uint8Array }]  ->  Uint8Array
  function makeZip(files) {
    const enc = new TextEncoder();
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const chunks = [], central = [];
    let offset = 0;

    for (const f of files) {
      const name = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(data);

      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      chunks.push(new Uint8Array(lh.buffer), name, data);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true);
      ch.setUint16(34, 0, true); ch.setUint16(36, 0, true); ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);

      offset += 30 + name.length + data.length;
    }

    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(4, 0, true); end.setUint16(6, 0, true);
    end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true); end.setUint16(20, 0, true);

    const all = [...chunks, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
    let p = 0;
    for (const c of all) { out.set(c, p); p += c.length; }
    return out;
  }

  // rows: array of objects, cols: ['a','b']  ->  CSV text (Excel friendly, quoted)
  function toCsv(rows, cols) {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    return '\ufeff' + [cols.map(q).join(',')].concat(rows.map(r => cols.map(c => q(r[c])).join(','))).join('\r\n') + '\r\n';
  }


  /* ------------------------------------------------------------------ *
   * ENGINE: opens every dropdown (one at a time), reads all options, and
   * records menus that open by click or hover. One engine per document
   * (the page itself, and each same-origin iframe).
   * ------------------------------------------------------------------ */
  const OPTION_SEL = '[role="option"], [role="gridcell"], [role="menuitem"], [role="menuitemradio"], [role="treeitem"], .select__option, [class*="option"]:not([class*="options"]), li';
  const STRICT_OPTION_SEL = '[role="option"], [role="gridcell"], [role="menuitem"], [role="menuitemradio"], [role="treeitem"], .select__option';
  const LIST_SEL = '[role="listbox"], [role="menu"], [role="tree"], [role="grid"], [class*="select__menu"], [class*="-menu"], ul[class*="dropdown"], [class*="dropdown-menu"]';
  const NO_RESULTS = /^(no options?|no results?( found)?|no matches?|loading\W*|searching\W*|type to search)/i;
  const LOADING = /^(?:loading|searching|fetching)(?:\b|…)/i;
  const EMPTY_NOTICE = /^(?:no options?|no results?|no matches?|type to search|start typing|enter (?:at least|more))/i;

  function createEngine(doc, win, ctx, isMain) {
    const cfg = ctx.cfg;
    const sleep = ctx.sleep;
    const prog = isMain ? ctx.progress : function () {};   // only the page itself drives the progress bar

    /* ---- synthetic events ---- */
    const ptr = (el, type, init) => {
      const C = type.indexOf('pointer') === 0 && win.PointerEvent ? win.PointerEvent : win.MouseEvent;
      el.dispatchEvent(new C(type, Object.assign({ bubbles: true, cancelable: true, view: win, button: 0, isPrimary: true }, init || {})));
    };
    const key = (el, type, k, code, kc) =>
      el.dispatchEvent(new win.KeyboardEvent(type, { key: k, code: code, keyCode: kc, which: kc, bubbles: true, cancelable: true }));
    const fullClick = el => ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(t => ptr(el, t));
    const hoverOn = t => [t, t.parentElement].forEach(x => x && ['pointerover', 'mouseover', 'pointerenter', 'mouseenter', 'mousemove'].forEach(ev => ptr(x, ev)));
    const hoverOff = t => [t, t.parentElement].forEach(x => x && ['pointerout', 'mouseout', 'pointerleave', 'mouseleave'].forEach(ev => ptr(x, ev)));

    /* ---- never let the page navigate away or submit while we click ---- */
    const navGuard = e => {
      const a = e.target && e.target.closest && e.target.closest('a[href]');
      if (a && !(a.getAttribute('href') || '').startsWith('#')) e.preventDefault();
    };
    const submitGuard = e => e.preventDefault();
    const unloadGuard = e => { e.preventDefault(); e.returnValue = ''; };
    let guarded = false;
    function guard() {
      if (guarded) return; guarded = true;
      doc.addEventListener('click', navGuard, true);
      doc.addEventListener('submit', submitGuard, true);
      if (isMain) win.addEventListener('beforeunload', unloadGuard);
    }
    function unguard() {
      if (!guarded) return; guarded = false;
      doc.removeEventListener('click', navGuard, true);
      doc.removeEventListener('submit', submitGuard, true);
      if (isMain) win.removeEventListener('beforeunload', unloadGuard);
    }
    ctx.disposers.push(unguard);

    /* ---- what is open right now? ---- */
    const BASE = new Set();   // lists that are visible even when everything is closed (nav bars etc.)
    const visibleLists = () => [...doc.querySelectorAll(LIST_SEL)].filter(visible);
    const menuStyles = {};
    const managedMenus = new WeakSet(); // only dropdown surfaces, not persistent navigation/listboxes
    const isOpen = () => visibleLists().some(l => !BASE.has(l) || managedMenus.has(l));

    function ownedLists(t) {
      const found = new Set();
      ['aria-controls', 'aria-owns'].forEach(a =>
        (t.getAttribute(a) || '').split(/\s+/).filter(Boolean).forEach(id => { const e = doc.getElementById(id); if (e) found.add(e); }));
      if (t.id) ['-listbox', '-menu', '-cx-select__modal'].forEach(s => { const e = doc.getElementById(t.id + s); if (e) found.add(e); });
      return [...found];
    }
    let stale = new Set();           // lists that were ALREADY open before this dropdown's turn (the page never closed them)
    const currentLists = t => {
      const owned = ownedLists(t).filter(visible);
      const lists = owned.length ? owned : visibleLists().filter(l => !BASE.has(l) && !stale.has(l));
      rememberMenus(lists, t);
      return lists;
    };

    // Remember the original transient menu and its narrowly identified visual shell.
    // Do not mark arbitrary ancestors, native selects, or permanent navigation lists.
    const menuShell = e => !!e && /(?:^|\s)(?:[^\s]*__menu(?:-portal)?|css-[^\s]+-menu(?:Portal)?|react-select[^\s]*-menu|select-menu|dropdown-menu|listbox-popup)(?:\s|$)/i.test(typeof e.className === 'string' ? e.className : '');
    function rememberMenus(lists, t) {
      const owned = t ? new Set(ownedLists(t)) : new Set();
      for (const l of lists) {
        if (!l || l === doc.body || l === doc.documentElement || l.contains(t) || l.closest('select') || isExcluded(l)) continue;
        if (!owned.has(l) && (BASE.has(l) || !l.querySelector(STRICT_OPTION_SEL) && !menuShell(l) && !l.matches('[role="listbox"],[role="tree"]'))) continue;
        managedMenus.add(l);
        const id=t?.getAttribute('data-ddid');
        if(id && !menuStyles[id] && visible(l)) {
          const row=l.querySelector(STRICT_OPTION_SEL)||l.querySelector(OPTION_SEL);
          if(row && visible(row)) {
            const shell=menuShell(l.parentElement) ? l.parentElement : l;
            const m=win.getComputedStyle(shell), r=win.getComputedStyle(row), sc=scrollTarget([l]);
            const props=(style,keys)=>Object.fromEntries(keys.map(k=>[k,style[k]]).filter(([k,v])=>v&&v!=='normal'));
            menuStyles[id]={menu:props(m,['backgroundColor','color','borderColor','borderStyle','borderWidth','borderRadius','boxShadow','fontFamily','fontSize','fontWeight','lineHeight','direction']),row:props(r,['fontFamily','fontSize','fontWeight','lineHeight','color','paddingTop','paddingBottom','paddingLeft','paddingRight','textAlign']),height:Math.min(600,Math.max(100,parseFloat(win.getComputedStyle(sc||l).maxHeight)||280))};
          }
        }
        for (let p = l.parentElement, i = 0; p && i < 3 && p !== doc.body && p !== doc.documentElement; p = p.parentElement, i++) {
          if (p.contains(t) || p.querySelector('[data-ddid],input,select,textarea')) break;
          if (menuShell(p)) managedMenus.add(p);
          else if (p.children.length !== 1 || !/absolute|fixed/.test(win.getComputedStyle(p).position)) break;
          else managedMenus.add(p);
        }
      }
    }
    const isManaged = e => { for (let n=e; n; n=n.parentElement) if (managedMenus.has(n)) return true; return false; };
    // Prepare a clone-only cleanup plan before any DOM/tree edits (including shadow copying).
    // Options live in the exported data; original menu DOM must never be replayed as a second popup.
    function planClosedSnapshot(liveRoot, cloneRoot) {
      const live = [liveRoot, ...liveRoot.querySelectorAll('*')];
      const copied = [cloneRoot, ...cloneRoot.querySelectorAll('*')];
      const triggers = live.filter(e => e.hasAttribute('data-ddid') && e.tagName !== 'SELECT');
      for (const t of triggers) rememberMenus(ownedLists(t), t);
      const remove=[], reset=[];
      for (let i=0;i<live.length;i++) {
        const a=live[i], b=copied[i]; if(!b)continue;
        if(a!==liveRoot && managedMenus.has(a)) remove.push(b);
        if(a.hasAttribute('data-ddid')||a.hasAttribute('data-ddwrap')) reset.push(b);
      }
      return () => {
        for (const e of remove) e.remove();
        for (const e of reset) {
          for (const n of [e,...e.querySelectorAll('[aria-expanded],[aria-activedescendant],[class*="menu-is-open"],[class*="is-focused"]')]) {
            if(n!==e && n.closest('[data-ddwrap]')!==e)continue;
            if(n.hasAttribute('aria-expanded')||n.matches('[role="combobox"]'))n.setAttribute('aria-expanded','false');
            n.removeAttribute('aria-activedescendant');
            if(n.hasAttribute('data-ddid')){n.removeAttribute('aria-controls');n.removeAttribute('aria-owns');}
            for(const c of [...n.classList])if(/(?:^|--|__)menu-is-open$|(?:^|--|__)is-focused$/i.test(c))n.classList.remove(c);
          }
        }
      };
    }

    // Close whatever is open, escalating until nothing new is visible.
    async function closeAll() {
      if (!isOpen()) return true;
      const steps = [
        () => { const a = doc.activeElement; [a, doc, doc.body].forEach(x => x && key(x, 'keydown', 'Escape', 'Escape', 27)); },
        () => doc.querySelectorAll('button[id$="-toggle-button"][aria-label^="Close"], [role="combobox"][aria-expanded="true"]').forEach(b => b.click()),
        () => { const a = doc.activeElement; if (a && a.blur) a.blur(); },
        () => fullClick(doc.body),
        () => ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(t => ptr(doc.documentElement, t, { clientX: 1, clientY: 1 })),
      ];
      for (const s of steps) {
        try { s(); } catch (e) {}
        await sleep(220);
        if (!isOpen()) return true;
      }
      return !isOpen();
    }

    /* ---- reading options ---- */
    function readOptions(lists) {
      const out = []; const seen = new Set();
      lists.forEach(l => {
        let nodes = [...l.querySelectorAll(STRICT_OPTION_SEL)];
        if (!nodes.length) nodes = [...l.querySelectorAll(OPTION_SEL)];
        nodes.forEach(n => { if(seen.has(n))return;seen.add(n);const s = optionLabel(n); if (visible(n) && s && !NO_RESULTS.test(s)) out.push(s); });
      });
      return out;
    }
    // The listbox is not always the scroll container: React Select, virtual lists and
    // portaled menus can put it inside an independently scrolling wrapper.
    function scrollTarget(lists) {
      const candidates = new Set();
      for (const l of lists) {
        candidates.add(l);
        // Don't accidentally scroll the page/form itself.
        for (let p = l.parentElement, i = 0; p && i < 3 && p !== doc.body && p !== doc.documentElement; p = p.parentElement, i++) {
          if (!p.matches(LIST_SEL) && !/menu|listbox|list[-_]?wrap|scroll|viewport|virtual|popup|dropdown/i.test(p.className || '')) break;
          candidates.add(p);
        }
        const walk = node => { for(const e of node.children){ if(e.matches(STRICT_OPTION_SEL))continue; if(e.clientHeight && e.scrollHeight > e.clientHeight + 2)candidates.add(e); walk(e); } };
        walk(l);
      }
      const ranked = [...candidates].filter(e => e.isConnected && e.clientHeight > 0 && !e.matches(OPTION_SEL)).map(e => {
        const overflow = win.getComputedStyle(e).overflowY;
        const scroll = /auto|scroll|overlay/.test(overflow);
        const range = Math.max(0, e.scrollHeight - e.clientHeight);
        const options = !!e.querySelector(STRICT_OPTION_SEL) || lists.some(l => e === l || e.contains(l));
        return { e, score: options ? (scroll ? 100 : overflow === 'hidden' ? 30 : 0) + (range > 2 ? 50 : 0) + (e.matches('[role="listbox"]') ? 5 : 0) : -1 };
      }).filter(x => x.score >= 0).sort((a, b) => b.score - a.score);
      return ranked[0]?.e || lists[0] || null;
    }

    function listLoading(lists, hasOptions = false) {
      return lists.some(l => l.getAttribute('aria-busy') === 'true' ||
        (l.closest('[aria-busy="true"]') !== null) ||
        [...l.querySelectorAll('[aria-busy="true"], [role="progressbar"], [role="status"], [class*="loading"], [class*="notice"], [class*="spinner"]')]
          .some(n => visible(n) && (n.getAttribute('aria-busy') === 'true' || n.getAttribute('role') === 'progressbar' || LOADING.test(txt(n)) || /spinner/i.test(n.className || ''))) ||
        (!hasOptions && readOptions([l]).length === 0 && LOADING.test(txt(l))));
    }

    // Do not rely on scrollHeight alone: virtualizers recycle rows, and paginated
    // menus may grow several seconds AFTER the bottom is first reached.
    async function drainList(t, id, visit, listProvider, searchMode = false) {
      const options = new Set(), positions = new Set();
      let hasHierarchy = false, expected = 0, steps = 0, quietSince = 0, lastProbe = 0, lastProgress = Date.now();
      let prevSig = '', prevTarget = null, missingSince = 0, reason = 'observed-end';
      const started = Date.now();
      const stepDelay = Math.max(60, Number(cfg.scrollSettleMs) || 300);
      const idleMs = Math.max(500, Number(cfg.scrollIdleMs) || 4000);
      const probeMs = Math.max(150, Math.min(searchMode || cfg.quickCapture ? 400 : idleMs / 2, Number(cfg.scrollProbeMs) || 1000));
      const loadingMs = Math.max(idleMs, Number(cfg.scrollLoadingMs) || 45000);
      const maxMs = Math.max(idleMs, Number(cfg.scrollMaxMs) || 900000);
      const maxSteps = Math.max(1, Number(cfg.scrollSteps) || 10000);
      let bottomProbes = 0, initialized = false, lastCount = 0, jumped = false;
      const getLists = listProvider || (() => currentLists(byId(id) || t));
      function collect(lists) {
        rememberMenus(lists, byId(id) || t);
        const rows = readOptions(lists);
        rows.forEach(s => options.add(s));
        if (!hasHierarchy) hasHierarchy = optionNodes(lists).some(expandable);
        for (const l of lists) {
          for (const n of [l, ...l.querySelectorAll('[aria-setsize], [aria-posinset]')]) {
            const size = Number(n.getAttribute('aria-setsize'));
            const pos = Number(n.getAttribute('aria-posinset'));
            if (size > expected) expected = size;
            if (pos > 0) positions.add(pos);
          }
        }
        return rows;
      }
      function moveScroll(sc, top) {
        if (typeof sc.scrollTo === 'function') sc.scrollTo({ top, behavior: 'instant' });
        else sc.scrollTop = top;
      }
      function probeBottom(sc) {
        // Some libraries (notably React Select) request another page on a wheel
        // overshoot, not on a programmatic scrollTop change alone.
        moveScroll(sc, Math.max(0, sc.scrollHeight - sc.clientHeight));
        sc.dispatchEvent(new win.Event('scroll', { bubbles: false }));
        if (win.WheelEvent) sc.dispatchEvent(new win.WheelEvent('wheel', {
          bubbles: true, cancelable: true, deltaMode: 0, deltaY: Math.max(100, sc.clientHeight), view: win,
        }));
      }
      try {
        while (true) {
          ctx.check();
          const now = Date.now();
          if (ctx.scanExpired() || now - started >= maxMs || steps >= maxSteps) { collect(getLists()); reason = ctx.scanExpired() ? 'capture-budget' : 'safety-limit'; break; }
          const lists = getLists();
          const sc = scrollTarget(lists);
          if (!sc) {
            quietSince = 0; bottomProbes = 0;
            if (!missingSince) missingSince = now;
            if (now - missingSince >= idleMs) { reason = 'list-disappeared'; break; }
            await sleep(probeMs); continue;
          }
          missingSince = 0;
          if (!initialized) {
            initialized = true;
            if (sc.scrollTop > 0) {
              moveScroll(sc, 0); await sleep(stepDelay); continue;
            }
          }
          const rows = collect(lists);
          if (visit && visit(lists)) return { options: [...options], reason: "target-found", hasHierarchy, expected, positions: positions.size, steps };
          const busy = listLoading(lists, rows.length > 0);
          const top = sc.scrollTop, height = sc.scrollHeight, viewport = sc.clientHeight;
          const atBottom = top + viewport >= height - 3;
          const sig = JSON.stringify([rows, height, viewport, Math.round(top), busy]);
          if (options.size !== lastCount || sc !== prevTarget) jumped = false;
          if (sig !== prevSig || sc !== prevTarget || options.size !== lastCount) {
            quietSince = 0; bottomProbes = 0; lastProbe = 0; lastProgress = now;
          }
          if (options.size !== lastCount && (lastCount === 0 || atBottom || options.size - lastCount >= 100)) {
            ctx.log('  ' + id + ': ' + options.size + ' options collected' + (atBottom ? ' (checking for more)' : ''));
          }
          lastCount = options.size; prevSig = sig; prevTarget = sc;
          if (busy) {
            quietSince = 0;
            if (now - lastProgress >= loadingMs) { reason = 'loading-timeout'; break; }
            await sleep(Math.min(probeMs, 300)); continue;
          }
          if (!atBottom) {
            // Fully mounted, contiguous option rows already provide the whole current batch.
            // Jump directly to the bottom to trigger pagination, but never jump a recycled
            // virtual window whose mounted rows do not span the scroll range.
            if (!jumped && rows.length > 8) {
              const mounted = optionNodes(lists).filter(n => sc.contains(n));
              const box = sc.getBoundingClientRect();
              const rects = mounted.map(n=>n.getBoundingClientRect()).sort((a,b)=>a.top-b.top);
              let covered = 0, end = -Infinity, contiguous = true;
              for(const r of rects) { if(end!==-Infinity && r.top>end+4) contiguous=false; covered+=Math.max(0,r.bottom-Math.max(r.top,end)); end=Math.max(end,r.bottom); }
              const uniqueMounted=mounted.length===new Set(mounted.map(optionLabel)).size;
              const css=win.getComputedStyle(sc), padding=(parseFloat(css.paddingTop)||0)+(parseFloat(css.paddingBottom)||0)+sc.offsetHeight-sc.clientHeight;
              const tolerance=Math.max(12,padding+8);
              // Account for borders/padding and duplicated nested list selectors.
              // Still require physical coverage of the full scroll extent, not just many rows.
              if(contiguous && uniqueMounted && mounted.length===new Set(rows).size && covered>=height-tolerance && rects[0].top<=box.top-top+tolerance && end>=box.top-top+height-tolerance) {
                jumped=true; probeBottom(sc); steps++; await sleep(stepDelay); continue;
              }
            }
            quietSince = 0; bottomProbes = 0;
            // Overlap viewports so rows in a recycled DOM window are never skipped.
            moveScroll(sc, Math.min(height - viewport, top + Math.max(1, Math.floor(viewport * 0.65))));
            steps++;
            await sleep(stepDelay);
            if (sc.isConnected && sc.scrollTop <= top + 0.5 && sc.scrollHeight === height) {
              await sleep(stepDelay);
              if (sc.isConnected && sc.scrollTop <= top + 0.5 && sc.scrollHeight === height) { reason = 'scroll-stalled'; break; }
            }
            continue;
          }
          if (!quietSince) quietSince = now;
          // Short search results are already only a sampled view of a remote catalog.
          // Keep the full lazy-load wait for scrollable / reported-long lists.
          const shortList = height <= viewport + 3 && expected <= options.size;
          const quietTarget = searchMode && (shortList || (cfg.quickCapture && jumped)) ? Math.min(idleMs, 1200) : cfg.quickCapture && shortList ? Math.min(idleMs, 1200) : idleMs;
          const requiredProbes = cfg.quickCapture && shortList ? 2 : 3;
          if (now - quietSince >= quietTarget && bottomProbes >= requiredProbes) {
            if (expected > (positions.size || options.size)) reason = 'reported-count-mismatch';
            break;
          }
          if (!lastProbe || now - lastProbe >= probeMs) {
            lastProbe = now; bottomProbes++; probeBottom(sc);
          }
          await sleep(Math.min(probeMs, 250));
        }
      } catch (e) {
        if (String(e && e.message) === 'cancelled') throw e;
        reason = 'capture-error';
      }
      return { options: [...options], reason, hasHierarchy, expected, positions: positions.size, steps };
    }

    function noteCapture(id, result, typeahead) {
      const trigger = byId(id);
      const label = (trigger && labelFor(doc, trigger)) || id;
      const incomplete = result.reason !== 'observed-end';
      captureInfo[id] = { status: incomplete ? 'partial' : typeahead ? 'search-probed' : 'observed-end',
        reason: result.reason, hasHierarchy: !!result.hasHierarchy, expectedCount: result.expected || undefined, scrollSteps: result.steps };
      if (incomplete) ctx.warn('Partial dropdown "' + label + '": ' + result.options.length + ' options captured (' + result.reason + ').');
    }

    // Different widgets open in different ways. Try each until a list shows up.
    const STRATEGIES = [
      t => t.click(),
      t => fullClick(t.closest('[class*="control"]') || t),
      t => key(t, 'keydown', 'ArrowDown', 'ArrowDown', 40),
      t => {
        const scope = t.closest('[class*="control"]') || t.parentElement;
        const b = (t.id && doc.getElementById(t.id + '-toggle-button')) ||
                  (scope && [...scope.querySelectorAll('button, [class*="indicator"], [class*="arrow"], [class*="caret"], [class*="chevron"]')]
                    .find(x => x !== t && !isExcluded(x) && !looksLikeAction(x)));
        if (b) b.click();
      },
      t => { key(t, 'keydown', 'Enter', 'Enter', 13); key(t, 'keydown', ' ', 'Space', 32); },
    ];

    const byId = id => doc.querySelector('[data-ddid="' + id + '"]');
    const isExcluded = el => (cfg.excludeSelectors || []).some(s => { try { return !!el.closest(s); } catch (e) { return false; } });

    const hint = {};                 // which open-method made a list appear for this dropdown
    const finalEmpty = new Set();    // dropdowns that opened but say "Type to search" / "No options"

    async function openWith(id, strat, wait) {
      let t = byId(id); if (!t || ctx.scanExpired()) return { t: null, gone: true };
      await closeAll();                       // the previous dropdown MUST be closed first
      t = byId(id) || t;
      stale = new Set(visibleLists().filter(l => !BASE.has(l)));   // could not be closed: never attribute these to this dropdown
      t.scrollIntoView({ block: 'center' });
      try { t.focus({ preventScroll: true }); } catch (e) {}
      await sleep(cfg.quickCapture?60:120);
      try { strat(t); } catch (e) {}
      const t0 = Date.now();
      let sawList = false, notice = false;
      while (!ctx.scanExpired() && (Date.now() - t0 < wait || (Date.now() - t0 < cfg.scrollLoadingMs && listLoading(currentLists(t))))) {
        await sleep(cfg.quickCapture?75:150);
        const ls = currentLists(t);
        if (ls.length) { sawList = true; notice = ls.some(l => EMPTY_NOTICE.test(txt(l))) && !listLoading(ls); }
        if (readOptions(ls).length) return { t: t };
        if (notice) break;                    // explicit empty/search prompt, never a loading notice
      }
      return { t: null, sawList: sawList, notice: notice };
    }

    async function captureOne(id, wait, retry) {
      const all = STRATEGIES.map((x, i) => i);
      const order = retry ? (hint[id] !== undefined ? [hint[id]] : [0, 1]) : hint[id] === undefined ? all : [hint[id], ...all.filter(i => i !== hint[id])];
      for (const idx of order) {
        if (ctx.scanExpired()) break;
        const r = await openWith(id, STRATEGIES[idx], wait);
        if (r.gone) return [];
        if (!r.t) {
          if (r.sawList) {                    // it DID open, there is just nothing in it: stop trying other methods
            hint[id] = idx; if (r.notice) { finalEmpty.add(id); captureInfo[id]={status:'partial',reason:'empty-or-search-required'}; }
            await closeAll();
            if (!retry) return [];
          }
          continue;
        }

        hint[id] = idx;
        const result = await drainList(r.t, id);
        noteCapture(id, result, false);
        await closeAll();
        return result.options;
      }
      await closeAll();
      return [];
    }
    const uniqArr = a => [...new Set(a)];
    const possibleCap = n => cfg.suspiciousListCount > 0 && n === cfg.suspiciousListCount;

    // Type-ahead dropdowns show nothing until you type: try each letter and merge what appears.
    async function probeTypeahead(id, seed = []) {
      let t = byId(id);
      if (!t || t.tagName !== 'INPUT') return [];
      const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set;
      const fire = v => { setter.call(t, v); t.dispatchEvent(new win.Event('input', { bubbles: true })); };
      let acc = seed.slice(), partial = null, steps = 0, hasHierarchy = false;
      const capped=possibleCap(seed.length);
      const oldDeadline=ctx.stageDeadline;
      if(capped)ctx.stageDeadline=Math.min(oldDeadline,Date.now()+cfg.cappedSearchMaxMs);
      const original = t.value;                 // put back exactly what was there, never leave the field emptied
      await closeAll();
      t.scrollIntoView({ block: 'center' });
      try { t.focus({ preventScroll: true }); } catch (e) {}
      try { fullClick(t); } catch (e) {}
      try {
        const initials=new Set(seed.map(x=>x.trim().charAt(0).toLowerCase()));
        const queries=[...new Set((cfg.typeaheadLetters||'').split(''))];
        if(capped)queries.sort((a,b)=>Number(initials.has(a))-Number(initials.has(b)));
        for (const ch of queries) {
          if (ctx.scanExpired()) { partial = 'capture-budget'; break; }
          const prior = JSON.stringify(readOptions(currentLists(t)));
          fire(ch);
          const t0 = Date.now();
          let got = [];
          while (!ctx.scanExpired() && (Date.now() - t0 < Math.max(cfg.openWaitMs, cfg.recursiveSearchWaitMs) || (Date.now() - t0 < cfg.scrollLoadingMs && listLoading(currentLists(t))))) {
            await sleep(150);
            got = readOptions(currentLists(t));
            if (got.length && (JSON.stringify(got)!==prior || Date.now()-t0>=Math.max(cfg.openWaitMs,cfg.recursiveSearchWaitMs)-150) && !listLoading(currentLists(t))) { await sleep(150); break; }
          }
          if (got.length) {
            const result = await drainList(t, id, null, null, true);
            acc = uniqArr(acc.concat(got, result.options)); steps += result.steps; hasHierarchy ||= result.hasHierarchy;
            if (result.reason !== 'observed-end') partial = result.reason;
            if(capped && possibleCap(result.options.length))partial='search-result-may-be-capped';
          }
        }
      } finally {
        try { fire(original); } catch (e) {}
        ctx.stageDeadline=oldDeadline;
      }
      if(capped)partial=partial||'possible-server-cap-search-coverage-unverified';
      if (acc.length || partial) noteCapture(id, { options: acc, reason: partial || 'observed-end', steps, hasHierarchy }, true);
      await closeAll();
      return acc;
    }

    /* ---- state ---- */
    const store = {};
    const captureInfo = {};
    let ids = [];
    const TOGGLES = [];
    // A prior flat PageFossil export already has its option catalog. Read JSON only;
    // never treat the saved catalog as evidence that the live website is complete.
    let savedOptions = null;
    if (/^(file:|about:|blob:)$/.test(win.location.protocol)) {
      const scripts=[...doc.querySelectorAll('script:not([src])')];
      const data=scripts.find(x=>/^\s*window\.__DD_OPTS=/.test(x.textContent));
      if(data && scripts.some(x=>x.textContent.includes('window.__DD_OPTS')&&x.textContent.includes('dd-popup')&&x!==data) && !/window\.__DD_(?:STYLE|TOGGLES|HIERARCHY)|window\.__PF_RECURSIVE/.test(data.textContent)) {
        try { const raw=data.textContent.trim().match(/^window\.__DD_OPTS=(\{[\s\S]*\});$/)?.[1];
          const parsed=JSON.parse(raw); if(Object.entries(parsed).every(([k,v])=>/^dd[\w-]+$/.test(k)&&Array.isArray(v)&&v.every(x=>typeof x==='string')))savedOptions=parsed;
        } catch(_){}
      }
    }

    /* ============ public: prepare ============ */
    async function prepare() {
      guard();
      ctx.disposers.push(installGuards(win, ctx));      // log + block writes / dialogs for the whole capture
      if(savedOptions){doc.querySelectorAll('.dd-popup').forEach(e=>managedMenus.add(e));return;}
      if (isMain && cfg.preScroll) {
        const y0 = win.scrollY;
        for (let i = 0, y = 0; i < 80 && !ctx.scanExpired() && y < doc.documentElement.scrollHeight; i++, y += win.innerHeight * 0.8) {
          win.scrollTo(0, y); await sleep(120);
        }
        win.scrollTo(0, doc.documentElement.scrollHeight); await sleep(300);
        win.scrollTo(0, y0); await sleep(150);
      }
      [doc.activeElement, doc, doc.body].forEach(x => x && key(x, 'keydown', 'Escape', 'Escape', 27));
      await sleep(400);
      visibleLists().forEach(l => BASE.add(l));
    }

    /* ============ public: captureDropdowns ============ */
    async function captureDropdowns(p0, p1) {
      if(savedOptions){
        for(const t of doc.querySelectorAll('[data-ddid]')){const id=t.getAttribute('data-ddid');if(ids.includes(id))continue;ids.push(id);store[id]=savedOptions[id]||[];captureInfo[id]={status:'saved-unverified',reason:'previous-offline-catalog'};}
        ctx.warn('Existing offline HTML: reused saved options only. Missing live server choices cannot be recovered from this file.');
        return;
      }
      const triggers = uniqArr([...doc.querySelectorAll('[role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="tree"], input[aria-autocomplete]')]
        .filter(e => e.tagName !== 'SELECT' && !e.closest('[aria-hidden="true"]') && !e.closest('[role="listbox"], [role="tree"], [role="menu"]') && !isExcluded(e)));
      ids = [];
      triggers.forEach((t, i) => {
        const id = 'dd' + (i + 1); ids.push(id);
        t.setAttribute('data-ddid', id);
        const ctl = t.closest('[class*="control"]'); if (ctl) ctl.setAttribute('data-ddwrap', id);
      });
      const nSelect = doc.querySelectorAll('select').length;
      ctx.log('Found ' + ids.length + ' custom dropdown(s) and ' + nSelect + ' native <select>');

      const total = Math.max(1, ids.length) * 2;
      let done = 0;
      for (const pass of [1, 2]) {                               // pass 2 retries empties with more patience
        for (const id of ids) {
          if (ctx.scanExpired()) { if (!captureInfo[id]) captureInfo[id] = {status:'partial',reason:'capture-budget'}; continue; }
          if (!visible(byId(id)) || byId(id)?.disabled || byId(id)?.getAttribute('aria-disabled')==='true') { if(!captureInfo[id])captureInfo[id]={status:'not-captured',reason:'hidden-or-disabled'}; done++; continue; }
          if ((store[id] && store[id].length) || (pass === 2 && finalEmpty.has(id))) { done++; continue; }
          try { store[id] = await captureOne(id, cfg.openWaitMs * (pass === 1 ? 1 : 2.5), pass === 2); }
          catch (e) { if (String(e && e.message) === 'cancelled') throw e; store[id] = []; }
          prog(p0 + (p1 - p0) * (++done / total), 'Opening dropdowns');
          if (pass === 1 || !store[id].length) ctx.log('  ' + id + ' (pass ' + pass + '): ' + store[id].length + ' options');
        }
      }
      if (cfg.typeaheadProbe || cfg.suspiciousListCount > 0) {
        for (const id of ids) {
          if (ctx.scanExpired()) break;
          const t=byId(id), previous=store[id]||[];
          const capped=possibleCap(previous.length) && captureInfo[id]?.expectedCount!==previous.length && t?.tagName==='INPUT' && t.getAttribute('aria-autocomplete')!=='none';
          if (!visible(t) || t?.disabled || t?.tagName!=='INPUT' || (!capped && (previous.length || !cfg.typeaheadProbe))) continue;
          ctx.log('  probing type-ahead for ' + id + ' ...');
          try { store[id] = await probeTypeahead(id, previous); } catch (e) { if (String(e && e.message) === 'cancelled') throw e; store[id] = previous; }
          ctx.log('  ' + id + ' (type-ahead): ' + store[id].length + ' options');
        }
      }
      for(const id of ids){const n=store[id]?.length||0;if(possibleCap(n)&&captureInfo[id]?.expectedCount!==n&&captureInfo[id]?.status==='observed-end'&&byId(id)?.tagName==='INPUT'&&byId(id).getAttribute('aria-autocomplete')!=='none'){captureInfo[id]={...captureInfo[id],status:'partial',reason:'possible-server-cap-not-verified'};ctx.warn('Large searchable dropdown '+id+' may be capped; search recovery was not verified.');}}
      if (ctx.scanExpired()) ctx.warn('Dropdown exploration budget reached; unvisited lists are marked partial.');
      await closeAll();
    }

    // Recapture a single control in its CURRENT dependency context, never reuse stale options.
    async function captureContext(t, id) {
      t.setAttribute('data-ddid', id);
      const ctl = t.closest('[class*="control"]'); if (ctl) ctl.setAttribute('data-ddwrap', id);
      finalEmpty.delete(id); delete captureInfo[id];
      if (t.disabled || t.getAttribute('aria-disabled') === 'true') return { options: [], status: 'disabled' };
      const previousDeadline = ctx.stageDeadline;
      // Bound a context scan independently so one slow control cannot consume every branch.
      ctx.stageDeadline = Math.min(previousDeadline, Date.now() + cfg.recursiveContextMaxMs);
      try {
        let options = await captureOne(id, cfg.openWaitMs, false);
        if (!options.length && !ctx.scanExpired() && cfg.recursiveSearch && t.tagName === 'INPUT') options = await probeTypeahead(id);
        if (ctx.scanExpired() && !captureInfo[id]) captureInfo[id] = {status:'partial',reason:'capture-budget'};
        return { options, status: captureInfo[id]?.status || 'not-captured', detail: captureInfo[id] || null };
      } finally { ctx.stageDeadline = previousDeadline; }
    }
    function optionNodes(lists) {
      return [...new Set(lists.flatMap(l => {
        let a = [...l.querySelectorAll(STRICT_OPTION_SEL + ', [role="treeitem"]')];
        if (!a.length) a = [...l.querySelectorAll(OPTION_SEL)];
        const members=new Set(a);
        return a.filter(n => {const label=optionLabel(n); if(!visible(n)||!label||NO_RESULTS.test(label))return false; for(let p=n.parentElement;p&&p!==l;p=p.parentElement)if(members.has(p)&&expandable(p))return false; return true;});
      }))];
    }
    function optionLabel(n) {
      const aria=n.getAttribute('aria-label'); if(aria)return aria.trim();
      if(!n.querySelector('[role="group"], [role="listbox"], [role="menu"], [role="tree"], [role="option"], [role="treeitem"]'))return (n.textContent||'').trim();
      const c = n.cloneNode(true);
      c.querySelectorAll('[role="group"], [role="listbox"], [role="menu"], [role="tree"], [role="option"], [role="treeitem"]').forEach(x => x.remove());
      return (n.getAttribute('aria-label') || c.textContent || '').trim();
    }
    const expandable = n => /^(true|menu|listbox|tree|grid)$/.test(n.getAttribute('aria-haspopup') || '') || n.hasAttribute('aria-expanded') || n.getAttribute('data-has-children') === 'true' || !!n.querySelector('[role="group"], [role="menu"], [role="listbox"]');
    function allowedOption(n) { return !n.disabled && n.getAttribute('aria-disabled') !== 'true' && !isExcluded(n) && !n.closest('a[href], button[type="submit"], button[type="reset"]'); }
    async function openContext(t, id) {
      const order = hint[id] === undefined ? STRATEGIES : [STRATEGIES[hint[id]], ...STRATEGIES.filter((_, i) => i !== hint[id])];
      for (const strat of order) {
        if (ctx.scanExpired()) break;
        const r = await openWith(id, strat, cfg.openWaitMs);
        if (r.t || r.sawList) return byId(id) || t;
      }
      return null;
    }
    function setSearch(t, value) {
      const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set;
      setter.call(t, value); t.dispatchEvent(new win.Event('input', { bubbles: true }));
    }
    // Exact label search across a virtualized list, with optional type-ahead fallback.
    async function findOption(t, id, label, provider) {
      let match = null, ambiguous = false;
      const scan = ls => {
        const candidates = optionNodes(ls).filter(n => optionLabel(n) === label);
        if (candidates.length > 1) { ambiguous = true; return true; }
        match = candidates[0] || null; return !!match;
      };
      const lists = () => provider ? provider() : currentLists(byId(id) || t);
      if (scan(lists())) return !ambiguous && allowedOption(match) ? match : null;
      // Search first for type-ahead controls with no visible choices. Avoid a complete
      // empty-list traversal before every exact selection.
      const search = async () => {
        t = byId(id) || t;
        if (t.tagName !== 'INPUT' || provider || ctx.scanExpired()) return;
        setSearch(t, label);
        const until = Date.now() + Math.max(cfg.openWaitMs, cfg.recursiveSearchWaitMs);
        while (!ctx.scanExpired() && Date.now() < until) {
          await sleep(120); if (scan(lists())) return;
        }
        if (!ctx.scanExpired() && optionNodes(lists()).length && !cfg.quickCapture) await drainList(t, id, scan);
      };
      if (!provider && t.tagName === 'INPUT' && (!optionNodes(lists()).length || captureInfo[id]?.status === 'search-probed' || (store[id]?.length||0)>=100)) {
        const original=t.value; await search();
        if(!match&&!ambiguous&&!ctx.scanExpired()&&original!==t.value){setSearch(t,original);await sleep(Math.min(cfg.recursiveSearchWaitMs,500));await drainList(t,id,scan,provider);}
      }
      else {
        await drainList(t, id, scan, provider);
        if (!match && !ambiguous) await search();
      }
      return !ambiguous && match && allowedOption(match) ? match : null;
    }
    async function enterSubmenu(t, id, n, parentProvider) {
      const before = new Set(visibleLists());
      const parent = parentProvider ? parentProvider() : currentLists(t);
      const original = optionNodes(parent).map(optionLabel).join('\u0000');
      // A true submenu may open on hover rather than click. Prefer hover first.
      hoverOn(n); await sleep(Math.min(300, cfg.recursiveSettleMs));
      const provider = () => {
        const fresh = visibleLists().filter(l => !before.has(l));
        if (fresh.length) return fresh.filter(l => !fresh.some(o => o !== l && l.contains(o)));
        const nested = [...n.querySelectorAll('[role="group"], [role="listbox"], [role="menu"], [role="tree"]')].filter(visible);
        if (nested.length) return nested;
        const cur = currentLists(byId(id) || t);
        return cur.length && optionNodes(cur).map(optionLabel).join('\u0000') !== original ? cur : [];
      };
      if (!provider().length) { fullClick(n); await sleep(cfg.recursiveSettleMs); }
      return provider;
    }
    async function followMenuPath(t, id, path, pickLeaf, discover) {
      t = await openContext(t, id); if (!t) return null;
      let provider;
      for (let i = 0; i < path.length; i++) {
        if (ctx.scanExpired()) { await closeAll(); return null; }
        const n = await findOption(t, id, path[i], provider);
        if (!n) { await closeAll(); return null; }
        if (i === path.length - 1 && pickLeaf) {
          if (discover && !expandable(n)) {
            const old = new Set(visibleLists());
            const prev = optionNodes(provider ? provider() : currentLists(t)).map(optionLabel).join('\0');
            const before = selectedContext(t);
            fullClick(n);
            // Some widgets expose a new menu without aria-haspopup/expanded.
            const childLists = () => {
              const fresh = visibleLists().filter(l => !old.has(l) && !BASE.has(l));
              if (fresh.length) return fresh.filter(l => !fresh.some(o => o !== l && l.contains(o)));
              const current = provider ? provider() : currentLists(byId(id) || t);
              return optionNodes(current).map(optionLabel).join('\0') !== prev ? current : [];
            };
            await sleep(120);
            const until = Date.now() + cfg.recursiveSearchWaitMs;
            while (!ctx.scanExpired() && Date.now() < until && visibleLists().some(l => !BASE.has(l) || managedMenus.has(l))) {
              const lists = childLists();
              if (selectedContext(byId(id) || t) === path[i] && before !== path[i]) break;
              if (optionNodes(lists).length) {
                const entries = new Map();
                const result = await drainList(t, id, ls => { for(const row of optionNodes(ls)){const label=optionLabel(row); entries.set(label,{label,expandable:expandable(row),disabled:!allowedOption(row)});} return false; }, childLists);
                await closeAll();
                return {drill:[...entries.values()],status:result.reason};
              }
              await sleep(120);
            }
          } else fullClick(n);
          await closeAll(); return true;
        }
        // Earlier steps are already observed hierarchy paths, including implicit submenus.
        if (!expandable(n) && !discover && !pickLeaf) { await closeAll(); return null; }
        provider = await enterSubmenu(t, id, n, provider);
      }
      return { t, provider };
    }
    async function captureHierarchy(t, id) {
      const trees = [], todo = [[]]; let count = 0, partial = false;
      while (todo.length) {
        if (ctx.scanExpired()) { partial = true; break; }
        ctx.check();
        const path = todo.shift();
        if (++count > cfg.recursiveMaxMenuBranches || path.length > cfg.recursiveMaxDepth) { partial = true; break; }
        const open = await followMenuPath(t, id, path, false);
        if (!open) { partial = true; continue; }
        const entries = new Map();
        // Avoid a second full scroll for flat dropdowns: only drill menus with explicit hierarchy hints.
        if (!path.length && !captureInfo[id]?.hasHierarchy && t.getAttribute('aria-haspopup')!=='tree' && !optionNodes(currentLists(open.t)).some(expandable) && !currentLists(open.t).some(l => l.querySelector('[role="treeitem"], [aria-haspopup], [aria-expanded]'))) {
          await closeAll(); return null;
        }
        const r = await drainList(open.t, id, lists => {
          for (const n of optionNodes(lists)) {
            const label = optionLabel(n); if (!label) continue;
            entries.set(label, { label, expandable: expandable(n), disabled: !allowedOption(n) });
          }
          return false;
        }, open.provider);
        if (r.reason !== 'observed-end') partial = true;
        if (!entries.size) partial = true;
        for (const item of entries.values()) if (item.expandable && !item.disabled) todo.push([...path, item.label]);
        trees.push({ path, options: [...entries.values()] });
        await closeAll();
      }
      return { nodes: trees, status: partial ? 'partial' : 'observed-end' };
    }
    async function selectContext(t, id, path, discover = false) { const result = await followMenuPath(t, id, path, true, discover); return discover ? result : !!result; }
    function selectedContext(t) {
      const ctl = t.closest('[class*="control"]') || t.parentElement;
      const sv = ctl && ctl.querySelector('[class*="single-value"], [class*="singleValue"], [data-selected-value]');
      if (sv && visible(sv)) return txt(sv);
      if (t.tagName === 'INPUT') return t.value || '';
      return txt(t);
    }
    function clearControl(t) {
      const ctl = t.closest('[class*="control"]') || t.parentElement;
      return ctl && [...ctl.querySelectorAll('[aria-label], [class*="clear-indicator"], [class*="clearIndicator"], [class*="clearValue"]')].find(n => n !== t && visible(n) && !isExcluded(n) && (/^clear( (selection|value|all))?$/i.test(n.getAttribute('aria-label') || '') || /clear[-_]?indicator|clearValue/i.test(String(n.className))));
    }
    async function clearContext(t) {
      const clear = clearControl(t);
      if (clear) fullClick(clear);
      else if (t.tagName === 'INPUT') { setSearch(t, ''); key(t, 'keydown', 'Backspace', 'Backspace', 8); }
      await closeAll(); await sleep(cfg.recursiveSettleMs);
      return selectedContext(t) === '';
    }

    /* ============ public: recordToggles ============ */
    // Menus that are NOT ARIA dropdowns (language switchers, plain <div> menus, FAQ buttons...).
    // We watch exactly which attributes / nodes change when the menu opens, then replay that
    // in the saved file. Works for click-opened AND hover-opened menus.
    async function recordToggles(p0, p1) {
      if (ctx.scanExpired()) { ctx.warn('Menu recording skipped at the capture budget.'); return; }
      const IGNORE = new Set(['data-ddid', 'data-ddwrap', 'data-ddm', 'data-ddadd']);
      let mCount = 0, aCount = 0, eN = 0;
      const elIds = new WeakMap();
      const eid = el => { if (!elIds.has(el)) elIds.set(el, ++eN); return elIds.get(el); };
      const mid = el => { if (!el.hasAttribute('data-ddm')) el.setAttribute('data-ddm', 'm' + (++mCount)); return el.getAttribute('data-ddm'); };

      const observe = async (action, ms) => {
        const muts = [];
        const mo = new win.MutationObserver(l => muts.push.apply(muts, l));
        mo.observe(doc.body, { subtree: true, attributes: true, attributeOldValue: true, childList: true });
        try { await action(); } catch (e) {}
        await sleep(ms);
        muts.push.apply(muts, mo.takeRecords()); mo.disconnect();
        return muts;
      };
      const summarize = muts => {
        const attrs = new Map(), added = [];
        muts.forEach(m => {
          if (m.type === 'attributes') {
            if (IGNORE.has(m.attributeName) || !m.target.isConnected) return;
            const k = eid(m.target) + '|' + m.attributeName;
            if (!attrs.has(k)) attrs.set(k, { el: m.target, attr: m.attributeName, closed: m.oldValue });
          } else if (m.type === 'childList') {
            m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.isConnected) added.push({ parent: m.target, node: n }); });
          }
        });
        return { changes: [...attrs.values()].filter(c => c.el.getAttribute(c.attr) !== c.closed), added };
      };

      // what changes by itself (animations, carousels, video background) is noise
      const idle = summarize(await observe(async () => {}, 600));
      const noise = new Set(idle.changes.map(c => eid(c.el) + '|' + c.attr));
      const idleAdded = new Set(idle.added.map(a => a.node));

      // 1) Things that SAY they are menus (ARIA / Bootstrap attributes, or selectors you add yourself).
      // 2) Guesses from class names (".lang", ".dropdown"). Guesses whose label sounds like an action are skipped.
      const strongSel = ['[data-toggle="dropdown"]', '[data-bs-toggle="dropdown"]', '[aria-expanded]:not([role="combobox"])',
        '[aria-haspopup="menu"]', '[aria-haspopup="true"]'].concat(cfg.extraTriggers || []).join(',');
      const weakSel = '[class*="dropdown"] > *:first-child, [class*="lang"] > *:first-child, [class*="locale"] > *:first-child';
      const usable = e => visible(e) && !e.disabled && !e.hasAttribute('data-ddid') && !isExcluded(e) &&
                          !e.closest('[data-ddwrap], [role="listbox"], [role="combobox"], select') && !isManaged(e);
      const strong = uniqArr([...doc.querySelectorAll(strongSel)]).filter(usable);
      const strongSet = new Set(strong);
      const weak = uniqArr([...doc.querySelectorAll(weakSel)]).filter(e => usable(e) && !strongSet.has(e));
      let list = strong.map(el => ({ el: el, weak: false, risky: false, label: candidateLabel(el) }))
        .concat(weak.map(el => ({ el: el, weak: true, risky: looksLikeAction(el), label: candidateLabel(el) })));
      list.forEach(c => { if (!c.label) c.label = '<' + c.el.tagName.toLowerCase() + (c.el.className && typeof c.el.className === 'string' ? '.' + c.el.className.split(/\s+/)[0] : '') + '>'; });

      let chosen = list.filter(c => !c.risky);
      const skipped = list.length - chosen.length;
      if (isMain && cfg.reviewCandidates && ctx.hooks && typeof ctx.hooks.review === 'function' && list.length) {
        let timer;
        const keep = new Set(await Promise.race([ctx.hooks.review(list.map((c, i) => ({ id: i, label: c.label, weak: c.weak, risky: c.risky }))),new Promise(resolve=>{timer=setTimeout(()=>{ctx.warn('Menu review timed out; unapproved menus skipped.');resolve([]);},Math.max(0,ctx.scanDeadline-Date.now()));})]).finally(()=>clearTimeout(timer))); 
        ctx.check();
        chosen = list.filter((c, i) => keep.has(i));
      } else if (skipped) {
        ctx.log('Skipped ' + skipped + ' button(s) that look like actions: ' + list.filter(c => c.risky).map(c => '"' + c.label + '"').join(', '));
      }
      const cands = chosen.map(c => c.el).slice(0, cfg.maxToggles);
      if(chosen.length>cands.length)ctx.warn('Menu candidate limit reached; '+(chosen.length-cands.length)+' menus not tested.');
      ctx.log('Checking ' + cands.length + ' possible menu(s) / toggle(s)');

      let k = 0;
      for (const trig of cands) {
        if (ctx.scanExpired()) { ctx.warn('Menu recording stopped at the capture budget.'); break; }
        prog(p0 + (p1 - p0) * (++k / Math.max(1, cands.length)), 'Recording menus');
        if (TOGGLES.some(t => { const r = doc.querySelector('[data-ddm="' + t.trig + '"]'); return r && (r.contains(trig) || trig.contains(r)); })) continue;
        let rec = null;
        for (const pair of [['click', () => fullClick(trig)], ['hover', () => hoverOn(trig)]]) {
          await closeAll();
          trig.scrollIntoView({ block: 'center' }); await sleep(80);
          const s = summarize(await observe(async () => pair[1](), 500));
          const changes = s.changes.filter(c => !isManaged(c.el) && !c.el.closest('[data-ddwrap],[data-ddid]') && !noise.has(eid(c.el) + '|' + c.attr));
          const added = s.added.filter(a => !isManaged(a.node) && ![...a.node.querySelectorAll(LIST_SEL)].some(isManaged) && !isManaged(a.parent) && !a.parent.closest('[data-ddwrap],[data-ddid]') && !idleAdded.has(a.node));
          if (changes.length || added.length) { rec = { mode: pair[0], changes: changes, added: added }; break; }
        }
        if (!rec) continue;
        TOGGLES.push({
          trig: mid(trig), mode: rec.mode,
          changes: rec.changes.map(c => ({ el: mid(c.el), attr: c.attr, closed: c.closed, open: c.el.getAttribute(c.attr) })),
          added: rec.added.map(a => ({ id: 'a' + (++aCount), parent: mid(a.parent), html: a.node.outerHTML.slice(0, 200000) })),
        });
        // put the page back to its closed state before testing the next one
        if (rec.mode === 'click') fullClick(trig); else hoverOff(trig);
        await sleep(350);
        rec.changes.forEach(c => { if (c.closed === null) c.el.removeAttribute(c.attr); else c.el.setAttribute(c.attr, c.closed); });
        rec.added.forEach(a => a.node.remove());
        await closeAll();
      }

      // Many different triggers producing the SAME change = a page-wide effect, not a real menu.
      const sig = t => JSON.stringify(t.changes.map(c => [c.el, c.attr, c.open]).sort()) + '|' + t.added.length;
      const counts = {};
      TOGGLES.forEach(t => { const s = sig(t); counts[s] = (counts[s] || 0) + 1; });
      const seen = new Set(), kept = [];
      TOGGLES.forEach(t => { const s = sig(t); if (counts[s] >= 3 || seen.has(s)) return; seen.add(s); kept.push(t); });
      TOGGLES.length = 0; kept.forEach(t => TOGGLES.push(t));
      ctx.log('Recorded ' + TOGGLES.length + ' real menu toggle(s)');
    }

    /* ============ public: cleanup helpers ============ */
    function untag() {
      if(savedOptions)return;
      doc.querySelectorAll('[data-ddid]').forEach(e => e.removeAttribute('data-ddid'));
      doc.querySelectorAll('[data-ddwrap]').forEach(e => e.removeAttribute('data-ddwrap'));
      doc.querySelectorAll('[data-ddm]').forEach(e => e.removeAttribute('data-ddm'));
      doc.querySelectorAll('[data-pf-key], [data-pf-scope]').forEach(e => { e.removeAttribute('data-pf-key'); e.removeAttribute('data-pf-scope'); });
    }

    return {
      get savedOptions(){return !!savedOptions;},
      prepare: prepare,
      captureDropdowns: captureDropdowns,
      recordToggles: recordToggles,
      untag: untag,
      planClosedSnapshot,
      menuStyles,
      captureContext, captureHierarchy, selectContext, selectedContext, clearContext, clearControl, closeAll,
      mergeInitial(id,options,info) { store[id]=options; if(info)captureInfo[id]=info; if(!ids.includes(id))ids.push(id); },
      dispose: unguard,
      get optsMap() { const o = {}; Object.keys(store).forEach(k => { if (store[k] && store[k].length) o[k] = store[k]; }); return o; },
      get captureInfo() { return captureInfo; },
      get allIds() { return ids; },
      get toggles() { return TOGGLES; },
      hierarchy: {}, recursive: null,
    };
  }


  /* ------------------------------------------------------------------ *
   * GUARD: while PageFossil clicks things, the page's own code runs (that
   * is how lazy dropdowns fill up). So that a click can never quietly
   * change data, we temporarily:
   *   - log every request the page makes (fetch, XHR, sendBeacon)
   *   - block write requests (see cfg.guardNetwork)
   *   - answer confirm / alert / prompt with "no" and stop window.open
   * Everything is put back when the capture ends.
   *
   * What this CANNOT stop: code that saved a reference to the original
   * fetch before PageFossil ran, Web Workers, service workers, WebSockets,
   * GET requests that have side effects, and (in the default mode) POST
   * requests, because many apps read data with POST (GraphQL, Aura).
   * ------------------------------------------------------------------ */
  const READ_METHODS = { GET: 1, HEAD: 1, OPTIONS: 1 };

  function installGuards(win, ctx) {
    const cfg = ctx.cfg, act = ctx.activity;
    const undo = [];

    const swap = (obj, name, make) => {
      try {
        const own = Object.prototype.hasOwnProperty.call(obj, name);
        const orig = obj[name];
        if (typeof orig !== 'function') return;
        obj[name] = make(orig);
        undo.push(() => { if (own) obj[name] = orig; else delete obj[name]; });
      } catch (e) { /* locked-down page: nothing we can do */ }
    };
    const shortUrl = u => {
      try { const x = new URL(String(u), win.location.href); return (x.origin === win.location.origin ? '' : x.origin) + x.pathname; }
      catch (e) { return String(u).slice(0, 80); }
    };
    const blocks = method => cfg.guardNetwork === 'strict' ? !READ_METHODS[method]
      : cfg.guardNetwork === 'writes' ? (method === 'PUT' || method === 'PATCH' || method === 'DELETE')
      : false;
    const note = (method, url, blocked) => { if (act.requests.length < 2000) act.requests.push({ method: method, url: shortUrl(url), blocked: !!blocked }); };

    // fetch
    swap(win, 'fetch', orig => function (input, init) {
      let method = 'GET', url = '';
      try {
        method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
        url = typeof input === 'string' ? input : ((input && (input.url || input.href)) || String(input));
      } catch (e) {}
      const blocked = blocks(method);
      note(method, url, blocked);
      if (blocked) return Promise.reject(new TypeError('PageFossil blocked a ' + method + ' request while capturing'));
      return orig.apply(this, arguments);
    });

    // XMLHttpRequest
    const XP = win.XMLHttpRequest && win.XMLHttpRequest.prototype;
    if (XP) {
      swap(XP, 'open', orig => function (method, url) { this.__pf = [String(method).toUpperCase(), url]; return orig.apply(this, arguments); });
      swap(XP, 'send', orig => function () {
        const info = this.__pf || ['GET', ''];
        const blocked = blocks(info[0]);
        note(info[0], info[1], blocked);
        if (blocked) {
          const x = this;
          setTimeout(() => { try { x.dispatchEvent(new win.ProgressEvent('error')); x.dispatchEvent(new win.ProgressEvent('loadend')); } catch (e) {} }, 0);
          return;
        }
        return orig.apply(this, arguments);
      });
    }

    // sendBeacon: fire-and-forget POSTs (analytics, "save on unload"). Never needed to read a page.
    if (win.navigator && win.navigator.sendBeacon) {
      swap(win.navigator, 'sendBeacon', orig => function (url) {
        const blocked = cfg.guardNetwork !== 'off';
        note('BEACON', url, blocked);
        return blocked ? false : orig.apply(this, arguments);
      });
    }

    // dialogs and pop-up windows
    if (cfg.blockDialogs) {
      const say = (type, m) => { if (act.dialogs.length < 200) act.dialogs.push({ type: type, message: String(m == null ? '' : m).replace(/\s+/g, ' ').slice(0, 140) }); };
      swap(win, 'confirm', () => function (m) { say('confirm', m); return false; });
      swap(win, 'alert', () => function (m) { say('alert', m); });
      swap(win, 'prompt', () => function (m) { say('prompt', m); return null; });
      swap(win, 'open', () => function (u) { say('window.open', u); return null; });
    }

    return function uninstall() { undo.splice(0).reverse().forEach(fn => { try { fn(); } catch (e) {} }); };
  }


  /* ------------------------------------------------------------------ *
   * FORM SCHEMA: every field on the page with its label, type, required
   * flag and (for dropdowns / radios) the complete list of options.
   * Runs BEFORE the data-ddid tags are removed, so custom dropdowns can
   * be matched to the options the engine captured.
   * ------------------------------------------------------------------ */
  const cleanLabel = s => (s || '').replace(/[*\u2731]/g, ' ').replace(/\(required\)/ig, ' ').replace(/\s+/g, ' ').trim();
  const hasStar = s => /[*\u2731]|\(required\)/i.test(s || '');

  // Text of a <label> without the text of the controls inside it (a wrapped <select> would add every option).
  function ownText(node) {
    const c = node.cloneNode(true);
    c.querySelectorAll('select, input, textarea, button, script, style').forEach(e => e.remove());
    return (c.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function labelRaw(doc, el) {
    let t = '';
    const by = el.getAttribute('aria-labelledby');
    if (by) t = by.split(/\s+/).filter(id => id !== el.id).map(id => { const n = doc.getElementById(id); return n ? ownText(n) : ''; }).join(' ');
    if (!cleanLabel(t) && el.id) {
      try {
        const esc = (root.CSS && root.CSS.escape) ? root.CSS.escape(el.id) : el.id.replace(/"/g, '\\"');
        const l = doc.querySelector('label[for="' + esc + '"]');
        if (l) t = ownText(l);
      } catch (e) {}
    }
    if (!cleanLabel(t)) { const w = el.closest('label'); if (w) t = ownText(w); }
    if (!cleanLabel(t)) t = el.getAttribute('aria-label') || '';
    if (!cleanLabel(t)) {                                   // nearest "field" wrapper that has a label / legend
      const wrap = el.closest('[class*="field"], [class*="form-group"], [class*="question"], [class*="input-row"], fieldset');
      if (wrap) { const l = wrap.querySelector('label, legend'); if (l) t = ownText(l); }
    }
    if (!cleanLabel(t)) t = el.getAttribute('placeholder') || el.getAttribute('title') || '';
    return t;
  }
  const labelFor = (doc, el) => cleanLabel(labelRaw(doc, el)) || el.getAttribute('name') || el.id || '';

  function groupRaw(doc, el) {
    const fs = el.closest('fieldset');
    if (fs) { const lg = fs.querySelector('legend'); if (lg) return ownText(lg); }
    const g = el.closest('[role="radiogroup"], [role="group"]');
    if (g) {
      const by = g.getAttribute('aria-labelledby');
      if (by) { const n = doc.getElementById(by.split(/\s+/)[0]); if (n) return ownText(n); }
      if (g.getAttribute('aria-label')) return g.getAttribute('aria-label');
    }
    const wrap = el.closest('[class*="field"], [class*="form-group"], [class*="question"]');
    if (wrap) { const l = wrap.querySelector('label, legend, [class*="label"]'); if (l) return ownText(l); }
    return '';
  }
  const groupLabel = (doc, el) => cleanLabel(groupRaw(doc, el)) || el.getAttribute('name') || '';

  function sectionOf(el) {
    const fs = el.closest('fieldset');
    if (fs) { const lg = fs.querySelector('legend'); if (lg) return cleanLabel(ownText(lg)); }
    let n = el, hops = 0;
    while (n && n.parentElement && hops++ < 8) {
      n = n.parentElement;
      let p = n.previousElementSibling, guard = 0;
      while (p && guard++ < 4) { if (/^H[1-6]$/.test(p.tagName)) return cleanLabel(ownText(p)); p = p.previousElementSibling; }
      const h = n.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > legend');
      if (h) return cleanLabel(ownText(h));
    }
    return '';
  }

  function extractSchema(doc, optsMap, frameName, redact, captureInfo) {
    const fields = [];
    const seenGroup = new Set();
    const els = [...new Set([...doc.querySelectorAll('input, select, textarea, [role="combobox"], [data-ddid]')])];

    els.forEach(el => {
      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute('type') || (tag === 'input' ? 'text' : tag)).toLowerCase();
      if (tag === 'input' && ['hidden', 'submit', 'button', 'image', 'reset'].indexOf(type) > -1) return;
      if (el.getAttribute('aria-hidden') === 'true' && el.getAttribute('tabindex') === '-1') return;      // react-select shims
      if (el.closest('[data-pagefossil-ui]')) return;
      if (/g-recaptcha|h-captcha/.test(el.name || el.id || '')) return;
      const keep = visible(el) || ['radio', 'checkbox', 'file'].indexOf(type) > -1 || el.hasAttribute('data-ddid');
      if (!keep) return;

      const f = {
        index: 0, frame: frameName || '', section: sectionOf(el), label: '', type: type,
        required: !!(el.required || el.getAttribute('aria-required') === 'true'),
        name: el.getAttribute('name') || '', id: el.id || '', placeholder: el.getAttribute('placeholder') || '',
        options: [],
      };

      if (tag === 'select') {
        f.type = el.multiple ? 'select-multiple' : 'select';
        f.label = labelFor(doc, el); if (hasStar(labelRaw(doc, el))) f.required = true;
        const opts = [...el.options];
        f.options = opts.map(o => (o.textContent || '').replace(/\s+/g, ' ').trim());
        f.optionValues = opts.map(o => o.value);
        if (opts.length && opts[0].value === '') f.placeholderOption = f.options[0];
      } else if (el.hasAttribute('data-ddid') || el.getAttribute('role') === 'combobox') {
        f.type = 'dropdown';
        f.label = labelFor(doc, el); if (hasStar(labelRaw(doc, el))) f.required = true;
        f.options = (optsMap[el.getAttribute('data-ddid')] || []).slice();
        f.optionsCaptured = f.options.length > 0;
        f.optionCapture = (captureInfo || {})[el.getAttribute('data-ddid')] || { status: 'not-captured' };
      } else if (type === 'radio' || type === 'checkbox') {
        const nm = el.getAttribute('name');
        const gkey = nm ? type + ':' + nm : null;
        if (gkey && doc.querySelectorAll('input[type="' + type + '"][name="' + nm.replace(/"/g, '\\"') + '"]').length > 1) {
          if (seenGroup.has(gkey)) return;
          seenGroup.add(gkey);
          const group = [...doc.querySelectorAll('input[type="' + type + '"][name="' + nm.replace(/"/g, '\\"') + '"]')];
          f.type = type === 'radio' ? 'radio-group' : 'checkbox-group';
          f.label = groupLabel(doc, el);
          f.options = group.map(g => labelFor(doc, g));
          f.required = group.some(g => g.required) || hasStar(groupRaw(doc, el));
        } else {
          f.label = labelFor(doc, el); if (hasStar(labelRaw(doc, el))) f.required = true;
          if (type === 'radio') f.options = [f.label];
        }
      } else {
        f.label = labelFor(doc, el); if (hasStar(labelRaw(doc, el))) f.required = true;
      }

      if (!redact && type !== 'password' && type !== 'file' && f.type !== 'select' && tag !== 'select') {
        const v = el.value;
        if (v && type !== 'radio' && type !== 'checkbox') f.value = v;
      }
      if (type === 'password') f.sensitive = true;
      fields.push(f);
    });

    fields.forEach((f, i) => { f.index = i + 1; });
    return fields;
  }

  const SCHEMA_COLS = ['index', 'frame', 'section', 'label', 'type', 'required', 'name', 'id', 'placeholder', 'optionCount', 'options', 'conditions'];
  function fieldsToCsv(fields) {
    const rows = fields.map(f => ({
      index: f.index, frame: f.frame, section: f.section, label: f.label, type: f.type, required: f.required ? 'yes' : 'no',
      name: f.name, id: f.id, placeholder: f.placeholder, optionCount: f.options.length, options: f.options.join(' | '), conditions: f.conditions ? f.conditions.map(c=>(c.label||c.key)+' = '+c.value).join(' > ') : '',
    }));
    return toCsv(rows, SCHEMA_COLS);
  }

  /* Recursive finite-choice form exploration. Only controls, never submit/next buttons.
     Each captured state owns its exact option lists and sanitized offline form fragment. */
  async function exploreForms(doc, win, ctx, eng, frame) {
    const cfg = ctx.cfg, started = Date.now(), scopes = [], notes = new Set();
    let attempts = 0, serial = 0, stopped = false, totalBytes = 0, reused = 0, rescanned = 0, uncertainReuse = false;
    const previousStage = ctx.stageDeadline;
    ctx.stageDeadline = Math.min(previousStage, started + cfg.recursiveMaxMs);
    const baseOpts = eng.optsMap, baseInfo = Object.assign({}, eng.captureInfo), initialCaptures = [];
    const SEL = 'input:not([type=hidden]):not([type=submit]):not([type=reset]):not([type=button]):not([type=image]),select,textarea,[role="combobox"],[aria-haspopup="listbox"],[aria-haspopup="tree"],input[aria-autocomplete]';
    const excluded = e => !!e.closest('[data-pagefossil-ui],[aria-hidden="true"], [role="listbox"], [role="menu"], [role="tree"]') || (cfg.excludeSelectors || []).some(s => { try { return !!e.closest(s); } catch (_) { return false; } });
    const eligible = e => !excluded(e) && !/^(?:g-recaptcha|h-captcha)/.test(e.name || e.id || '') && (visible(e)||(/^(radio|checkbox)$/.test(e.type||'')&&[...e.labels||[]].some(visible))) && !(e.parentElement?.closest('[role="combobox"]') && !e.matches('[role="combobox"]'));
    const controls = scope => [...scope.querySelectorAll(SEL)].filter(eligible);
    const isCustom = e => e.tagName !== 'SELECT' && (e.hasAttribute('data-ddid') || e.matches('[role="combobox"],[aria-haspopup="listbox"],[aria-haspopup="tree"],input[aria-autocomplete]'));
    const notify = m => { if (!notes.has(m)) { notes.add(m); ctx.warn('Recursive capture: ' + m); } };
    const budget = (activeBranch = false) => {
      ctx.check();
      if (stopped) return false;
      if (ctx.scanExpired() || (!activeBranch && attempts >= cfg.recursiveMaxBranches) || totalBytes >= cfg.recursiveMaxBytes) {
        notify('Safety budget reached; remaining branches were not explored.'); stopped = true; return false;
      }
      return true;
    };
    // Strict by default for branch selection. Some sites fetch choices with POST; only explicit opt-in permits those.
    const restoreGuard = installGuards(win, Object.assign({}, ctx, { cfg: Object.assign({}, cfg, { guardNetwork: cfg.recursiveAllowPost ? cfg.guardNetwork : 'strict' }) }));
    const fp = win.HTMLFormElement?.prototype, submit = fp?.submit, requestSubmit = fp?.requestSubmit;
    if (fp) { try { fp.submit = function () { notify('Blocked programmatic form submission.'); }; fp.requestSubmit = function () { notify('Blocked programmatic form submission.'); }; } catch (_) {} }
    const beforeBlocked = ctx.activity.requests.filter(r => r.blocked).length;
    const sleep = ms => ctx.sleep(ms);
    async function settle(scope) {
      // Observe real DOM changes and busy flags rather than assuming a fixed AJAX delay.
      let last = Date.now(), first = last;
      const mo = new win.MutationObserver(records => { if (records.some(r => !/^data-(?:pf|dd)/.test(r.attributeName || '') && !r.target.closest?.('[data-pagefossil-ui]'))) last = Date.now(); });
      mo.observe(scope, { childList: true, subtree: true, attributes: true, characterData: true });
      try {
        while (true) {
          if (ctx.scanExpired()) { notify('Selection settling stopped at the capture budget.'); return false; }
          await sleep(Math.min(250, cfg.recursiveSettleMs));
          const now = Date.now();
          const busy = [...scope.querySelectorAll('[aria-busy="true"],[role="progressbar"], [class*="spinner"], [class*="loading"]')].some(e => visible(e) && (e.getAttribute('aria-busy') === 'true' || e.getAttribute('role') === 'progressbar' || /loading|spinner/i.test(String(e.className))));
          if (!busy && now - last >= cfg.recursiveSettleMs) return true;
          if (now - first >= cfg.recursiveLoadingMs) { notify('A conditional state did not settle before its loading timeout.'); return false; }
        }
      } finally { mo.disconnect(); }
    }
    function safeFragment(scope) {
      const c = scope.cloneNode(true);
      eng.planClosedSnapshot(scope,c)();
      const liveByKey = new Map(controls(scope).map(e=>[e.getAttribute('data-pf-key'),e]));
      c.querySelectorAll('script, noscript, iframe, object, embed, base, meta, [data-pagefossil-ui], input[type="hidden"], textarea[name*="captcha"]').forEach(e => e.remove());
      for (const e of [c, ...c.querySelectorAll('*')]) {
        for (const a of [...e.attributes]) {
          if (/^on/i.test(a.name) || /^(srcdoc|action|formaction|autofocus|nonce|integrity)$/i.test(a.name) || /^(?:javascript|vbscript):/i.test(a.value.trim())) e.removeAttribute(a.name);
          else if (/^(src|href|poster)$/i.test(a.name) && a.value && !/^(#|data:|mailto:|tel:)/i.test(a.value)) e.setAttribute(a.name, abs(a.value, doc.baseURI));
        }
        // Never serialize transient typed answers into branch fragments. Offline replay preserves common user edits.
        if (e.matches('input:not([type=radio]):not([type=checkbox]),textarea')) { e.removeAttribute('value'); if (e.tagName === 'TEXTAREA') e.textContent = ''; }
        if (e.matches('input[type=radio],input[type=checkbox]')) { const live = liveByKey.get(e.getAttribute('data-pf-key')); if (live?.checked) e.setAttribute('checked',''); else e.removeAttribute('checked'); }
        if (e.tagName === 'SELECT') { const live = liveByKey.get(e.getAttribute('data-pf-key')); [...e.options].forEach((o,i) => live?.options[i]?.selected ? o.setAttribute('selected','') : o.removeAttribute('selected')); }
        if (e.tagName === 'BUTTON' && e.type === 'submit') e.setAttribute('type','button');
      }
      return c.innerHTML;
    }
    const forms = [...doc.querySelectorAll('form')].filter(f => controls(f).length);
    const roots = forms.length ? forms : (controls(doc.body).length ? [doc.body] : []);
    if (forms.length && controls(doc.body).some(e => !e.closest('form'))) notify('Controls outside the detected forms are captured in the ordinary schema, not the recursive graph.');
    try {
      for (const scope of roots) {
        if (!budget()) break;
        if (scope.querySelector('iframe, input[type=file]')) {
          // Capturing is safe, but replacement offline cannot preserve FileList or nested frame state.
          notify('Offline state changes in forms with file inputs or iframes may require reattaching files; embedded frames are captured separately.');
        }
        const sid = 'pf-scope-' + (++serial); scope.setAttribute('data-pf-scope', sid);
        const keyToId = new Map(), nodes = [], issues = [];
        function tag() {
          const seen = new Map();
          return controls(scope).map(e => {
            const type = isCustom(e) ? 'dropdown' : e.tagName === 'SELECT' ? (e.multiple ? 'select-multiple' : 'select') : e.type || e.tagName.toLowerCase();
            const raw = [e.id || e.name || labelFor(doc,e) || type, type, /^(radio|checkbox)$/.test(type) ? e.value : ''].join('|');
            const n = (seen.get(raw)||0)+1; seen.set(raw,n);
            const key = raw+'|'+n; e.setAttribute('data-pf-key',key);
            if (type === 'dropdown') {
              if (!keyToId.has(key)) keyToId.set(key,e.getAttribute('data-ddid') || ('ddr'+sid+'-'+(keyToId.size+1)));
              e.setAttribute('data-ddid',keyToId.get(key));
              const ctl=e.closest('[class*="control"]'); if(ctl) ctl.setAttribute('data-ddwrap',keyToId.get(key));
            }
            return { e,key,type };
          });
        }
        const get = key => tag().find(x => x.key === key);
        const enabled = e => !e.disabled && !e.closest('fieldset[disabled]') && e.getAttribute('aria-disabled') !== 'true';
        const selected = x => x.type === 'dropdown' ? eng.selectedContext(x.e) : x.type === 'select-multiple' ? [...x.e.selectedOptions].map(o=>o.value) : /^(checkbox|radio)$/.test(x.type) ? x.e.checked : x.e.value;
        function choices(x, options, hierarchy) {
          const { e,type }=x;
          if (!enabled(e)) return [];
          if (type === 'select' || type === 'select-multiple') return [...e.options].filter(o=>!o.disabled && !o.closest('optgroup[disabled]')).map(o=>({ value:o.value,label:txt(o), ...(type==='select-multiple'?{multi:true}:{}) }));
          if (type === 'radio') return [{value:true,label:labelFor(doc,e)||e.value}];
          if (type === 'checkbox') return [{value:false,label:'Unchecked'},{value:true,label:'Checked'}];
          if (type === 'dropdown') {
            if (hierarchy?.nodes?.length) return hierarchy.nodes.flatMap(n=>n.options.filter(o=>!o.expandable&&!o.disabled).map(o=>({value:o.label,label:o.label,path:[...n.path,o.label]})));
            return options.map(o=>({value:o,label:o,path:[o]}));
          }
          return [];
        }
        async function describe(initial, path, prior, reuse, selectedKey, dirtyKeys = null) {
          const fields=[], opts={}, hierarchy={};
          for (const x of tag()) {
            const e=x.e, dd=e.getAttribute('data-ddid'); let options=[], optionValues=[], status='native', tree=null;
            if (x.type==='dropdown') {
              const prev = prior?.fields.find(f => f.key === x.key && f.dropdownId === dd && f.disabled === !enabled(e) && (reuse || (!cfg.recursiveVerifyAll && !cfg.recursiveCombinations && dirtyKeys && !dirtyKeys.has(x.key))));
              if (prev) { options=prev.options; status=prev.optionCapture; tree=prior.hierarchy[dd]||null; if(tree)hierarchy[dd]=tree; reused++; }
              else if (initial && (Object.prototype.hasOwnProperty.call(baseOpts,dd) || baseInfo[dd]?.reason==='empty-or-search-required')) { options=baseOpts[dd]||[]; status=baseInfo[dd]?.status||'observed-end'; }
              else if (enabled(e) && budget(true)) { rescanned++; const r=await eng.captureContext(e,dd); options=r.options; status=r.status; }
              else status=enabled(e)?'partial':'disabled';
              // Probe explicitly hierarchical controls even if their root capture looked flat.
              if (!prev && enabled(e) && budget(true) && (e.getAttribute('aria-haspopup')==='tree' || eng.captureInfo[dd]?.hasHierarchy || e.getAttribute('aria-haspopup')==='menu')) {
                tree=await eng.captureHierarchy(e,dd); if(tree){ hierarchy[dd]=tree; if(tree.status==='partial') notify('A nested menu has unexplored or inaccessible branches.'); }
              }
              // A discovered implicit hierarchy belongs to the control, not its selected leaf.
              // Reuse it if root choices are identical; do not treat loss of ARIA hints
              // during a leaf selection as a new tier and recurse into the same tree again.
              if(!tree && prior?.hierarchy[dd] && same(options,prior.opts[dd])) { tree=prior.hierarchy[dd]; hierarchy[dd]=tree; }
              opts[dd]=options;
              if(initial) initialCaptures.push({id:dd,options,info:eng.captureInfo[dd]||{status}});
              if (enabled(e) && !['observed-end'].includes(status)) notify('A custom dropdown has unverified option coverage: '+(labelFor(doc,e)||dd)+' ('+status+').');
            } else if (x.type.startsWith('select')) { options=[...e.options].map(o=>txt(o)); optionValues=[...e.options].map(o=>o.value); }
            const c=choices(x,options,tree);
            fields.push({ key:x.key, id:e.id||'', name:e.name||'', label:labelFor(doc,e), type:x.type, required:!!(e.required||e.getAttribute('aria-required')==='true'||hasStar(labelRaw(doc,e))), disabled:!enabled(e), placeholder:e.getAttribute('placeholder')||'', options, optionValues, optionCapture:status, choices:c, dropdownId:dd||undefined, selected:c.length && (x.type!=='dropdown'||c.some(o=>o.value===selected(x))||selected(x)==='')?selected(x):undefined, section:sectionOf(e) });
          }
          return { fields,opts,hierarchy };
        }
        // Compare dependencies, excluding the choice itself. A changed list, field, visibility, or required flag is a new state.
        const signature = d => JSON.stringify(d.fields.map(f=>[f.key,f.label,f.type,f.required,f.disabled,f.placeholder,f.options,f.optionValues,f.choices.filter(c=>!d.hierarchy[f.dropdownId]?.nodes.some(n=>n.path.length&&same(n.path,c.path))),f.dropdownId&&d.hierarchy[f.dropdownId]||null]));
        function liveSignature() { return JSON.stringify(tag().map(x=>[x.key,x.type,enabled(x.e),x.e.required,[...x.e.options||[]].map(o=>[o.value,txt(o),o.disabled])])); }
        const original = node => new Map(tag().map(x=>{const value=selected(x), f=node.fields.find(z=>z.key===x.key), match=f?.choices.filter(c=>c.value===value)||[]; return [x.key,{type:x.type,value,path:match.length===1?match[0].path:undefined}];}));
        const setNative = (e, value) => {
          if (e.tagName==='SELECT' && e.multiple) [...e.options].forEach(o=>{o.selected=value.includes(o.value);});
          else if(e.tagName==='SELECT') { const setter=Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype,'value').set; setter.call(e,value); }
          else if(/^(radio|checkbox)$/.test(e.type)) { if(e.checked===value) return; e.click(); if(e.checked===value)return; const setter=Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype,'checked').set; setter.call(e,value); }
          else { const P=e.tagName==='TEXTAREA'?win.HTMLTextAreaElement.prototype:win.HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(P,'value')?.set.call(e,value); }
          e.dispatchEvent(new win.Event('input',{bubbles:true})); e.dispatchEvent(new win.Event('change',{bubbles:true}));
        };
        const same = (a,b)=>JSON.stringify(a)===JSON.stringify(b);
        async function choose(field,choice) {
          const x=get(field.key); if(!x||!enabled(x.e)) return false;
          if (field.type==='dropdown') return eng.selectContext(x.e,field.dropdownId,choice.path||[choice.label],true);
          if (field.type==='select-multiple') { const v=selected(x); setNative(x.e,v.includes(choice.value)?v.filter(a=>a!==choice.value):[...v,choice.value]); return true; }
          if (field.type==='radio'||field.type==='checkbox'||field.type==='select') { setNative(x.e,choice.value); return same(selected(x),choice.value); }
          return false;
        }
        async function restore(saved) {
          const oldDeadline = ctx.restoreDeadline;
          // All nested unwinding shares one rollback window rather than a fresh timeout per depth.
          ctx.restoreDeadline = oldDeadline || (ctx.rollbackDeadline ||= Date.now() + cfg.restoreMaxMs);
          try {
          // Reapply parent first, then restored descendants; selecting a parent can recreate DOM nodes.
          for(let pass=0;pass<2;pass++) {
            for(const [k,v] of saved) {
              if(ctx.scanExpired()) break;
              const x=get(k); if(!x||same(selected(x),v.value))continue;
              if(!enabled(x.e))continue;
              if(x.type==='dropdown') {
                if(v.value==='') await eng.clearContext(x.e);
                else await eng.selectContext(x.e,x.e.getAttribute('data-ddid'),v.path||[v.value]);
                await sleep(Math.min(250,cfg.recursiveSettleMs));
              } else if(/^(radio|checkbox|select|select-multiple)$/.test(x.type)) { setNative(x.e,v.value); await sleep(Math.min(250,cfg.recursiveSettleMs)); }
              // Free text is not actively altered by the explorer; do not send it through arbitrary input handlers.
              else if(!/^(file|password)$/.test(x.type) && x.e.value!==v.value) { try { x.e.value=v.value; } catch(_){} }
            }
          }
          if(!ctx.scanExpired()) await settle(scope);
          return [...saved].every(([k,v])=>{const x=get(k);return x&&same(selected(x),v.value);});
          } finally { ctx.restoreDeadline=oldDeadline; }
        }
        function addNode(d,path) {
          const html=safeFragment(scope); totalBytes+=html.length*2+JSON.stringify(d).length*2;
          const n={id:nodes.length,path,fields:d.fields,opts:d.opts,hierarchy:d.hierarchy,html,edges:[]}; nodes.push(n); return n;
        }
        async function visit(node,used,depth,changedKeys=null) {
          if(!budget())return;
          if(depth>=cfg.recursiveMaxDepth){notify('Maximum recursive depth reached.');return;}
          const tokenFor=(f,ch)=>f.type==='select-multiple'&&cfg.recursiveCombinations?f.key+'|multi|'+ch.value:f.key;
          const candidates=node.fields.filter(f=>(!changedKeys||changedKeys.has(f.key)||cfg.recursiveCombinations)&&f.choices.some(ch=>!used.has(tokenFor(f,ch)))&&!(f.type==='radio'&&f.selected===true));
          // Prefer native parents and small catalogs; do not skip large catalogs, but respect the total budget.
          candidates.sort((a,b)=>(a.type==='dropdown')-(b.type==='dropdown')||a.choices.length-b.choices.length);
          for(const f of candidates) {
            let stableSamples=0, dependencyFound=false;
            for(const ch of f.choices) {
              if(cfg.quickCapture && !cfg.recursiveVerifyAll && !cfg.recursiveCombinations && !dependencyFound && !node.hierarchy[f.dropdownId] && f.choices.length>12 && stableSamples>=cfg.quickBranchSamples){
                notify('Quick mode sampled '+stableSamples+' stable choices in '+(f.label||f.key)+'; remaining dependency branches are unverified. All collected option labels are retained.');break;
              }
              if(used.has(tokenFor(f,ch)))continue;
              if(node.hierarchy[f.dropdownId]?.nodes.some(n=>n.path.length && same(n.path,ch.path)))continue;
              if(!budget())return;
              const live=get(f.key); if(!live||!enabled(live.e))continue;
              if(f.type!=='select-multiple'&&same(selected(live),ch.value))continue;
              if(f.type==='dropdown' && live.e.tagName!=='INPUT' && !f.choices.some(c=>c.value===selected(live)) && !eng.clearControl(live.e)) { notify('Skipped non-reversible custom choice '+f.label+' (no clear control).'); break; }
              const saved=original(node), baseline=liveSignature(); attempts++;
              // Cache lists by field in the current parent state, not by the entire form.
              // Capture element identity and each owned list, even if currently hidden.
              const tracked = tag().filter(x=>x.type==='dropdown').map(x=>({ ...x,
                wrap:x.e.closest('[class*="control"], [class*="field-wrapper"], [data-field], .field')||(x.e.parentElement?.querySelectorAll(SEL).length===1?x.e.parentElement:x.e),
                owned:(['aria-controls','aria-owns'].flatMap(a=>(x.e.getAttribute(a)||'').split(/\s+/)).filter(Boolean).map(id=>doc.getElementById(id)).filter(Boolean)),
                sig:JSON.stringify([enabled(x.e),x.e.getAttribute('placeholder'),x.e.getAttribute('aria-autocomplete'),x.e.getAttribute('aria-haspopup')])
              }));
              const dirtyKeys=new Set();
              const beforeRequests=ctx.activity.requests.length;
              let externalChange=false;
              const anchor=live.e.closest('[class*="control"]')||live.e;
              const relevant = r => {
                const attr=r.attributeName||'';
                if (/^data-(?:pf|dd)/.test(attr)||/^(aria-expanded|aria-activedescendant|aria-selected|aria-focused|tabindex|style)$/.test(attr)) return false;
                const el=r.target.nodeType===1?r.target:r.target.parentElement;
                if(!el || el.closest('[data-pagefossil-ui]')) return false;
                let touched=false;
                for(const t of tracked){
                  // Selected value/focus changes do not invalidate the selected catalog.
                  // A real submenu is detected by selectContext's dedicated traversal.
                  const owned=t.owned.some(l=>l.contains(el));
                  if(t.key===f.key && !owned)continue;
                  if(owned && t.key===f.key && (r.type==='attributes'||!t.owned.some(l=>l.isConnected && l.contains(el))))continue;
                  if(t.key===f.key && el.closest('[role="listbox"],[role="tree"],[role="menu"],[class*="__menu"],[class*="-menu"]'))continue;
                  if(owned || (t.wrap?.contains(el) && !anchor.contains(el))) {
                    if(attr==='class' && !owned)continue;
                    dirtyKeys.add(t.key);touched=true;
                  }
                }
                if(touched)return true;
                if(anchor.contains(el)||el.closest('[role="listbox"],[role="tree"],[role="menu"],[class*="-menu"],[class*="__menu"]'))return false;
                if(r.type==='childList') {
                  const items=[...r.addedNodes,...r.removedNodes].filter(n=>n.nodeType===1);
                  if(items.length && items.every(n=>n.matches('[role="listbox"],[role="tree"],[role="menu"],[class*="-menu"],[class*="__menu"]')))return false;
                }
                return true;
              };
              const watcher=new win.MutationObserver(rs=>{for(const r of rs)if(relevant(r))externalChange=true;});
              watcher.observe(scope,{subtree:true,childList:true,attributes:true,characterData:true});
              for(const t of tracked)for(const list of t.owned)if(!scope.contains(list))watcher.observe(list,{subtree:true,childList:true,attributes:true,characterData:true});
              ctx.log('  branch '+attempts+': '+(f.label||f.key)+' → '+ch.label);
              if(!frame)ctx.progress(0.40+0.12*Math.min(1,(Date.now()-started)/Math.max(1,cfg.recursiveMaxMs)), 'Exploring branch '+attempts+' · '+(f.label||f.key));
              const edge={key:f.key,value:ch.value,label:ch.label,path:ch.path||undefined,target:null,status:'unverified'}; node.edges.push(edge);
              let applied=false, child=null;
              try {
                applied=await choose(f,ch); if(!applied){edge.status='selection-failed';notify('Could not select an exact option in '+(f.label||f.key));continue;}
                if(applied.drill) {
                  const path=ch.path||[ch.label];
                  const tree=node.hierarchy[f.dropdownId] ||= {nodes:[{path:[],options:f.options.map(label=>({label,expandable:false,disabled:false}))}],status:'observed-end'};
                  const parent=tree.nodes.find(n=>same(n.path,path.slice(0,-1)));
                  const entry=parent?.options.find(o=>o.label===ch.label); if(entry)entry.expandable=true;
                  if(!tree.nodes.some(n=>same(n.path,path)))tree.nodes.push({path,options:applied.drill});
                  if(applied.status!=='observed-end'){tree.status='partial';notify('A discovered submenu was only partially captured.');}
                  // Continue drilling via the same queue; paths, not repeated labels, identify choices.
                  for(const o of applied.drill) if(!o.disabled && path.length<cfg.recursiveMaxDepth && !f.choices.some(c=>same(c.path,[...path,o.label]))) f.choices.push({value:o.label,label:o.label,path:[...path,o.label]});
                  if(path.length>=cfg.recursiveMaxDepth)notify('Maximum nested path depth reached.');
                  dependencyFound=true; edge.status='submenu'; continue;
                }
                if(!await settle(scope)){edge.status='loading-timeout';continue;}
                for(const r of watcher.takeRecords())if(relevant(r))externalChange=true;
                watcher.disconnect(); // subsequent scans must not dirty other catalogs
                const nowFields=tag();
                for(const t of tracked){const x=nowFields.find(x=>x.key===t.key);if(!x||x.e!==t.e||JSON.stringify([enabled(x.e),x.e.getAttribute('placeholder'),x.e.getAttribute('aria-autocomplete'),x.e.getAttribute('aria-haspopup')])!==t.sig)dirtyKeys.add(t.key);}
                const requests=ctx.activity.requests.length!==beforeRequests;
                const unchanged = liveSignature()===baseline && !externalChange && !requests;
                const reuse = unchanged && !cfg.recursiveCombinations && !cfg.recursiveVerifyAll && !dirtyKeys.size;
                // Quick mode uses observable field-local invalidation. A server-only
                // dependency with no DOM evidence cannot be verified without rescanning.
                // Balanced retains a conservative fallback for observed network activity.
                const targeted = !cfg.recursiveVerifyAll && !cfg.recursiveCombinations && (cfg.quickCapture || !requests);
                if(targeted && (externalChange||requests))uncertainReuse=true;
                const d=await describe(false,[...node.path, {key:f.key,label:f.label,value:ch.value,optionPath:ch.path}],node,reuse,f.key,targeted?dirtyKeys:null);
                if(!budget(true)){edge.status='budget-partial'; if(signature(d)!==signature(node)){const path=[...node.path,{key:f.key,label:f.label,value:ch.value,optionPath:ch.path}]; child=addNode(d,path);edge.target=child.id;} continue;}
                const changed=signature(d)!==signature(node);
                if(changed||cfg.recursiveCombinations){
                  dependencyFound=true;
                  const path=[...node.path,{key:f.key,label:f.label,value:ch.value,optionPath:ch.path}];
                  child=addNode(d,path); edge.target=child.id; edge.status='captured';
                  const next=new Set(used); next.add(tokenFor(f,ch));
                  // A select may replace its own menu with another tier. Permit re-entry if its options changed.
                  const cf=d.fields.find(z=>z.key===f.key);
                  const leafChoices=(field,state)=>field.choices.filter(c=>!state.hierarchy[field.dropdownId]?.nodes.some(n=>n.path.length&&same(n.path,c.path)));
                  if(cf&&cf.optionCapture!=='partial'&& !same(leafChoices(cf,d),leafChoices(f,node)))next.delete(f.key);
                  const previousFields=new Map(node.fields.map(f=>[f.key,JSON.stringify([f.type,f.label,f.required,f.disabled,f.options,f.optionValues,leafChoices(f,node)])]));
                  const changedKeys=new Set(d.fields.filter(f=>previousFields.get(f.key)!==JSON.stringify([f.type,f.label,f.required,f.disabled,f.options,f.optionValues,leafChoices(f,d)])).map(f=>f.key));
                  await visit(child,next,depth+1,changedKeys);
                } else {edge.status='no-observed-dependency';stableSamples++;}
              } catch(e) { if(String(e?.message)==='cancelled')throw e; edge.status='error'; notify('Branch failed: '+String(e?.message||e)); }
              finally {
                watcher.disconnect();
                if(!ctx.cancelled) {
                  if(!ctx.scanExpired())ctx.rollbackDeadline=0;
                  if(!await restore(saved)||liveSignature()!==baseline){notify('Original form state could not be fully restored after '+(f.label||f.key)+'. Exploration stopped to avoid further changes.'); stopped=true;edge.restored=false;}
                } else { // cancellation still attempts immediate native rollback without waiting for capture hooks
                  for(const [k,v] of saved){const x=get(k);if(x&&/^(radio|checkbox|select|select-multiple)$/.test(x.type)){try{setNative(x.e,v.value);}catch(_){}}}
                  notify('Cancelled during a branch; custom controls may need manual restoration.');
                }
              }
            }
          }
        }
        const initial=await describe(true,[]), rootNode=addNode(initial,[]);
        Object.assign(eng.hierarchy,initial.hierarchy);
        await visit(rootNode,new Set(),0);
        Object.assign(eng.hierarchy,rootNode.hierarchy);
        // Root choices are retained, even when a leaf could not be explored.
        scopes.push({id:sid,frame:frame||'',nodes,issues});
      }
    } finally {
      ctx.stageDeadline=previousStage; ctx.restoreDeadline=0; ctx.rollbackDeadline=0;
      restoreGuard(); if(fp){try{fp.submit=submit;fp.requestSubmit=requestSubmit;}catch(_){}}
      for(const k of Object.keys(eng.captureInfo))delete eng.captureInfo[k]; Object.assign(eng.captureInfo,baseInfo);
      initialCaptures.forEach(x=>eng.mergeInitial(x.id,x.options,x.info));
    }
    if(ctx.activity.requests.filter(r=>r.blocked).length>beforeBlocked)notify('The read-only guard blocked page requests; remote options may be incomplete.');
    if(uncertainReuse)notify('Targeted capture reused unaffected catalogs; hidden or server-only dependencies may be incomplete. Enable Verify all lists for slower full-context re-scans.');
    const report={version:1,reused,rescanned,mode:cfg.recursiveCombinations?'bounded-combinations':'dependency-paths',status:notes.size||stopped?'partial':'observed-paths',attempts,limits:{branches:cfg.recursiveMaxBranches,depth:cfg.recursiveMaxDepth,ms:cfg.recursiveMaxMs,bytes:cfg.recursiveMaxBytes},warnings:[...notes],scopes};
    eng.recursive=report;
    ctx.log('Recursive capture: '+attempts+' selection attempts, '+scopes.reduce((n,s)=>n+s.nodes.length,0)+' form states.');
    return report;
  }


  /* ------------------------------------------------------------------ *
   * SNAPSHOT: turns the live document into one self-contained HTML string.
   * ------------------------------------------------------------------ */

  // Walk the live tree and the cloned tree in parallel; re-create every open shadow root
  // as a declarative <template shadowrootmode="open"> in the clone.
  function copyShadow(le, ce, ctx) {
    const lk = le.children, ck = ce.children;
    for (let i = 0; i < lk.length && i < ck.length; i++) copyShadow(lk[i], ck[i], ctx);
    const sr = le.shadowRoot;
    if (!sr || le.hasAttribute('data-pagefossil-ui')) return;
    const d = ce.ownerDocument;
    const tpl = d.createElement('template');
    tpl.setAttribute('shadowrootmode', 'open');
    const frag = tpl.content;
    let css = '';
    try { (sr.adoptedStyleSheets || []).forEach(s => { css += [...s.cssRules].map(r => r.cssText).join('\n') + '\n'; }); } catch (e) {}
    let offset = 0;
    if (css) { const st = d.createElement('style'); st.textContent = css; frag.appendChild(st); offset = 1; }
    sr.childNodes.forEach(n => frag.appendChild(n.cloneNode(true)));
    const lsk = sr.children, csk = frag.children;
    for (let i = 0; i < lsk.length && i + offset < csk.length; i++) copyShadow(lsk[i], csk[i + offset], ctx);
    ce.insertBefore(tpl, ce.firstChild);
    ctx.stats.shadowRoots++;
  }

  // Gather every stylesheet as text. Sheets we are not allowed to read are fetched; as a last resort they stay as <link>.
  async function collectCss(doc, baseUrl, ctx) {
    let css = '';
    const extra = [];
    const wrap = (sheet, text) => {
      const m = sheet.media && sheet.media.mediaText;
      return m && m !== 'all' ? '@media ' + m + ' {\n' + text + '\n}\n' : text + '\n';
    };
    for (const sheet of doc.styleSheets) {
      if (sheet.disabled) continue;
      const base = sheet.href || baseUrl;
      try {
        css += wrap(sheet, fixUrls([...sheet.cssRules].map(r => r.cssText).join('\n'), base));
      } catch (e) {
        if (sheet.href) {
          try { css += wrap(sheet, fixUrls(await ctx.fetchAsset(sheet.href, r=>r.text()), sheet.href)); }
          catch (e2) { extra.push(sheet.href); }
        }
      }
    }
    try { (doc.adoptedStyleSheets || []).forEach(s => { css += [...s.cssRules].map(r => r.cssText).join('\n') + '\n'; }); } catch (e) {}
    return { css: css, extra: extra };
  }

  // Replace font (and optionally image) URLs inside CSS with data URIs so the page looks right offline.
  async function inlineCssAssets(css, ctx) {
    const cfg = ctx.cfg;
    if (!cfg.inlineFonts && !cfg.inlineCssImages) return css;
    const FONT = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i, IMG = /\.(png|jpe?g|gif|webp|svg|avif|ico)(\?|#|$)/i;
    const re = /url\((['"]?)(https?:[^'")]+)\1\)/g;
    const urls = new Set();
    let m;
    while ((m = re.exec(css))) {
      const u = m[2];
      if ((cfg.inlineFonts && FONT.test(u)) || (cfg.inlineCssImages && IMG.test(u))) urls.add(u);
    }
    const map = new Map();
    await pool([...urls], 6, async u => {
      const d = await ctx.fetchData(u);
      if (d) { map.set(u, d); if (FONT.test(u)) ctx.stats.fonts++; }
    });
    return css.replace(re, (all, q, u) => map.has(u) ? 'url("' + map.get(u) + '")' : all);
  }

  const jsonForScript = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

  async function buildSnapshot(doc, win, ctx, eng, depth, baseUrl) {
    const cfg = ctx.cfg;
    const redact = cfg.redactValues;
    ctx.check();

    /* 1. tag live nodes we need to look up after cloning */
    const liveInputs = [...doc.querySelectorAll('input, textarea, select')];
    const liveImgs = [...doc.querySelectorAll('img')];
    const liveCanvas = [...doc.querySelectorAll('canvas')];
    const liveFrames = [...doc.querySelectorAll('iframe')];
    liveInputs.forEach((e, i) => e.setAttribute('data-pv-i', i));
    liveImgs.forEach((e, i) => e.setAttribute('data-pv-g', i));
    liveCanvas.forEach((e, i) => e.setAttribute('data-pv-c', i));
    liveFrames.forEach((e, i) => e.setAttribute('data-pv-f', i));

    /* 2. clone, then immediately clean our tags off the live page */
    const clone = doc.documentElement.cloneNode(true);
    const closeClone = eng.planClosedSnapshot(doc.documentElement, clone);
    [liveInputs, liveImgs, liveCanvas, liveFrames].forEach(list => list.forEach(e => {
      e.removeAttribute('data-pv-i'); e.removeAttribute('data-pv-g'); e.removeAttribute('data-pv-c'); e.removeAttribute('data-pv-f');
    }));
    eng.untag();

    /* 3. open shadow roots */
    if (cfg.shadowDom) copyShadow(doc.documentElement, clone, ctx);
    closeClone();

    /* 4. remove what must not be in the copy */
    clone.querySelectorAll('script, noscript, base, link[rel="preload"], link[rel="modulepreload"], link[rel="prefetch"], meta[http-equiv="Content-Security-Policy"]').forEach(e => e.remove());
    clone.querySelectorAll('[data-pagefossil-ui], textarea[name="g-recaptcha-response"], textarea[name="h-captcha-response"], [id^="oda-chat"]').forEach(e => e.remove());

    /* 5. copy what the person typed / selected */
    clone.querySelectorAll('[data-pv-i]').forEach(el => {
      const live = liveInputs[+el.getAttribute('data-pv-i')];
      el.removeAttribute('data-pv-i');
      if (!live) return;
      const type = (live.type || '').toLowerCase();
      if (type === 'password') { el.removeAttribute('value'); return; }
      if (type === 'file' || redact) return;
      if (el.tagName === 'SELECT') {
        [...el.options].forEach((o, j) => (live.options[j] && live.options[j].selected) ? o.setAttribute('selected', '') : o.removeAttribute('selected'));
      } else if (el.tagName === 'TEXTAREA') {
        el.textContent = live.value;
      } else if (type === 'checkbox' || type === 'radio') {
        if (live.checked) el.setAttribute('checked', ''); else el.removeAttribute('checked');
      } else {
        el.setAttribute('value', live.value);
      }
    });

    /* 6. absolute URLs, so everything still resolves from a file on your disk */
    const A = u => abs(u, baseUrl);
    clone.querySelectorAll('[href]').forEach(e => {
      const h = e.getAttribute('href');
      if (h && h.charAt(0) !== '#' && !/^(javascript|mailto|tel|data):/i.test(h)) e.setAttribute('href', A(h));
    });
    clone.querySelectorAll('[poster], video[src], audio[src], source[src], form[action]').forEach(e => {
      ['poster', 'src', 'action'].forEach(a => { if (e.hasAttribute(a) && !/^(data|blob|javascript):/i.test(e.getAttribute(a))) e.setAttribute(a, A(e.getAttribute(a))); });
    });
    clone.querySelectorAll('source[srcset]').forEach(e => e.setAttribute('srcset', e.getAttribute('srcset').split(',').map(p => {
      const parts = p.trim().split(/\s+/); return [A(parts[0])].concat(parts.slice(1)).join(' ');
    }).join(', ')));
    clone.querySelectorAll('[style*="url("]').forEach(e => e.setAttribute('style', fixUrls(e.getAttribute('style'), baseUrl)));

    /* 7. images: use what the browser actually picked (currentSrc), then embed */
    const imgEls = [...clone.querySelectorAll('img[data-pv-g]')];
    ctx.stats.images += imgEls.length;
    if (depth === 0) ctx.progress(0.62, 'Embedding images');
    await pool(imgEls, 6, async el => {
      const live = liveImgs[+el.getAttribute('data-pv-g')];
      el.removeAttribute('data-pv-g');
      let u = (live && (live.currentSrc || live.getAttribute('src'))) || el.getAttribute('src') || el.getAttribute('data-src') || '';
      if (!u) return;
      if (u.indexOf('data:') !== 0) u = A(u);
      el.setAttribute('src', u);
      el.removeAttribute('srcset'); el.removeAttribute('sizes'); el.removeAttribute('loading');
      if (el.parentElement && el.parentElement.tagName === 'PICTURE') el.parentElement.querySelectorAll('source').forEach(s => s.remove());
      if (cfg.inlineImages && u.indexOf('data:') !== 0) {
        const d = await ctx.fetchData(u);
        if (d) { el.setAttribute('src', d); ctx.stats.imagesInlined++; }
      }
    });

    /* 8. <canvas> -> <img> (charts, signatures, maps) */
    clone.querySelectorAll('canvas[data-pv-c]').forEach(cc => {
      const lc = liveCanvas[+cc.getAttribute('data-pv-c')];
      cc.removeAttribute('data-pv-c');
      if (!lc) return;
      try {
        const img = cc.ownerDocument.createElement('img');
        img.src = lc.toDataURL('image/png');
        ['id', 'class', 'style', 'width', 'height', 'title', 'role', 'aria-label'].forEach(a => { if (cc.hasAttribute(a)) img.setAttribute(a, cc.getAttribute(a)); });
        if (!img.hasAttribute('width')) img.setAttribute('width', lc.width);
        if (!img.hasAttribute('height')) img.setAttribute('height', lc.height);
        cc.replaceWith(img);
        ctx.stats.canvases++;
      } catch (e) { /* tainted canvas: leave it empty */ }
    });

    /* 9. iframes: same-origin ones are captured recursively as srcdoc */
    const frameEls = [...clone.querySelectorAll('iframe[data-pv-f]')];
    let fi = 0;
    for (const fe of frameEls) {
      const lf = liveFrames[+fe.getAttribute('data-pv-f')];
      fe.removeAttribute('data-pv-f');
      const src = fe.getAttribute('src') || '';
      let ok = false;
      if (cfg.includeIframes && depth < 2 && lf) {
        try {
          const d = lf.contentDocument, w = lf.contentWindow;
          if (d && d.documentElement && d.body && w) {
            const fbase = src && !/^(about:|javascript:|data:)/i.test(src) ? A(src) : baseUrl;
            ctx.log('Capturing iframe ' + (++fi) + (src ? ' (' + src.slice(0, 60) + ')' : ''));
            fe.setAttribute('srcdoc', await processDocument(d, w, ctx, depth + 1, 'iframe ' + fi, fbase));
            fe.removeAttribute('src'); fe.removeAttribute('sandbox');
            ctx.stats.iframes++; ok = true;
          }
        } catch (e) { if (String(e && e.message) === 'cancelled') throw e; }
      }
      if (!ok) {
        if (src && !/^(about:|javascript:|data:)/i.test(src)) {
          fe.setAttribute('src', A(src));
          ctx.stats.iframesSkipped++;
          ctx.warn('Cross-origin iframe not captured: ' + A(src).slice(0, 80) + ' (run PageFossil inside that frame to capture it)');
        }
      }
    }

    /* 10. CSS, with fonts embedded */
    if (depth === 0) ctx.progress(0.8, 'Inlining styles');
    const cssInfo = await collectCss(doc, baseUrl, ctx);
    const css = await inlineCssAssets(cssInfo.css, ctx);
    clone.querySelectorAll('style, link[rel="stylesheet"]').forEach(e => e.remove());

    /* 11. assemble */
    const cd = clone.ownerDocument;
    let head = clone.querySelector('head');
    if (!head) { head = cd.createElement('head'); clone.insertBefore(head, clone.firstChild); }
    const meta = cd.createElement('meta'); meta.setAttribute('charset', 'utf-8');
    const baseEl = cd.createElement('base'); baseEl.setAttribute('href', baseUrl);
    const style = cd.createElement('style'); style.textContent = css;
    head.insertBefore(baseEl, head.firstChild);
    head.insertBefore(meta, head.firstChild);
    cssInfo.extra.forEach(h => { const l = cd.createElement('link'); l.setAttribute('rel', 'stylesheet'); l.setAttribute('href', h); head.appendChild(l); });
    head.appendChild(style);

    const optsScript = cd.createElement('script');
    optsScript.textContent = 'window.__DD_OPTS=' + jsonForScript(eng.optsMap) + ';window.__DD_STYLE=' + jsonForScript(eng.menuStyles) + ';window.__DD_TOGGLES=' + jsonForScript(eng.toggles) + ';window.__DD_HIERARCHY=' + jsonForScript(eng.hierarchy) + ';window.__PF_RECURSIVE=' + jsonForScript(eng.recursive ? eng.recursive.scopes : []) + ';';
    const behavior = cd.createElement('script');
    behavior.textContent = '(' + behaviorFn.toString() + ')();';
    const body = clone.querySelector('body') || clone;
    body.appendChild(optsScript);
    body.appendChild(behavior);

    let doctype = '';
    try { if (doc.doctype) doctype = new win.XMLSerializer().serializeToString(doc.doctype) + '\n'; } catch (e) {}
    const banner = '<!-- Saved with PageFossil v' + VERSION + ' from ' + baseUrl.replace(/--/g, '-') + ' on ' + new Date().toISOString() + ' -->\n';
    return doctype + banner + clone.outerHTML;
  }

  // Capture one document (the page, or a same-origin iframe) and return its HTML.
  async function processDocument(doc, win, ctx, depth, frameName, baseUrl) {
    const isMain = depth === 0;
    const eng = createEngine(doc, win, ctx, isMain);
    const cfg = ctx.cfg;
    if (!baseUrl) baseUrl = /^(about|data|blob):/i.test(doc.baseURI || '') ? (ctx.pageUrl || '') : doc.baseURI;

    if (isMain) ctx.progress(0.02, 'Preparing');
    await eng.prepare();
    await eng.captureDropdowns(0.05, 0.40);
    if (cfg.recursiveForms && !eng.savedOptions) {
      if(isMain) ctx.progress(0.40,'Exploring dependent fields');
      const report = await exploreForms(doc,win,ctx,eng,frameName);
      ctx.recursive.push(report);
    }
    if (cfg.recordToggles && !eng.savedOptions) await eng.recordToggles(0.40, 0.58); else ctx.log('Menu recording is off');

    // Even if the site ignores synthetic Escape/blur, the clone is cleaned independently.
    await eng.closeAll();
    const fields = extractSchema(doc, eng.optsMap, frameName, cfg.redactValues, eng.captureInfo);
    fields.filter(f => f.type === 'dropdown' && !f.optionsCaptured).forEach(f => {
      ctx.stats.dropdownsEmpty++;
      ctx.warn('No options captured for "' + (f.label || f.id || 'unnamed dropdown') + '" (disabled, depends on another field, or loads as you type)');
    });
    ctx.fields.push.apply(ctx.fields, fields);
    const om = eng.optsMap;
    ctx.stats.dropdowns += eng.allIds.length;
    Object.keys(om).forEach(k => { ctx.stats.options += om[k].length; });
    ctx.stats.toggles += eng.toggles.length;

    try {
      return await buildSnapshot(doc, win, ctx, eng, depth, baseUrl);
    } finally {
      eng.dispose();
    }
  }


  /* ------------------------------------------------------------------ *
   * BEHAVIOUR: this function is stringified and embedded in every saved
   * file, so it must not reference anything outside itself.
   * It makes the dropdowns, menus and popups work again without the
   * original site's JavaScript.
   * ------------------------------------------------------------------ */
  const behaviorFn = function () {
    'use strict';
    var OPTS = window.__DD_OPTS || {}, HIER = window.__DD_HIERARCHY || {}, STYLES = window.__DD_STYLE || {}, pop = null, cur = null, hi = -1, menuPath = [], settingValue = false, previousControls = null;
    document.addEventListener('submit', function (e) { e.preventDefault(); });
    document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href="#"]'); if (a) e.preventDefault(); });

    /* ---------- custom dropdowns: one list open at a time ---------- */
    function close() { if (pop) {
      if(cur){cur.setAttribute('aria-expanded','false');cur.removeAttribute('aria-activedescendant');if(previousControls===null)cur.removeAttribute('aria-controls');else cur.setAttribute('aria-controls',previousControls);}
      pop.remove(); pop = null; cur = null; hi = -1; menuPath = []; previousControls=null;
    } }
    function currentText(el) { return el.tagName === 'INPUT' ? el.value : (el.textContent || '').trim(); }

    function setValue(el, v, path) {
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        el.value = v; el.setAttribute('value', v);
      } else { el.textContent = v; }
      var ctl = el.closest('[class*="control"]');
      if (ctl) {                                               // react-select style "selected value" display
        var ph = ctl.querySelector('[class*="placeholder"]'); if (ph) ph.style.display = 'none';
        var sv = ctl.querySelector('[class*="single-value"]');
        if (!sv) {
          sv = document.createElement('div'); sv.className = 'select__single-value';
          sv.style.cssText = 'grid-area:1/1/2/3;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
          var host = (ph && ph.parentNode) || el.parentNode; host.insertBefore(sv, host.firstChild);
        }
        sv.textContent = v; sv.style.display = '';
      }
      settingValue=true; try { el.dispatchEvent(new Event('input', { bubbles: true })); } finally { settingValue=false; }
      el.dispatchEvent(new CustomEvent('pf-choice', { bubbles: true, detail: { value: v, path: path || [v] } }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function items() { return pop ? [].slice.call(pop.querySelectorAll('[data-dd-opt]')) : []; }
    function paintHi() {
      items().forEach(function (d, i) { d.style.background = i === hi ? '#e8f0fe' : (d.getAttribute('data-sel') ? '#f3f6fb' : ''); });
      var it = items()[hi]; if(it&&pop){var a=it.getBoundingClientRect(),b=pop.getBoundingClientRect();if(a.top<b.top)pop.scrollTop-=b.top-a.top;else if(a.bottom>b.bottom)pop.scrollTop+=a.bottom-b.bottom;}
    }

    function render(el, filter) {
      var id = el.getAttribute('data-ddid'), tree = HIER[id], all = OPTS[id] || [], f = (filter || '').toLowerCase();
      var node = tree && tree.nodes.find(function(n){ return JSON.stringify(n.path) === JSON.stringify(menuPath); });
      var entries = node ? node.options : all.map(function(o){return {label:o,expandable:false,disabled:false};});
      var list = f ? entries.filter(function(o){return o.label.toLowerCase().indexOf(f)>-1;}) : entries;
      pop.innerHTML = ''; hi = -1;
      if(menuPath.length){var back=document.createElement('div');back.textContent='‹ Back';back.setAttribute('data-dd-back','');back.style.cssText='padding:8px 12px;cursor:pointer;font-weight:bold;border-bottom:1px solid #ddd';pop.appendChild(back);}
      if (!list.length) {
        var n = document.createElement('div');
        n.textContent = all.length ? 'No matches' : 'No options captured (type-ahead / loads from server)';
        n.style.cssText = 'padding:8px 12px;color:#777'; pop.appendChild(n); return;
      }
      var now = currentText(el);
      list.forEach(function (entry) {
        var o=entry.label; var d = document.createElement('div'); d.setAttribute('role','option'); d.setAttribute('aria-selected',String(o===now)); d.textContent = o + (entry.expandable ? '  ›' : ''); d.setAttribute('data-dd-opt', ''); d.setAttribute('data-dd-label',o); if(entry.expandable)d.setAttribute('data-dd-expand',''); if(entry.disabled)d.setAttribute('aria-disabled','true');
        if (o === now) d.setAttribute('data-sel', '1');
        d.style.cssText = 'padding:8px 12px;cursor:pointer;' + (entry.disabled?'opacity:.5;cursor:not-allowed;':'') + (o === now ? 'background:#f3f6fb;' : '');
        Object.assign(d.style,(STYLES[id]||{}).row||{});
        d.onmouseenter = function () { hi = items().indexOf(d); paintHi(); };
        pop.appendChild(d);
      });
    }

    function disabled(el){return el.disabled||el.getAttribute('aria-disabled')==='true'||!!el.closest('fieldset[disabled],[aria-disabled="true"]');}
    function positionPopup(){
      if(!pop||!cur)return;
      if(!cur.isConnected){close();return;}
      var host=cur.closest('[data-ddwrap]')||cur,r=host.getBoundingClientRect(), style=STYLES[cur.getAttribute('data-ddid')]||{};
      var below=window.innerHeight-r.bottom-4,above=r.top-4,up=below<Math.min(style.height||280,140)&&above>below;
      pop.style.width=Math.max(0,Math.min(window.innerWidth-8,r.width||220))+'px';
      pop.style.left=Math.max(4,Math.min(r.left,window.innerWidth-pop.offsetWidth-4))+'px';
      pop.style.maxHeight=Math.max(32,Math.min(style.height||280,up?above:below))+'px';
      pop.style.top=up?Math.max(4,r.top-pop.offsetHeight-2)+'px':(r.bottom+2)+'px';
    }
    function open(el, showAll) {
      close(); if(disabled(el))return;
      cur = el; pop = document.createElement('div'); pop.className = 'dd-popup'; pop.id='pf-active-dropdown';pop.setAttribute('role','listbox');
      previousControls=el.getAttribute('aria-controls');el.setAttribute('aria-controls',pop.id);el.setAttribute('aria-expanded','true');
      pop.style.cssText = 'position:fixed;z-index:2147483000;background:#fff;color:#222;border:1px solid #bbb;border-radius:4px;' +
        'box-shadow:0 4px 14px rgba(0,0,0,.25);max-height:280px;overflow:auto;overscroll-behavior:contain;font:14px/1.3 sans-serif;box-sizing:border-box;';
      Object.assign(pop.style,(STYLES[el.getAttribute('data-ddid')]||{}).menu||{});
      if(pop.style.backgroundColor==='rgba(0, 0, 0, 0)'||pop.style.backgroundColor==='transparent')pop.style.backgroundColor='#fff';
      document.body.appendChild(pop); render(el, showAll ? '' : currentText(el));positionPopup();
    }
    window.addEventListener('resize',positionPopup);
    document.addEventListener('scroll',function(e){if(pop&&!pop.contains(e.target))positionPopup();},true);

    function targetFor(t) {
      var w = t.closest('[data-ddwrap]');
      if (w) return w.querySelector('[data-ddid]') || document.querySelector('[data-ddid="' + w.getAttribute('data-ddwrap') + '"]');
      return t.closest('[data-ddid]');
    }

    function pickOption(opt){
      if(!cur||opt.getAttribute('aria-disabled')==='true')return;
      var label=opt.getAttribute('data-dd-label')||opt.textContent;
      if(opt.hasAttribute('data-dd-expand')){menuPath.push(label);render(cur,'');positionPopup();return;}
      var el=cur,path=menuPath.concat([label]);close();setValue(el,label,path);close();
    }
    document.addEventListener('click', function (e) {
      if(e.target.closest('[data-dd-back]')&&cur){menuPath.pop();render(cur,'');positionPopup();return;}
      var opt = e.target.closest('[data-dd-opt]');
      if (opt && cur) { pickOption(opt); return; }
      if (e.target.closest('.dd-popup')) return;
      var el = targetFor(e.target);
      if (el) { if(disabled(el)){close();return;} if (cur === el) { if(e.target!==el || el.tagName!=='INPUT') close(); } else open(el, true); return; }
      close();
    }, true);
    document.addEventListener('input', function (e) {
      var el = e.target.closest && e.target.closest('[data-ddid]');
      if (settingValue || !el || el.tagName !== 'INPUT' || disabled(el)) return;
      if (cur !== el) open(el, false); else {render(el, el.value);positionPopup();}
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.key==='Tab') { close(); return; }
      if ((!pop || !cur) && (e.key==='ArrowDown'||e.key==='ArrowUp')) {var el=targetFor(e.target);if(el&&!disabled(el)){e.preventDefault();open(el,true);}}
      if (!pop || !cur) return;
      var list = items();
      if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(list.length - 1, hi + 1); paintHi(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); paintHi(); }
      else if (e.key === 'Enter') {
        var pick = list[hi >= 0 ? hi : 0];
        if (pick) { e.preventDefault(); pickOption(pick); }
      }
    });

    /* ---------- captured conditional form states ---------- */
    var GRAPHS=window.__PF_RECURSIVE||[], activeStates={};
    GRAPHS.forEach(function(g){var n=g.nodes[0];if(n){Object.keys(n.opts||{}).forEach(function(id){OPTS[id]=n.opts[id];});Object.keys(n.hierarchy||{}).forEach(function(id){HIER[id]=n.hierarchy[id];});}});
    function same(a,b){return JSON.stringify(a)===JSON.stringify(b);}
    function scopeFor(el){return el.closest&&el.closest('[data-pf-scope]');}
    function byKey(scope,key){return [].slice.call(scope.querySelectorAll('[data-pf-key]')).find(function(e){return e.getAttribute('data-pf-key')===key;});}
    function copyValue(el){if(el.type==='radio'||el.type==='checkbox')return el.checked;if(el.tagName==='SELECT'&&el.multiple)return [].slice.call(el.selectedOptions).map(function(o){return o.value;});return el.value;}
    function applyValue(el,v){if(el.type==='file'||el.type==='password')return;if(el.type==='radio'||el.type==='checkbox')el.checked=v;else if(el.tagName==='SELECT'&&el.multiple)[].slice.call(el.options).forEach(function(o){o.selected=v.indexOf(o.value)!==-1;});else if('value' in el&&v!==undefined)el.value=v;}
    function meta(f){return JSON.stringify([f.type,f.disabled,f.required,f.options,f.optionValues]);}
    function announce(scope,msg){var n=scope.querySelector('[data-pf-replay-status]');if(!n){n=document.createElement('div');n.setAttribute('data-pf-replay-status','');n.setAttribute('role','status');n.style.cssText='padding:8px;color:#765400;font:13px sans-serif';scope.prepend(n);}n.textContent=msg;}
    function graphChange(el,value,path){
      var scope=scopeFor(el),key=el.getAttribute('data-pf-key');if(!scope||!key)return;
      var sid=scope.getAttribute('data-pf-scope'), graph=GRAPHS.find(function(g){return g.id===sid;});if(!graph||!graph.nodes.length)return;
      var current=graph.nodes[activeStates[sid]||0], base=current, edge=null;
      function matching(n){return n.edges.find(function(e){return e.key===key&&same(e.value,value)&&(!path||!e.path||same(e.path,path));});}
      edge=matching(current);
      // When an ancestor choice changes, return to the nearest captured ancestor, then follow its corresponding edge.
      if(!edge){for(var i=current.path.length-1;i>=0;i--){var prefix=current.path.slice(0,i);var prior=graph.nodes.find(function(n){return same(n.path,prefix);});if(prior&&(edge=matching(prior))){base=prior;break;}}}
      // A selection already represented by an ancestor state can restore that state (including initial placeholders).
      var dest=edge&&edge.target!==null?graph.nodes[edge.target]:null, applyChoiceAfter=false;
      if(edge&&edge.status==='no-observed-dependency'&&base!==current){dest=base;applyChoiceAfter=true;}
      if(!edge){for(var j=current.path.length-1;j>=0;j--){var p=current.path.slice(0,j);var n=graph.nodes.find(function(x){return same(x.path,p);});var f=n&&n.fields.find(function(x){return x.key===key;});if(f&&same(f.selected,value)){dest=n;break;}}}
      if(!dest){if(edge&&edge.status==='no-observed-dependency')return;if(edge&&edge.status!=='captured')announce(scope,'This branch was not fully captured ('+edge.status+').');else if(!edge&&current.path.some(function(c){return c.key===key;}))announce(scope,'No captured state for this selection.');return;}
      if(dest===current)return;
      close();
      var oldByKey={}, priorFields={}, nextFields={};current.fields.forEach(function(f){priorFields[f.key]=f;});dest.fields.forEach(function(f){nextFields[f.key]=f;});
      [].slice.call(scope.querySelectorAll('[data-pf-key]')).forEach(function(e){oldByKey[e.getAttribute('data-pf-key')]=e;});
      var changed={};current.path.concat(dest.path).forEach(function(c){var a=current.path.find(function(x){return x.key===c.key;}),b=dest.path.find(function(x){return x.key===c.key;});if(!same(a,b))changed[c.key]=true;});changed[key]=true;
      var template=document.createElement('template');template.innerHTML=dest.html;
      [].slice.call(template.content.querySelectorAll('[data-pf-key]')).forEach(function(e){var k=e.getAttribute('data-pf-key'),old=oldByKey[k],prev=priorFields[k],next=nextFields[k];if(!next)return;if(next.type==='dropdown'&&next.selected!==undefined&&e.tagName==='INPUT'&&(changed[k]||!old||!prev||meta(prev)!==meta(next))){e.value=next.selected;}if(!old||!prev||changed[k]||meta(prev)!==meta(next))return;
        if(old.type==='file'){e.replaceWith(old);return;}
        if(next.type==='dropdown'){var oldCtl=old.closest('[class*="control"]'),newCtl=e.closest('[class*="control"]');if(oldCtl&&newCtl){var ov=oldCtl.querySelector('[class*="single-value"],[class*="singleValue"]'),nv=newCtl.querySelector('[class*="single-value"],[class*="singleValue"]');if(ov){if(nv)nv.replaceWith(ov.cloneNode(true));else e.parentNode.insertBefore(ov.cloneNode(true),e);var ph=newCtl.querySelector('[class*="placeholder"]');if(ph)ph.style.display='none';}}}
        applyValue(e,copyValue(old));
      });
      Object.keys(dest.opts||{}).forEach(function(id){OPTS[id]=dest.opts[id];delete HIER[id];});Object.keys(dest.hierarchy||{}).forEach(function(id){HIER[id]=dest.hierarchy[id];});
      scope.replaceChildren(template.content);activeStates[sid]=dest.id;
      if(applyChoiceAfter){var picked=byKey(scope,key);if(picked){if(picked.hasAttribute('data-ddid')){if('value' in picked)picked.value=value;else picked.textContent=value;var ctl=picked.closest('[class*="control"]');var sv=ctl&&ctl.querySelector('[class*="single-value"]');if(sv)sv.textContent=value;}else if(picked.tagName==='SELECT'&&picked.multiple){var vs=copyValue(picked);applyValue(picked,vs.indexOf(value)>=0?vs.filter(function(v){return v!==value;}):vs.concat([value]));}else applyValue(picked,value);}}
    }
    document.addEventListener('pf-choice',function(e){if(e.target.hasAttribute('data-pf-key'))graphChange(e.target,e.detail.value,e.detail.path);});
    document.addEventListener('change',function(e){var el=e.target;if(!el.hasAttribute||!el.hasAttribute('data-pf-key')||el.hasAttribute('data-ddid'))return;if(el.tagName==='SELECT'&&el.multiple){var scope=scopeFor(el),g=scope&&GRAPHS.find(function(x){return x.id===scope.getAttribute('data-pf-scope');});var state=g&&g.nodes[activeStates[g.id]||0],f=state&&state.fields.find(function(x){return x.key===el.getAttribute('data-pf-key');});var before=f&&f.selected||[],after=copyValue(el);var diff=before.concat(after).filter(function(v){return before.indexOf(v)===-1||after.indexOf(v)===-1;});if(diff.length===1)graphChange(el,diff[0]);else if(diff.length>1)announce(scope,'Multiple selection changes: this combination may not have been captured.');}else if(el.tagName==='SELECT'||el.type==='radio'||el.type==='checkbox')graphChange(el,copyValue(el));});

    /* ---------- recorded menus: language switchers, hover menus, FAQ buttons ---------- */
    var TOG = window.__DD_TOGGLES || [], openT = null;
    function byM(id) { return document.querySelector('[data-ddm="' + id + '"]'); }
    function setTog(t, on) {
      t.changes.forEach(function (c) {
        var el = byM(c.el); if (!el) return;
        var v = on ? c.open : c.closed;
        if (v === null) el.removeAttribute(c.attr); else el.setAttribute(c.attr, v);
      });
      (t.added || []).forEach(function (a) {
        var ex = document.querySelector('[data-ddadd="' + a.id + '"]');
        if (on && !ex) {
          var p = byM(a.parent); if (!p) return;
          var w = document.createElement('div'); w.innerHTML = a.html;
          var n = w.firstElementChild; if (!n) return;
          n.setAttribute('data-ddadd', a.id); p.appendChild(n);
        } else if (!on && ex) ex.remove();
      });
      openT = on ? t : (openT === t ? null : openT);
    }
    function within(t, node) {
      var tr = byM(t.trig); if (tr && tr.contains(node)) return true;
      if (node.closest && node.closest('[data-ddadd]')) return true;
      return t.changes.some(function (c) { var el = byM(c.el); return el && el.contains(node); });
    }
    document.addEventListener('click', function (e) {
      if(e.target.closest('[data-ddwrap],[data-ddid],.dd-popup')) {if(openT&&openT.mode==='click')setTog(openT,false);return;}
      var hit = null;
      TOG.forEach(function (t) { if (!hit && t.mode === 'click') { var tr = byM(t.trig); if (tr && tr.contains(e.target)) hit = t; } });
      if (hit) {
        e.preventDefault();
        if (openT === hit) setTog(hit, false); else { if (openT) setTog(openT, false); setTog(hit, true); }
        return;
      }
      if (openT && openT.mode === 'click' && !within(openT, e.target)) setTog(openT, false);
    }, true);
    document.addEventListener('mouseover', function (e) {
      TOG.forEach(function (t) {
        if (t.mode !== 'hover' || openT === t) return;
        var tr = byM(t.trig);
        if (tr && tr.contains(e.target)) { if (openT) setTog(openT, false); setTog(t, true); }
      });
    });
    document.addEventListener('mouseout', function (e) {
      var t = openT; if (!t || t.mode !== 'hover') return;
      var to = e.relatedTarget; if (!to || !within(t, to)) setTog(t, false);
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openT) setTog(openT, false); });

    /* ---------- popups & banners: make "Not now", "Close", "x" work without the site's JS ---------- */
    var DISMISS = /^(not now|no,? thanks?|no thank you|maybe later|later|close|dismiss|cancel|skip|got it|\u00d7|x|\u2715|\u2716|\u2717)$/i;
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button, a, [role="button"]'); if (!b) return;
      var label = ((b.textContent || '').trim() || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
      if (!DISMISS.test(label)) return;
      var n = b.parentElement, rootEl = null;
      while (n && n !== document.body && n !== document.documentElement) {
        if (getComputedStyle(n).position === 'fixed') rootEl = n;
        n = n.parentElement;
      }
      var dlg = b.closest('[role="dialog"], [aria-modal="true"], [class*="modal"], [class*="popup"], [class*="overlay"], [class*="banner"]');
      var target = rootEl || dlg; if (!target) return;
      if (rootEl && !dlg && !(parseInt(getComputedStyle(rootEl).zIndex, 10) >= 100)) return;
      e.preventDefault(); target.style.display = 'none';
      [].forEach.call(document.querySelectorAll('[class*="backdrop"], [class*="overlay"]'), function (x) {
        if (getComputedStyle(x).position === 'fixed') x.style.display = 'none';
      });
      document.documentElement.style.overflow = ''; document.body.style.overflow = '';
      document.body.className = (document.body.className || '').replace(/\bmodal-open\b/g, '');
    }, true);
  };


  /* ------------------------------------------------------------------ *
   * PANEL: the floating control panel. It lives in a closed-off Shadow DOM
   * so the page's CSS cannot break it and it cannot break the page, and it
   * is never part of the saved copy.
   * ------------------------------------------------------------------ */
  const LOGO_SVG = '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#2a55f5"/>' +
    '<path d="M16 16a1.5 1.5 0 0 1 3 0a3.5 3.5 0 0 1-7 0a5.5 5.5 0 0 1 11 0a7.5 7.5 0 0 1-15 0" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' +
    '<circle cx="23.2" cy="9.2" r="1.7" fill="#f5b93a"/></svg>';

  const PANEL_CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '[hidden]{display:none!important}',
    '.card{width:344px;max-width:calc(100vw - 24px);background:#eef2f5;color:#0e1b2c;border:1px solid #c9d3dd;border-radius:14px;',
    'box-shadow:0 18px 50px rgba(14,27,44,.35),0 2px 6px rgba(14,27,44,.2);font:13px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden;display:flex;flex-direction:column;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px)}',
    'header{display:flex;align-items:center;gap:10px;padding:6px 10px;background:#fff;flex-shrink:0;border-bottom:1px solid #c9d3dd}',
    '.brand{display:flex;flex-direction:column;line-height:1.15;flex:1;min-width:0}',
    '.brand b{font:700 15px/1.1 Georgia,"Iowan Old Style",Palatino,serif;letter-spacing:.2px}',
    '.brand small{color:#5a6b80;font-size:11px}',
    '.ib{all:unset;cursor:pointer;width:26px;height:26px;border-radius:7px;display:grid;place-items:center;color:#5a6b80;font-size:16px}',
    '.ib:hover{background:#e3e9ef;color:#0e1b2c}',
    '.ib:focus-visible,button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #2a55f5;outline-offset:2px}',
    'section{padding:12px;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}',
    '#view-done{padding:8px}',
    '.lead{margin:0 0 12px;color:#33445a}',
    '.opts{display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;margin:0 0 12px}',
    '.opts label{display:flex;align-items:flex-start;gap:6px;cursor:pointer;font-size:12.5px}',
    '.opts input{margin:2px 0 0;accent-color:#2a55f5}',
    '.row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 12px;font-size:12.5px}',
    'select{font:inherit;padding:5px 8px;border:1px solid #c9d3dd;border-radius:7px;background:#fff;color:#0e1b2c;max-width:210px}',
    'button.primary{all:unset;box-sizing:border-box;display:block;width:100%;text-align:center;cursor:pointer;background:#2a55f5;color:#fff;font:600 14px/1 system-ui,sans-serif;padding:12px 14px;border-radius:10px}',
    'button.primary:hover{background:#1f45d6}',
    'button.sec{all:unset;box-sizing:border-box;cursor:pointer;text-align:center;font:600 12.5px/1 system-ui,sans-serif;padding:9px 10px;border-radius:8px;border:1px solid #b8c4d0;background:#fff;color:#0e1b2c}',
    'button.sec:hover{background:#e3e9ef}',
    '.hint{margin:10px 0 0;color:#5a6b80;font-size:11.5px}',
    '.bar{height:8px;background:#d8e0e8;border-radius:99px;overflow:hidden}',
    '.bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#2a55f5,#f5b93a);border-radius:99px;transition:width .25s ease}',
    '#phase{margin:8px 0 6px;font-weight:600}',
    '#log{list-style:none;margin:0 0 12px;padding:8px 10px;background:#fff;border:1px solid #c9d3dd;border-radius:8px;max-height:112px;overflow:auto;font:11.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#33445a}',
    '#log li{white-space:pre-wrap;word-break:break-word}',
    '.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:0 0 8px}',
    '.stat{background:#fff;border:1px solid #c9d3dd;border-radius:9px;padding:4px 6px;min-width:0}',
    '.stat b{display:block;font:700 15px/1.2 system-ui,sans-serif}',
    '.stat span{display:block;color:#5a6b80;font-size:10.5px;line-height:1.1;overflow-wrap:anywhere}',
    '.warn{margin:0 0 12px;padding:8px 10px;border-radius:8px;background:#fff6e0;border:1px solid #f0d28a;color:#6b4e00;font-size:12px}',
    '.warn ul{margin:4px 0 0;padding-left:16px}',
    '.btns{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}',
    '.ok{color:#17784c;font-weight:600;margin:0 0 10px}',
    '.pill{all:unset;cursor:pointer;display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #c9d3dd;border-radius:99px;padding:6px 14px 6px 6px;box-shadow:0 8px 24px rgba(14,27,44,.3);font:600 13px/1 system-ui,sans-serif;color:#0e1b2c}',
    '#review-list{list-style:none;margin:0 0 12px;padding:6px 10px;background:#fff;border:1px solid #c9d3dd;border-radius:8px;max-height:196px;overflow:auto}',
    '#review-list label{display:flex;align-items:center;gap:8px;padding:5px 0;cursor:pointer;font-size:12.5px}',
    '#review-list input{margin:0;accent-color:#2a55f5}',
    '#review-list em{margin-left:auto;font-style:normal;font-size:11px;color:#8a5a00;background:#fff1d4;border-radius:99px;padding:1px 8px;white-space:nowrap}',
    '#review-list em.soft{color:#4a5b70;background:#e9eef3}',
    '.act{margin:0 0 12px;padding:8px 10px;border-radius:8px;background:#e8f0fe;border:1px solid #bfd0fb;color:#1b3a9a;font-size:12px}',
    '.act ul{margin:5px 0 0;padding-left:16px;font:11.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#23408f;word-break:break-all}',
    'details.compact{margin:0 0 4px;border:1px solid #c9d3dd;border-radius:8px;background:#fff;font-size:11.5px;overflow:hidden}',
    'details.compact summary{padding:5px 8px;cursor:pointer;font-weight:600;overflow-wrap:anywhere}',
    'details.compact .warn,details.compact .act{margin:0;border:0;border-top:1px solid #d9e2ec;border-radius:0;max-height:116px;overflow:auto;overflow-wrap:anywhere;padding:6px 8px}',
    '#view-done .ok{margin:0 0 7px;font-size:12px}',
    '#view-done .btns{gap:5px;margin-top:5px}',
    '#view-done button.primary{padding:9px 8px;font-size:12.5px}',
    '#view-done button.sec{padding:7px 5px;font-size:11.5px;line-height:1.15}',
    '#view-done .hint{margin:4px 0 0;font-size:10.5px}',
    '#view-done #warning-details summary{background:#fff6e0;color:#6b4e00}',
    '@media (max-width:360px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media (prefers-reduced-motion:reduce){.bar i{transition:none}}',
  ].join('');

  const PANEL_HTML =
    '<div class="card" id="card">' +
      '<header>' + LOGO_SVG +
        '<div class="brand"><b>PageFossil</b><small>v' + VERSION + ' &middot; Offline page capture</small></div>' +
        '<button class="ib" id="min" title="Minimize" aria-label="Minimize">&#8211;</button>' +
        '<button class="ib" id="x" title="Close" aria-label="Close">&#215;</button>' +
      '</header>' +

      '<section id="view-idle">' +
        '<p class="lead">Open any collapsed sections first, then capture. Quick mode prioritizes all exposed lists, samples large dependency paths, and reports unverified coverage. Use Balanced or Extended for deeper capture.</p>' +
        '<div class="opts">' +
          '<label><input type="checkbox" id="o-menus"> Record menus &amp; toggles</label>' +
          '<label><input type="checkbox" id="o-iframes"> Include iframes</label>' +
          '<label><input type="checkbox" id="o-images"> Embed images</label>' +
          '<label><input type="checkbox" id="o-fonts"> Embed fonts</label>' +
          '<label title="Explore selections and conditional fields; potentially slow. Read-only network guard for selection changes."><input type="checkbox" id="o-recursive"> Deep form exploration</label>' +
          '<label title="Re-scan unchanged custom lists instead of reusing their captured options; slower, useful for hidden dependencies."><input type="checkbox" id="o-verify"> Verify all lists (slower)</label>' +
          '<label title="Explore combinations of independent choices as well; may grow exponentially."><input type="checkbox" id="o-combinations"> Explore combinations (very slow)</label>' +
          '<label title="Allow page POST requests during deep exploration (may write data). Only enable on trusted forms."><input type="checkbox" id="o-branchpost"> Allow POST in deep mode</label>' +
          '<label title="Types a-z into empty type-ahead dropdowns. Slow."><input type="checkbox" id="o-typeahead"> Probe type-ahead (slow)</label>' +
          '<label title="Do not copy what you typed into the form"><input type="checkbox" id="o-redact"> Redact my answers</label>' +
          '<label title="Before clicking, you tick which menus PageFossil may open"><input type="checkbox" id="o-review"> Review menus first</label>' +
          '<label title="Answer confirm / alert / prompt with no and stop pop-up windows while clicking"><input type="checkbox" id="o-dialogs"> Block dialogs</label>' +
        '</div>' +
        '<label class="row">Time budget <select id="o-budget"><option value="quick">Quick (90 sec)</option><option value="balanced">Balanced (4 min)</option><option value="extended">Extended (10 min)</option><option value="custom" hidden>Configured</option></select></label>' +
        '<label class="row">Output <select id="o-output"><option value="zip">ZIP: page + JSON + CSV</option><option value="html">Single HTML file</option></select></label>' +
        '<label class="row" title="The page\'s own code runs when PageFossil clicks. This limits what it can send.">While clicking <select id="o-net"><option value="writes">Block write requests</option><option value="strict">Read-only (allow only GET)</option><option value="off">Allow everything</option></select></label>' +
        '<button class="primary" id="go">Capture this page</button>' +
        '<p class="hint">PageFossil uploads nothing; the file is built on this device. While it clicks, the page\'s own code still runs, so it blocks write requests and dialogs (settings above).</p>' +
      '</section>' +

      '<section id="view-run" hidden>' +
        '<div class="bar"><i id="bar"></i></div>' +
        '<div id="phase">Starting&hellip;</div>' +
        '<ul id="log"></ul>' +
        '<div class="btns"><button class="sec" id="finish">Finish with results</button><button class="sec" id="cancel">Cancel</button></div>' +
      '</section>' +

      '<section id="view-review" hidden>' +
        '<p class="lead"><b>Which menus may PageFossil click?</b> It clicks each ticked item to see what opens. Untick anything that could change data.</p>' +
        '<ul id="review-list"></ul>' +
        '<button class="primary" id="review-go">Click the ticked menus</button>' +
        '<div class="btns"><button class="sec" id="review-skip">Skip menu recording</button><button class="sec" id="review-cancel">Cancel</button></div>' +
      '</section>' +

      '<section id="view-done" hidden>' +
        '<p class="ok" id="doneline">Captured.</p>' +
        '<div class="stats" id="stats"></div>' +
        '<details class="compact" id="warning-details" hidden><summary id="warning-summary">Warnings</summary><div class="warn" id="warns"></div></details>' +
        '<details class="compact" id="activity-details"><summary id="activity-summary">Page activity</summary><div class="act" id="activity"></div></details>' +
        '<button class="primary" id="dl">Download</button>' +
        '<div class="btns">' +
          '<button class="sec" id="dl-html">HTML only</button>' +
          '<button class="sec" id="preview">Preview</button>' +
          '<button class="sec" id="copy">Copy fields (JSON)</button>' +
          '<button class="sec" id="again">Capture again</button>' +
        '</div>' +
        '<p class="hint" id="dlhint">Download manually if blocked.</p>' +
      '</section>' +

      '<section id="view-err" hidden>' +
        '<p class="warn" id="errmsg"></p>' +
        '<button class="primary" id="retry">Back</button>' +
      '</section>' +
    '</div>' +
    '<button class="pill" id="pill" hidden>' + LOGO_SVG + '<span>PageFossil</span></button>';

  let panel = null;

  function openPanel() {
    if (typeof document === 'undefined') return null;
    if (panel && panel.host.isConnected) { panel.show(); return panel; }

    const host = document.createElement('div');
    host.setAttribute('data-pagefossil-ui', '');
    host.style.cssText = 'all:initial;position:fixed;right:12px;bottom:12px;max-width:calc(100vw - 24px);z-index:2147483647;';
    const sh = host.attachShadow({ mode: 'open' });
    sh.innerHTML = '<style>' + PANEL_CSS + '</style>' + PANEL_HTML;
    (document.body || document.documentElement).appendChild(host);
    const $ = id => sh.getElementById(id);

    const base = Object.assign({}, DEFAULTS, profileConfig(), root.PAGEFOSSIL_CONFIG || {});
    $('o-menus').checked = !!base.recordToggles;
    $('o-iframes').checked = !!base.includeIframes;
    $('o-images').checked = !!base.inlineImages;
    $('o-fonts').checked = !!base.inlineFonts;
    $('o-recursive').checked = root.PAGEFOSSIL_CONFIG?.recursiveForms !== false;
    $('o-combinations').checked = !!base.recursiveCombinations;
    $('o-verify').checked = !!base.recursiveVerifyAll;
    $('o-budget').value = base.captureMaxMs===DEFAULTS.captureMaxMs && base.recursiveMaxMs===DEFAULTS.recursiveMaxMs ? 'quick' : 'custom';
    $('o-branchpost').checked = !!base.recursiveAllowPost;
    $('o-typeahead').checked = !!base.typeaheadProbe;
    $('o-redact').checked = !!base.redactValues;
    $('o-output').value = base.output === 'html' ? 'html' : 'zip';
    $('o-dialogs').checked = base.blockDialogs !== false;
    $('o-net').value = ['writes', 'strict', 'off'].indexOf(base.guardNetwork) > -1 ? base.guardNetwork : 'writes';
    $('o-review').checked = (root.PAGEFOSSIL_CONFIG && 'reviewCandidates' in root.PAGEFOSSIL_CONFIG) ? !!root.PAGEFOSSIL_CONFIG.reviewCandidates : true;   // on by default in the panel

    const readOpts = () => ({
      recordToggles: $('o-menus').checked, includeIframes: $('o-iframes').checked,
      inlineImages: $('o-images').checked, inlineFonts: $('o-fonts').checked,
      ...($('o-budget').value==='quick'?{quickCapture:true,captureMaxMs:90000,recursiveMaxMs:35000,recursiveContextMaxMs:12000,cappedSearchMaxMs:35000,scrollMaxMs:35000,assetMaxMs:10000,recursiveSettleMs:900,scrollSettleMs:120,maxToggles:12}:$('o-budget').value==='extended'?{captureMaxMs:600000,recursiveMaxMs:360000,recursiveContextMaxMs:90000,scrollMaxMs:180000}:$('o-budget').value==='balanced'?{captureMaxMs:240000,recursiveMaxMs:120000}:{}),
      recursiveVerifyAll: $('o-verify').checked, recursiveForms: $('o-recursive').checked, recursiveCombinations: $('o-combinations').checked, recursiveAllowPost: $('o-branchpost').checked,
      typeaheadProbe: $('o-typeahead').checked, redactValues: $('o-redact').checked,
      output: $('o-output').value,
      guardNetwork: $('o-net').value, blockDialogs: $('o-dialogs').checked, reviewCandidates: $('o-review').checked,
    });

    const views = ['idle', 'run', 'review', 'done', 'err'];
    const view = name => views.forEach(v => { $('view-' + v).hidden = v !== name; });
    const setBar = f => { $('bar').style.width = Math.round(f * 100) + '%'; };
    const addLog = m => {
      const li = document.createElement('li'); li.textContent = m;
      const ul = $('log'); ul.appendChild(li);
      while (ul.children.length > 60) ul.removeChild(ul.firstChild);
      ul.scrollTop = ul.scrollHeight;
    };

    let lastResult = null, lastCfg = null, busy = false;

    // Called by the engine with the menus it would click; resolves with the ids you left ticked.
    const review = items => new Promise(resolve => {
      const ul = $('review-list'); ul.innerHTML = '';
      items.forEach(it => {
        const li = document.createElement('li'), lab = document.createElement('label'), cb = document.createElement('input'), name = document.createElement('span');
        cb.type = 'checkbox'; cb.checked = !it.risky; cb.dataset.id = it.id; name.textContent = it.label;
        lab.appendChild(cb); lab.appendChild(name);
        if (it.risky || it.weak) { const tag = document.createElement('em'); if (!it.risky) tag.className = 'soft'; tag.textContent = it.risky ? 'looks like an action' : 'guessed menu'; lab.appendChild(tag); }
        li.appendChild(lab); ul.appendChild(li);
      });
      const finish = ids => { view('run'); resolve(ids); };
      $('review-go').onclick = () => finish([].slice.call(ul.querySelectorAll('input:checked')).map(c => +c.dataset.id));
      $('review-skip').onclick = () => finish([]);
      $('review-cancel').onclick = () => { cancel(); finish([]); };
      view('review');
    });

    function showActivity(a) {
      const box = $('activity'); box.innerHTML = '';
      const h = document.createElement('b'); h.textContent = 'Activity while PageFossil clicked'; box.appendChild(h);
      const p = document.createElement('div');
      if (!a.total && !a.dialogs.length) p.textContent = 'The page made no requests and opened no dialogs.';
      else p.textContent = 'The page made ' + a.total + ' request(s): ' + a.reads + ' read(s)' + (a.writesAllowed ? ', ' + a.writesAllowed + ' write(s) let through' : '') +
        (a.blocked ? ', ' + a.blocked + ' blocked' : '') + (a.dialogs.length ? '. ' + a.dialogs.length + ' dialog(s) stopped' : '') + '.';
      box.appendChild(p);
      const rows = [];
      a.blockedRequests.slice(0, 3).forEach(r => rows.push('blocked  ' + r.request + (r.times > 1 ? ' x' + r.times : '')));
      a.allowedWrites.slice(0, 3).forEach(r => rows.push('allowed  ' + r.request + (r.times > 1 ? ' x' + r.times : '')));
      a.dialogs.slice(0, 2).forEach(d => rows.push('stopped  ' + d.type + ': ' + d.message));
      if (rows.length) { const ul = document.createElement('ul'); rows.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }); box.appendChild(ul); }
    }

    function showDone(res, cfg) {
      const s = res.stats;
      const stat = (n, l) => '<div class="stat"><b>' + n + '</b><span>' + l + '</span></div>';
      $('doneline').textContent = 'Captured in ' + res.seconds + ' seconds.';
      $('stats').innerHTML =
        stat(s.dropdowns - s.dropdownsEmpty + '/' + s.dropdowns, 'dropdowns read') +
        stat(s.options, 'options saved') +
        stat(s.fields, 'form fields') +
        stat(s.toggles, 'menus recorded') +
        stat(s.imagesInlined + '/' + s.images, 'images saved') +
        stat(Math.round(res.html.length / 1024) + ' KB', 'page size');
      const w = $('warns');
      $('warning-details').open = false; $('activity-details').open = false;
      $('warning-details').hidden = !res.warnings.length;
      $('warning-summary').textContent = res.warnings.length + ' warning(s) · tap to expand';
      $('activity-summary').textContent = 'Page activity · ' + res.activity.total + ' request(s), ' + res.activity.dialogs.length + ' dialog(s)';
      if (res.schema.recursive?.some(r=>r.status==='partial') || res.warnings.some(m=>/budget|partial|finished early/i.test(m))) $('doneline').textContent = 'Partial capture saved · ' + res.seconds + 's';
      if (res.warnings.length) {
        w.hidden = false; w.innerHTML = '<b>Heads up</b>';
        const ul = document.createElement('ul');
        res.warnings.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
        w.appendChild(ul);
      } else { w.hidden = true; }
      showActivity(res.activity);
      $('dl').textContent = cfg.output === 'html' ? 'Download page (.html)' : 'Download bundle (.zip)';
      view('done');
    }

    async function start() {
      if (busy) return;
      busy = true; lastCfg = readOpts(); $('finish').disabled=false;
      $('log').innerHTML = ''; setBar(0); $('phase').textContent = 'Starting\u2026'; view('run');
      try {
        const res = await run(lastCfg, { review: review, log: addLog, progress: (f, l) => { setBar(f); if (l) $('phase').textContent = l; } });
        lastResult = res; showDone(res, lastCfg);
        if (lastCfg.autoDownload !== false && base.autoDownload !== false) { try { saveResult(res, lastCfg.output); } catch (e) {} }
      } catch (e) {
        if (String(e && e.message) === 'cancelled') { view('idle'); }
        else { $('errmsg').textContent = 'Something went wrong: ' + (e && e.message ? e.message : e) + '. Details are in the browser console.'; view('err'); if (typeof console !== 'undefined') console.error(e); }
      }
      busy = false;
    }

    $('go').onclick = start;
    $('again').onclick = () => view('idle');
    $('retry').onclick = () => view('idle');
    $('finish').onclick = () => { finishCapture(); $('finish').disabled=true; $('phase').textContent='Finishing captured results…'; };
    $('cancel').onclick = () => { cancel(); $('phase').textContent = 'Cancelling\u2026'; };
    $('dl').onclick = () => { if (lastResult) saveResult(lastResult, lastCfg.output); };
    $('dl-html').onclick = () => { if (lastResult) saveResult(lastResult, 'html'); };
    $('preview').onclick = () => { if (lastResult) window.open(URL.createObjectURL(blobFor(lastResult, 'html').blob), '_blank'); };
    $('copy').onclick = async () => {
      if (!lastResult) return;
      const text = JSON.stringify(lastResult.schema.fields, null, 2);
      try { await navigator.clipboard.writeText(text); $('copy').textContent = 'Copied'; }
      catch (e) { $('copy').textContent = 'Copy blocked'; }
      setTimeout(() => { $('copy').textContent = 'Copy fields (JSON)'; }, 1800);
    };
    $('min').onclick = () => { $('card').hidden = true; $('pill').hidden = false; };
    $('pill').onclick = () => { $('card').hidden = false; $('pill').hidden = true; };
    $('x').onclick = () => { cancel(); host.remove(); panel = null; };

    panel = {
      host: host, start: start,
      show: () => { $('card').hidden = false; $('pill').hidden = true; },
    };
    return panel;
  }

  function closePanel() { if (panel) { cancel(); panel.host.remove(); panel = null; } }


  /* ------------------------------------------------------------------ *
   * RUN: capture the current page and package the result.
   * ------------------------------------------------------------------ */
  let currentCtx = null;

  const safeName = s => (String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'page');

  // Summarise what the page itself did while PageFossil was clicking (so you can see it, not trust it).
  function summarizeActivity(ctx) {
    const isRead = m => !!READ_METHODS[m];
    const group = list => {
      const m = new Map();
      list.forEach(r => { const k = r.method + ' ' + r.url; m.set(k, (m.get(k) || 0) + 1); });
      return [...m.entries()].slice(0, 40).map(([k, n]) => ({ request: k, times: n }));
    };
    const reqs = ctx.activity.requests;
    const blocked = reqs.filter(r => r.blocked), writes = reqs.filter(r => !r.blocked && !isRead(r.method));
    return {
      network: ctx.cfg.guardNetwork, dialogsBlocked: !!ctx.cfg.blockDialogs,
      total: reqs.length,
      reads: reqs.filter(r => !r.blocked && isRead(r.method)).length,
      writesAllowed: writes.length,
      blocked: blocked.length,
      blockedRequests: group(blocked),
      allowedWrites: group(writes),
      dialogs: ctx.activity.dialogs.slice(0, 40),
    };
  }

  async function run(options, hooks) {
    const cfg = Object.assign({}, DEFAULTS, profileConfig(), root.PAGEFOSSIL_CONFIG || {}, options || {});
    const ctx = makeCtx(cfg, hooks);
    ctx.pageUrl = root.location.href;
    currentCtx = ctx;
    const t0 = Date.now();
    try {
      ctx.log('PageFossil v' + VERSION + ' is capturing "' + (document.title || root.location.hostname) + '"');
      const html = await processDocument(document, root, ctx, 0, '', document.baseURI);
      ctx.progress(0.97, 'Packaging');

      if(ctx.finishRequested)ctx.warn('Capture finished early at your request; remaining interactions may be incomplete.');
      if(Date.now()>=ctx.scanDeadline)ctx.warn('Shared capture time budget reached; remaining interactions may be incomplete.');
      const fields = ctx.fields;
      // Preserve context-specific variants; do not flatten dependent lists into misleading global options.
      for (const report of ctx.recursive) for (const scope of report.scopes) {
        const base = new Map((scope.nodes[0]?.fields||[]).map(f=>[f.key,JSON.stringify([f.options,f.optionValues,f.required,f.disabled,f.type])]));
        const seen = new Set();
        for(const state of scope.nodes.slice(1)) for(const f of state.fields){
          const sig=JSON.stringify([f.options,f.optionValues,f.required,f.disabled,f.type]);
          if(base.get(f.key)===sig)continue;
          const k=JSON.stringify([state.path,f.key,sig]); if(seen.has(k))continue;seen.add(k);
          fields.push({index:0,frame:scope.frame,section:f.section,label:f.label,type:f.type,required:f.required,name:f.name,id:f.id,placeholder:f.placeholder,options:f.options,optionValues:f.optionValues,conditions:state.path,conditional:true,disabled:f.disabled,optionCapture:f.optionCapture});
        }
      }
      const recursive = ctx.recursive.map(r=>({...r,scopes:r.scopes.map(s=>({...s,nodes:s.nodes.map(({html,...n})=>n)}))}));
      fields.forEach((f, i) => { f.index = i + 1; });
      ctx.stats.fields = fields.length;

      const dropdowns = {};
      fields.filter(f => f.options && f.options.length).forEach(f => {
        let k = f.label || f.id || f.name || ('field ' + f.index);
        if(f.conditional) k += ' [' + f.conditions.map(c=>(c.label||c.key)+' = '+c.value).join(' > ') + ']';
        if (dropdowns[k]) k += ' (#' + f.index + ')';
        dropdowns[k] = f.options;
      });

      const activity = summarizeActivity(ctx);
      const schema = {
        tool: 'PageFossil', version: VERSION,
        page: { url: root.location.href, title: document.title, capturedAt: new Date().toISOString() },
        stats: ctx.stats, warnings: ctx.warnings, activity: activity, fields: fields, recursive: recursive,
      };
      const res = {
        html: html, schema: schema, csv: fieldsToCsv(fields), dropdowns: dropdowns, activity: activity,
        stats: ctx.stats, warnings: ctx.warnings, baseName: safeName(document.title || root.location.hostname),
        seconds: Math.round((Date.now() - t0) / 100) / 10,
      };
      ctx.progress(1, 'Done');
      if (activity.blocked || activity.dialogs.length) ctx.log('Guard: blocked ' + activity.blocked + ' write request(s) and ' + activity.dialogs.length + ' dialog(s) the page tried to open');
      ctx.log('Done in ' + res.seconds + 's: ' + ctx.stats.dropdowns + ' dropdowns, ' + ctx.stats.options + ' options, ' +
              ctx.stats.fields + ' fields, ' + ctx.stats.toggles + ' menus, ' + Math.round(html.length / 1024) + ' KB');
      return res;
    } finally {
      ctx.dispose();
      if (currentCtx === ctx) currentCtx = null;
    }
  }

  function cancel() { if (currentCtx) currentCtx.cancelled = true; }
  function finishCapture() { if (currentCtx) currentCtx.finishRequested = true; }

  /* ---------- packaging ---------- */
  const README_TXT = [
    'Saved with PageFossil - https://github.com/abhishek6966/pagefossil',
    '',
    'page.html          The page as one file. Open it in any browser; dropdowns, menus and popups work offline.',
    'form-fields.json   Observed form fields: label, type, required, name/id, captured options and coverage.',
    'form-fields.csv    The same field list for Excel / Google Sheets.',
    'form-dependencies.json (deep mode)  Conditional states, nested menu paths, coverage warnings and selection outcomes.',
    'dropdowns.json     Just the dropdowns: { "Field label": ["option 1", "option 2", ...] }',
    '',
  ].join('\r\n');

  function zipFiles(res) {
    const dir = res.baseName + '/';
    return [
      { name: dir + 'page.html', data: res.html },
      { name: dir + 'form-fields.json', data: JSON.stringify(res.schema, null, 2) },
      { name: dir + 'form-fields.csv', data: res.csv },
      { name: dir + 'dropdowns.json', data: JSON.stringify(res.dropdowns, null, 2) },
      ...(res.schema.recursive?.length ? [{name: dir + 'form-dependencies.json',data: JSON.stringify(res.schema.recursive,null,2)}] : []),
      { name: dir + 'README.txt', data: README_TXT },
    ];
  }
  const toZip = res => makeZip(zipFiles(res));
  function toBase64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const zipBase64 = res => toBase64(toZip(res));

  function blobFor(res, mode) {
    return mode === 'html'
      ? { blob: new Blob([res.html], { type: 'text/html;charset=utf-8' }), name: res.baseName + '.html' }
      : { blob: new Blob([toZip(res)], { type: 'application/zip' }), name: res.baseName + '.zip' };
  }
  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    (document.body || document.documentElement).appendChild(a);
    a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function saveResult(res, mode) { const b = blobFor(res, mode || 'zip'); downloadBlob(b.blob, b.name); return b.name; }


  /* ------------------------------------------------------------------ *
   * PUBLIC API
   * ------------------------------------------------------------------ */
  root.PageFossil = {
    version: VERSION,
    defaults: DEFAULTS,
    run: run,
    open: openPanel,
    close: closePanel,
    cancel: cancel,
    finish: finishCapture,
    toZip: toZip,
    zipBase64: zipBase64,
    save: saveResult,
    util: { makeZip: makeZip, crc32: crc32, toCsv: toCsv, fieldsToCsv: fieldsToCsv, looksLikeAction: looksLikeAction },
  };

  // Opens the control panel. Set window.__PAGEFOSSIL_NO_UI = true before loading to use the API only.
  if (!root.__PAGEFOSSIL_NO_UI && typeof document !== 'undefined') {
    const p = openPanel();
    if (p && root.PAGEFOSSIL_CONFIG && root.PAGEFOSSIL_CONFIG.auto) p.start();
  }
})();
