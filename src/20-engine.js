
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
