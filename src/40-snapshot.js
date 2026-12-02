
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
