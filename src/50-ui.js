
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
