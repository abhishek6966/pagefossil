/*!
 * PageFossil v1.0.0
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

  const VERSION = '1.0.0';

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
  const OPTION_SEL = '[role="option"], [role="gridcell"], [role="menuitem"], [role="menuitemradio"], .select__option, [class*="option"]:not([class*="options"]), li';
  const STRICT_OPTION_SEL = '[role="option"], [role="gridcell"], [role="menuitem"], [role="menuitemradio"], .select__option';
  const LIST_SEL = '[role="listbox"], [role="menu"], [role="grid"], [class*="select__menu"], [class*="-menu"], ul[class*="dropdown"], [class*="dropdown-menu"]';
  const NO_RESULTS = /^(no options?|no results?( found)?|no matches?|loading\W*|searching\W*|type to search)/i;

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
    const isOpen = () => visibleLists().some(l => !BASE.has(l));

    function ownedLists(t) {
      const found = new Set();
      ['aria-controls', 'aria-owns'].forEach(a =>
        (t.getAttribute(a) || '').split(/\s+/).filter(Boolean).forEach(id => { const e = doc.getElementById(id); if (e) found.add(e); }));
      if (t.id) ['-listbox', '-menu', '-cx-select__modal'].forEach(s => { const e = doc.getElementById(t.id + s); if (e) found.add(e); });
      return [...found];
    }
    const currentLists = t => {
      const owned = ownedLists(t).filter(visible);
      return owned.length ? owned : visibleLists().filter(l => !BASE.has(l));
    };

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
      const out = [];
      lists.forEach(l => {
        let nodes = [...l.querySelectorAll(STRICT_OPTION_SEL)];
        if (!nodes.length) nodes = [...l.querySelectorAll(OPTION_SEL)];
        nodes.forEach(n => { const s = txt(n); if (s && !NO_RESULTS.test(s)) out.push(s); });
      });
      return out;
    }
    const scrollables = lists => {
      const s = [];
      lists.forEach(l => [l, ...l.querySelectorAll('*')].forEach(e => {
        if (e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(win.getComputedStyle(e).overflowY)) s.push(e);
      }));
      return s;
    };

    // Different widgets open in different ways. Try each until a list shows up.
    const STRATEGIES = [
      t => t.click(),
      t => fullClick(t.closest('[class*="control"]') || t),
      t => key(t, 'keydown', 'ArrowDown', 'ArrowDown', 40),
      t => {
        const b = (t.id && doc.getElementById(t.id + '-toggle-button')) ||
                  (t.closest('[class*="control"], div') || doc).querySelector('button, [class*="indicator"]');
        if (b) b.click();
      },
      t => { key(t, 'keydown', 'Enter', 'Enter', 13); key(t, 'keydown', ' ', 'Space', 32); },
    ];

    const byId = id => doc.querySelector('[data-ddid="' + id + '"]');

    const hint = {};                 // which open-method made a list appear for this dropdown
    const finalEmpty = new Set();    // dropdowns that opened but say "Type to search" / "No options"

    async function openWith(id, strat, wait) {
      let t = byId(id); if (!t) return { t: null, gone: true };
      await closeAll();                       // the previous dropdown MUST be closed first
      t = byId(id) || t;
      t.scrollIntoView({ block: 'center' });
      try { t.focus({ preventScroll: true }); } catch (e) {}
      await sleep(120);
      try { strat(t); } catch (e) {}
      const t0 = Date.now();
      let sawList = false, notice = false;
      while (Date.now() - t0 < wait) {
        await sleep(150);
        const ls = currentLists(t);
        if (ls.length) { sawList = true; notice = ls.some(l => NO_RESULTS.test(txt(l))); }
        if (readOptions(ls).length) return { t: t };
        if (notice) break;                    // nothing more will appear until someone types
      }
      return { t: null, sawList: sawList, notice: notice };
    }

    async function captureOne(id, wait, retry) {
      const order = retry ? (hint[id] !== undefined ? [hint[id]] : [0, 1]) : STRATEGIES.map((x, i) => i);
      for (const idx of order) {
        const r = await openWith(id, STRATEGIES[idx], wait);
        if (r.gone) return [];
        if (!r.t) {
          if (r.sawList) {                    // it DID open, there is just nothing in it: stop trying other methods
            hint[id] = idx; if (r.notice) finalEmpty.add(id);
            await closeAll();
            if (!retry) return [];
          }
          continue;
        }

        // Read the WHOLE list: step through it so virtualized / lazy lists render every item.
        const t = r.t;
        let lists = currentLists(t), opts = [];
        const grab = () => { lists = currentLists(t); opts = uniqArr(opts.concat(readOptions(lists))); };
        grab();
        for (const sc of scrollables(lists)) {
          sc.scrollTop = 0; await sleep(120); grab();
          for (let i = 0; i < cfg.scrollSteps; i++) {
            const before = sc.scrollTop;
            sc.scrollTop += Math.max(60, sc.clientHeight * 0.8);
            await sleep(180); grab();
            const atEnd = sc.scrollTop === before || sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
            if (atEnd) {
              const h = sc.scrollHeight; await sleep(400); grab();     // infinite-scroll lists grow here
              if (sc.scrollHeight <= h) break;
            }
          }
        }
        grab();
        await closeAll();
        return opts;
      }
      await closeAll();
      return [];
    }
    const uniqArr = a => [...new Set(a)];

    // Type-ahead dropdowns show nothing until you type: try each letter and merge what appears.
    async function probeTypeahead(id) {
      let t = byId(id);
      if (!t || t.tagName !== 'INPUT') return [];
      const setter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set;
      const fire = v => { setter.call(t, v); t.dispatchEvent(new win.Event('input', { bubbles: true })); };
      let acc = [];
      await closeAll();
      t.scrollIntoView({ block: 'center' });
      try { t.focus({ preventScroll: true }); } catch (e) {}
      try { fullClick(t); } catch (e) {}
      for (const ch of (cfg.typeaheadLetters || '').split('')) {
        fire(ch);
        const t0 = Date.now();
        let got = [];
        while (Date.now() - t0 < Math.min(cfg.openWaitMs, 1500)) {
          await sleep(150);
          got = readOptions(currentLists(t));
          if (got.length) { await sleep(150); got = readOptions(currentLists(t)); break; }
        }
        acc = uniqArr(acc.concat(got));
      }
      fire('');
      await closeAll();
      return acc;
    }

    /* ---- state ---- */
    const store = {};
    let ids = [];
    const TOGGLES = [];

    /* ============ public: prepare ============ */
    async function prepare() {
      guard();
      if (isMain && cfg.preScroll) {
        const y0 = win.scrollY;
        for (let i = 0, y = 0; i < 80 && y < doc.documentElement.scrollHeight; i++, y += win.innerHeight * 0.8) {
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
      const triggers = uniqArr([...doc.querySelectorAll('[role="combobox"], [aria-haspopup="listbox"], input[aria-autocomplete]')]
        .filter(e => e.tagName !== 'SELECT' && !e.closest('[aria-hidden="true"]')));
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
          if ((store[id] && store[id].length) || (pass === 2 && finalEmpty.has(id))) { done++; continue; }
          try { store[id] = await captureOne(id, cfg.openWaitMs * (pass === 1 ? 1 : 2.5), pass === 2); }
          catch (e) { if (String(e && e.message) === 'cancelled') throw e; store[id] = []; }
          prog(p0 + (p1 - p0) * (++done / total), 'Opening dropdowns');
          if (pass === 1 || !store[id].length) ctx.log('  ' + id + ' (pass ' + pass + '): ' + store[id].length + ' options');
        }
      }
      if (cfg.typeaheadProbe) {
        for (const id of ids) {
          if (store[id] && store[id].length) continue;
          ctx.log('  probing type-ahead for ' + id + ' ...');
          try { store[id] = await probeTypeahead(id); } catch (e) { if (String(e && e.message) === 'cancelled') throw e; store[id] = []; }
          ctx.log('  ' + id + ' (type-ahead): ' + store[id].length + ' options');
        }
      }
      await closeAll();
    }

    /* ============ public: recordToggles ============ */
    // Menus that are NOT ARIA dropdowns (language switchers, plain <div> menus, FAQ buttons...).
    // We watch exactly which attributes / nodes change when the menu opens, then replay that
    // in the saved file. Works for click-opened AND hover-opened menus.
    async function recordToggles(p0, p1) {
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

      const sel = [
        '[data-toggle="dropdown"]', '[data-bs-toggle="dropdown"]',
        '[class*="dropdown"] > *:first-child', '[class*="lang"] > *:first-child', '[class*="locale"] > *:first-child',
        '[aria-expanded]:not([role="combobox"])',
      ].concat(cfg.extraTriggers || []).join(',');
      const cands = uniqArr([...doc.querySelectorAll(sel)])
        .filter(e => visible(e) && !e.disabled && !e.hasAttribute('data-ddid') &&
                     !e.closest('[data-ddwrap], [role="listbox"], [role="combobox"], select'))
        .slice(0, cfg.maxToggles);
      ctx.log('Checking ' + cands.length + ' possible menu(s) / toggle(s)');

      let k = 0;
      for (const trig of cands) {
        prog(p0 + (p1 - p0) * (++k / Math.max(1, cands.length)), 'Recording menus');
        if (TOGGLES.some(t => { const r = doc.querySelector('[data-ddm="' + t.trig + '"]'); return r && (r.contains(trig) || trig.contains(r)); })) continue;
        let rec = null;
        for (const pair of [['click', () => fullClick(trig)], ['hover', () => hoverOn(trig)]]) {
          await closeAll();
          trig.scrollIntoView({ block: 'center' }); await sleep(80);
          const s = summarize(await observe(async () => pair[1](), 500));
          const changes = s.changes.filter(c => !noise.has(eid(c.el) + '|' + c.attr));
          const added = s.added.filter(a => !idleAdded.has(a.node));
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
      doc.querySelectorAll('[data-ddid]').forEach(e => e.removeAttribute('data-ddid'));
      doc.querySelectorAll('[data-ddwrap]').forEach(e => e.removeAttribute('data-ddwrap'));
      doc.querySelectorAll('[data-ddm]').forEach(e => e.removeAttribute('data-ddm'));
    }

    return {
      prepare: prepare,
      captureDropdowns: captureDropdowns,
      recordToggles: recordToggles,
      untag: untag,
      dispose: unguard,
      get optsMap() { const o = {}; Object.keys(store).forEach(k => { if (store[k] && store[k].length) o[k] = store[k]; }); return o; },
      get allIds() { return ids; },
      get toggles() { return TOGGLES; },
    };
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

  function extractSchema(doc, optsMap, frameName, redact) {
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

  const SCHEMA_COLS = ['index', 'frame', 'section', 'label', 'type', 'required', 'name', 'id', 'placeholder', 'optionCount', 'options'];
  function fieldsToCsv(fields) {
    const rows = fields.map(f => ({
      index: f.index, frame: f.frame, section: f.section, label: f.label, type: f.type, required: f.required ? 'yes' : 'no',
      name: f.name, id: f.id, placeholder: f.placeholder, optionCount: f.options.length, options: f.options.join(' | '),
    }));
    return toCsv(rows, SCHEMA_COLS);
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
  async function collectCss(doc, baseUrl) {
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
          try { css += wrap(sheet, fixUrls(await (await fetch(sheet.href)).text(), sheet.href)); }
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
    [liveInputs, liveImgs, liveCanvas, liveFrames].forEach(list => list.forEach(e => {
      e.removeAttribute('data-pv-i'); e.removeAttribute('data-pv-g'); e.removeAttribute('data-pv-c'); e.removeAttribute('data-pv-f');
    }));
    eng.untag();

    /* 3. open shadow roots */
    if (cfg.shadowDom) copyShadow(doc.documentElement, clone, ctx);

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
    const cssInfo = await collectCss(doc, baseUrl);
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
    optsScript.textContent = 'window.__DD_OPTS=' + jsonForScript(eng.optsMap) + ';window.__DD_TOGGLES=' + jsonForScript(eng.toggles) + ';';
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
    if (cfg.recordToggles) await eng.recordToggles(0.40, 0.58); else ctx.log('Menu recording is off');

    const fields = extractSchema(doc, eng.optsMap, frameName, cfg.redactValues);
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
    var OPTS = window.__DD_OPTS || {}, pop = null, cur = null, hi = -1;
    document.addEventListener('submit', function (e) { e.preventDefault(); });
    document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href="#"]'); if (a) e.preventDefault(); });

    /* ---------- custom dropdowns: one list open at a time ---------- */
    function close() { if (pop) { pop.remove(); pop = null; cur = null; hi = -1; } }
    function currentText(el) { return el.tagName === 'INPUT' ? el.value : (el.textContent || '').trim(); }

    function setValue(el, v) {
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
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function items() { return pop ? [].slice.call(pop.querySelectorAll('[data-dd-opt]')) : []; }
    function paintHi() {
      items().forEach(function (d, i) { d.style.background = i === hi ? '#e8f0fe' : (d.getAttribute('data-sel') ? '#f3f6fb' : ''); });
      var it = items()[hi]; if (it && it.scrollIntoView) it.scrollIntoView({ block: 'nearest' });
    }

    function render(el, filter) {
      var all = OPTS[el.getAttribute('data-ddid')] || [], f = (filter || '').toLowerCase();
      var list = f ? all.filter(function (o) { return o.toLowerCase().indexOf(f) > -1; }) : all;
      pop.innerHTML = ''; hi = -1;
      if (!list.length) {
        var n = document.createElement('div');
        n.textContent = all.length ? 'No matches' : 'No options captured (type-ahead / loads from server)';
        n.style.cssText = 'padding:8px 12px;color:#777'; pop.appendChild(n); return;
      }
      var now = currentText(el);
      list.forEach(function (o) {
        var d = document.createElement('div'); d.textContent = o; d.setAttribute('data-dd-opt', '');
        if (o === now) d.setAttribute('data-sel', '1');
        d.style.cssText = 'padding:8px 12px;cursor:pointer;' + (o === now ? 'background:#f3f6fb;' : '');
        d.onmouseenter = function () { hi = items().indexOf(d); paintHi(); };
        pop.appendChild(d);
      });
    }

    function open(el, showAll) {
      close();                                   // opening a new one always closes the previous one
      cur = el; pop = document.createElement('div'); pop.className = 'dd-popup';
      var host = el.closest('[data-ddwrap]') || el, r = host.getBoundingClientRect();
      pop.style.cssText = 'position:absolute;z-index:2147483000;background:#fff;color:#222;border:1px solid #bbb;border-radius:4px;' +
        'box-shadow:0 4px 14px rgba(0,0,0,.25);max-height:280px;overflow:auto;font:14px/1.3 sans-serif;left:' + (r.left + window.scrollX) +
        'px;top:' + (r.bottom + window.scrollY + 2) + 'px;min-width:' + Math.max(r.width, 220) + 'px';
      document.body.appendChild(pop); render(el, showAll ? '' : currentText(el));
    }

    function targetFor(t) {
      var w = t.closest('[data-ddwrap]');
      if (w) return w.querySelector('[data-ddid]') || document.querySelector('[data-ddid="' + w.getAttribute('data-ddwrap') + '"]');
      return t.closest('[data-ddid]');
    }

    document.addEventListener('click', function (e) {
      var opt = e.target.closest('[data-dd-opt]');
      if (opt && cur) { setValue(cur, opt.textContent); close(); return; }
      if (e.target.closest('.dd-popup')) return;
      var el = targetFor(e.target);
      if (el && OPTS[el.getAttribute('data-ddid')] !== undefined) { if (cur === el) close(); else open(el, true); return; }
      close();
    }, true);
    document.addEventListener('input', function (e) {
      var el = e.target.closest && e.target.closest('[data-ddid]');
      if (!el || el.tagName !== 'INPUT') return;
      if (cur !== el) open(el, false); else render(el, el.value);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { close(); return; }
      if (!pop || !cur) return;
      var list = items();
      if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(list.length - 1, hi + 1); paintHi(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); paintHi(); }
      else if (e.key === 'Enter') {
        var pick = list[hi >= 0 ? hi : 0];
        if (pick) { e.preventDefault(); setValue(cur, pick.textContent); close(); }
      }
    });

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
    'box-shadow:0 18px 50px rgba(14,27,44,.35),0 2px 6px rgba(14,27,44,.2);font:13px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}',
    'header{display:flex;align-items:center;gap:10px;padding:12px 12px 10px 14px;background:#fff;border-bottom:1px solid #c9d3dd}',
    '.brand{display:flex;flex-direction:column;line-height:1.15;flex:1;min-width:0}',
    '.brand b{font:700 15px/1.1 Georgia,"Iowan Old Style",Palatino,serif;letter-spacing:.2px}',
    '.brand small{color:#5a6b80;font-size:11px}',
    '.ib{all:unset;cursor:pointer;width:26px;height:26px;border-radius:7px;display:grid;place-items:center;color:#5a6b80;font-size:16px}',
    '.ib:hover{background:#e3e9ef;color:#0e1b2c}',
    '.ib:focus-visible,button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid #2a55f5;outline-offset:2px}',
    'section{padding:14px}',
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
    '.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 12px}',
    '.stat{background:#fff;border:1px solid #c9d3dd;border-radius:9px;padding:8px 9px}',
    '.stat b{display:block;font:700 18px/1.1 Georgia,Palatino,serif}',
    '.stat span{color:#5a6b80;font-size:11px}',
    '.warn{margin:0 0 12px;padding:8px 10px;border-radius:8px;background:#fff6e0;border:1px solid #f0d28a;color:#6b4e00;font-size:12px}',
    '.warn ul{margin:4px 0 0;padding-left:16px}',
    '.btns{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}',
    '.ok{color:#17784c;font-weight:600;margin:0 0 10px}',
    '.pill{all:unset;cursor:pointer;display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #c9d3dd;border-radius:99px;padding:6px 14px 6px 6px;box-shadow:0 8px 24px rgba(14,27,44,.3);font:600 13px/1 system-ui,sans-serif;color:#0e1b2c}',
    '@media (prefers-reduced-motion:reduce){.bar i{transition:none}}',
  ].join('');

  const PANEL_HTML =
    '<div class="card" id="card">' +
      '<header>' + LOGO_SVG +
        '<div class="brand"><b>PageFossil</b><small>v' + VERSION + ' &middot; saves this page, every dropdown included</small></div>' +
        '<button class="ib" id="min" title="Minimize" aria-label="Minimize">&#8211;</button>' +
        '<button class="ib" id="x" title="Close" aria-label="Close">&#215;</button>' +
      '</header>' +

      '<section id="view-idle">' +
        '<p class="lead">Open any collapsed sections first, then capture. PageFossil opens each dropdown, reads every option, and saves one offline file.</p>' +
        '<div class="opts">' +
          '<label><input type="checkbox" id="o-menus"> Record menus &amp; toggles</label>' +
          '<label><input type="checkbox" id="o-iframes"> Include iframes</label>' +
          '<label><input type="checkbox" id="o-images"> Embed images</label>' +
          '<label><input type="checkbox" id="o-fonts"> Embed fonts</label>' +
          '<label title="Types a-z into empty type-ahead dropdowns. Slow."><input type="checkbox" id="o-typeahead"> Probe type-ahead (slow)</label>' +
          '<label title="Do not copy what you typed into the form"><input type="checkbox" id="o-redact"> Redact my answers</label>' +
        '</div>' +
        '<label class="row">Output <select id="o-output"><option value="zip">ZIP: page + JSON + CSV</option><option value="html">Single HTML file</option></select></label>' +
        '<button class="primary" id="go">Capture this page</button>' +
        '<p class="hint">Nothing leaves your browser. The file is built on this device.</p>' +
      '</section>' +

      '<section id="view-run" hidden>' +
        '<div class="bar"><i id="bar"></i></div>' +
        '<div id="phase">Starting&hellip;</div>' +
        '<ul id="log"></ul>' +
        '<button class="sec" id="cancel" style="width:100%">Cancel</button>' +
      '</section>' +

      '<section id="view-done" hidden>' +
        '<p class="ok" id="doneline">Captured.</p>' +
        '<div class="stats" id="stats"></div>' +
        '<div class="warn" id="warns" hidden></div>' +
        '<button class="primary" id="dl">Download</button>' +
        '<div class="btns">' +
          '<button class="sec" id="dl-html">HTML only</button>' +
          '<button class="sec" id="preview">Preview</button>' +
          '<button class="sec" id="copy">Copy fields (JSON)</button>' +
          '<button class="sec" id="again">Capture again</button>' +
        '</div>' +
        '<p class="hint" id="dlhint">If the browser blocked the automatic download, press Download.</p>' +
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
    host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;';
    const sh = host.attachShadow({ mode: 'open' });
    sh.innerHTML = '<style>' + PANEL_CSS + '</style>' + PANEL_HTML;
    (document.body || document.documentElement).appendChild(host);
    const $ = id => sh.getElementById(id);

    const base = Object.assign({}, DEFAULTS, profileConfig(), root.PAGEFOSSIL_CONFIG || {});
    $('o-menus').checked = !!base.recordToggles;
    $('o-iframes').checked = !!base.includeIframes;
    $('o-images').checked = !!base.inlineImages;
    $('o-fonts').checked = !!base.inlineFonts;
    $('o-typeahead').checked = !!base.typeaheadProbe;
    $('o-redact').checked = !!base.redactValues;
    $('o-output').value = base.output === 'html' ? 'html' : 'zip';

    const readOpts = () => ({
      recordToggles: $('o-menus').checked, includeIframes: $('o-iframes').checked,
      inlineImages: $('o-images').checked, inlineFonts: $('o-fonts').checked,
      typeaheadProbe: $('o-typeahead').checked, redactValues: $('o-redact').checked,
      output: $('o-output').value,
    });

    const views = ['idle', 'run', 'done', 'err'];
    const view = name => views.forEach(v => { $('view-' + v).hidden = v !== name; });
    const setBar = f => { $('bar').style.width = Math.round(f * 100) + '%'; };
    const addLog = m => {
      const li = document.createElement('li'); li.textContent = m;
      const ul = $('log'); ul.appendChild(li);
      while (ul.children.length > 60) ul.removeChild(ul.firstChild);
      ul.scrollTop = ul.scrollHeight;
    };

    let lastResult = null, lastCfg = null, busy = false;

    function showDone(res, cfg) {
      const s = res.stats;
      const stat = (n, l) => '<div class="stat"><b>' + n + '</b><span>' + l + '</span></div>';
      $('doneline').textContent = 'Captured in ' + res.seconds + ' seconds.';
      $('stats').innerHTML =
        stat(s.dropdowns - s.dropdownsEmpty + '/' + s.dropdowns, 'dropdowns read') +
        stat(s.options, 'options saved') +
        stat(s.fields, 'form fields') +
        stat(s.toggles, 'menus recorded') +
        stat(s.imagesInlined + '/' + s.images, 'images embedded') +
        stat(Math.round(res.html.length / 1024) + ' KB', 'page size');
      const w = $('warns');
      if (res.warnings.length) {
        w.hidden = false; w.innerHTML = '<b>Heads up</b>';
        const ul = document.createElement('ul');
        res.warnings.slice(0, 5).forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
        if (res.warnings.length > 5) { const li = document.createElement('li'); li.textContent = '+ ' + (res.warnings.length - 5) + ' more in the browser console'; ul.appendChild(li); }
        w.appendChild(ul);
      } else { w.hidden = true; }
      $('dl').textContent = cfg.output === 'html' ? 'Download page (.html)' : 'Download bundle (.zip)';
      view('done');
    }

    async function start() {
      if (busy) return;
      busy = true; lastCfg = readOpts();
      $('log').innerHTML = ''; setBar(0); $('phase').textContent = 'Starting\u2026'; view('run');
      try {
        const res = await run(lastCfg, { log: addLog, progress: (f, l) => { setBar(f); if (l) $('phase').textContent = l; } });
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

      const fields = ctx.fields;
      fields.forEach((f, i) => { f.index = i + 1; });
      ctx.stats.fields = fields.length;

      const dropdowns = {};
      fields.filter(f => f.options && f.options.length).forEach(f => {
        let k = f.label || f.id || f.name || ('field ' + f.index);
        if (dropdowns[k]) k += ' (#' + f.index + ')';
        dropdowns[k] = f.options;
      });

      const schema = {
        tool: 'PageFossil', version: VERSION,
        page: { url: root.location.href, title: document.title, capturedAt: new Date().toISOString() },
        stats: ctx.stats, warnings: ctx.warnings, fields: fields,
      };
      const res = {
        html: html, schema: schema, csv: fieldsToCsv(fields), dropdowns: dropdowns,
        stats: ctx.stats, warnings: ctx.warnings, baseName: safeName(document.title || root.location.hostname),
        seconds: Math.round((Date.now() - t0) / 100) / 10,
      };
      ctx.progress(1, 'Done');
      ctx.log('Done in ' + res.seconds + 's: ' + ctx.stats.dropdowns + ' dropdowns, ' + ctx.stats.options + ' options, ' +
              ctx.stats.fields + ' fields, ' + ctx.stats.toggles + ' menus, ' + Math.round(html.length / 1024) + ' KB');
      return res;
    } finally {
      ctx.dispose();
      if (currentCtx === ctx) currentCtx = null;
    }
  }

  function cancel() { if (currentCtx) currentCtx.cancelled = true; }

  /* ---------- packaging ---------- */
  const README_TXT = [
    'Saved with PageFossil - https://github.com/abhishek6966/pagefossil',
    '',
    'page.html          The page as one file. Open it in any browser; dropdowns, menus and popups work offline.',
    'form-fields.json   Every form field: label, type, required, name/id and the complete list of options.',
    'form-fields.csv    The same field list for Excel / Google Sheets.',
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
    toZip: toZip,
    zipBase64: zipBase64,
    save: saveResult,
    util: { makeZip: makeZip, crc32: crc32, toCsv: toCsv, fieldsToCsv: fieldsToCsv },
  };

  // Opens the control panel. Set window.__PAGEFOSSIL_NO_UI = true before loading to use the API only.
  if (!root.__PAGEFOSSIL_NO_UI && typeof document !== 'undefined') {
    const p = openPanel();
    if (p && root.PAGEFOSSIL_CONFIG && root.PAGEFOSSIL_CONFIG.auto) p.start();
  }
})();
