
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
