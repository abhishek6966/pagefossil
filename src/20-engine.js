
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
