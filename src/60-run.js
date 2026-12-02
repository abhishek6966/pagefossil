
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
