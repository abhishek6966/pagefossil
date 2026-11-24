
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
